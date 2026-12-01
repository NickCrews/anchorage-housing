/**
 * Reads and writes for the license scrape. The tables are defined in
 * `@anchorage-str-db/db/schema`.
 */

import { and, desc, eq, inArray, isNotNull, isNull, lt, lte, max, or, sql } from 'drizzle-orm';

import type { Database } from '@anchorage-str-db/db/database';
import {
  muniAddressGeocodes,
  muniLicenseHiddenReads,
  muniLicensePageReads,
  muniLicenseScrapeRuns,
} from '@anchorage-str-db/db/schema';
import { qb, qualify } from '@anchorage-str-db/db/sql';
import { licenses } from '@anchorage-str-db/db/views';
import type { HiddenLicensePage, LicensePage } from '@anchorage-str-db/licenses-client/licensePage';
import type { IsoDate } from '@anchorage-str-db/utils/dates';

import { SHORT_TERM_RENTALS, type LatestRead } from './select.ts';

/** Each id's latest read, visible or hidden. */
export async function latestReads(db: Database): Promise<LatestRead[]> {
  const p = muniLicensePageReads;
  const h = muniLicenseHiddenReads;
  const reads = qualify(
    qb
      .select({
        cityviewLicenseId: p.cityviewLicenseId,
        scrapeDate: p.scrapeDate,
        hidden: sql<boolean>`false`.as('hidden'),
        licenseType: p.licenseType,
      })
      .from(p)
      .unionAll(
        qb
          .select({
            cityviewLicenseId: h.cityviewLicenseId,
            scrapeDate: h.scrapeDate,
            hidden: sql<boolean>`true`.as('hidden'),
            licenseType: sql<string | null>`NULL`.as('license_type'),
          })
          .from(h),
      )
      .as('reads'),
  );
  return db.orm
    .selectDistinctOn([reads.cityviewLicenseId])
    .from(reads)
    .orderBy(reads.cityviewLicenseId, desc(reads.scrapeDate), reads.hidden);
}

export interface ReadStats {
  /** Visible pages of licenses with no visible read before the scrape date. */
  licensesNew: number;
  /** Visible pages whose page or issuance statuses differ from the license's previous visible read. */
  licensesStatusChanged: number;
}

/**
 * Store one scrape's reads. Idempotent per (id, scrape date): a read replaces
 * any read of the same id earlier that day, visible or hidden, and other
 * ids read earlier that day are kept.
 */
export async function recordLicenseReads(
  db: Database,
  scrapeDate: IsoDate,
  pages: readonly LicensePage[],
  hidden: readonly HiddenLicensePage[],
): Promise<ReadStats> {
  const p = muniLicensePageReads;
  const h = muniLicenseHiddenReads;
  const visibleIds = pages.map((page) => page.cityviewLicenseId);

  // Against reads before today, so a re-run of the day counts the same.
  const previous = new Map(
    visibleIds.length === 0
      ? []
      : (
          await db.orm
            .selectDistinctOn([p.cityviewLicenseId], {
              cityviewLicenseId: p.cityviewLicenseId,
              status: p.status,
              issuanceStatuses: sql<(string | null)[]>`[i.status FOR i IN ${p.issuances}]`.as('issuance_statuses'),
            })
            .from(p)
            .where(and(lt(p.scrapeDate, scrapeDate), inArray(p.cityviewLicenseId, visibleIds)))
            .orderBy(p.cityviewLicenseId, desc(p.scrapeDate))
        ).map((read) => [read.cityviewLicenseId, read]),
  );
  const stats: ReadStats = { licensesNew: 0, licensesStatusChanged: 0 };
  for (const page of pages) {
    const before = previous.get(page.cityviewLicenseId);
    if (before === undefined) stats.licensesNew++;
    else if (
      before.status !== page.status ||
      JSON.stringify(before.issuanceStatuses) !== JSON.stringify(page.issuances.map((i) => i.status))
    ) {
      stats.licensesStatusChanged++;
    }
  }

  const replaced = [...visibleIds, ...hidden.map((page) => page.cityviewLicenseId)];
  if (replaced.length) {
    await db.orm.delete(p).where(and(eq(p.scrapeDate, scrapeDate), inArray(p.cityviewLicenseId, replaced)));
    await db.orm.delete(h).where(and(eq(h.scrapeDate, scrapeDate), inArray(h.cityviewLicenseId, replaced)));
  }
  await db.appendRows(
    p,
    pages.map((page) => ({
      cityviewLicenseId: page.cityviewLicenseId,
      scrapeDate,
      licenseId: page.licenseId,
      businessName: page.businessName,
      licenseType: page.licenseType,
      status: page.status,
      description: page.description,
      locations: page.locations.map((l) => ({ label: l.label, value: l.value, link: l.link })),
      issuances: page.issuances.map((i) => ({
        type: i.type,
        issued_date: i.issuedDate,
        expires_date: i.expiresDate,
        status: i.status,
        number: i.number,
      })),
      submittals: page.submittals.map((s) => ({
        name: s.name,
        type: s.type,
        date: s.date,
        status: s.status,
      })),
    })),
  );
  await db.appendRows(
    h,
    hidden.map((page) => ({ cityviewLicenseId: page.cityviewLicenseId, scrapeDate })),
  );
  return stats;
}

/** Every column, so a caller cannot leave a count out by omission. */
export type RunRow = Required<typeof muniLicenseScrapeRuns.$inferInsert>;

export async function logRun(db: Database, run: RunRow): Promise<void> {
  await db.orm.insert(muniLicenseScrapeRuns).values(run);
}

/**
 * Addresses of licenses in `licenses` to send to the geocoder: those never
 * sent, then those last sent on or before `retryMissesBy` without a match. A
 * match is never asked about again. Within each, a Short-Term Rentals
 * license's address comes first, then the newest license.
 */
export async function addressesToGeocode(db: Database, retryMissesBy: IsoDate): Promise<string[]> {
  const l = licenses;
  const g = muniAddressGeocodes;
  const rows = await db.orm
    .select({ address: l.address })
    .from(l)
    .leftJoin(g, eq(g.address, l.address))
    .where(
      and(
        isNotNull(l.address),
        or(isNull(g.address), and(isNull(g.matchedAddress), lte(g.geocodedDate, retryMissesBy))),
      ),
    )
    .groupBy(l.address)
    .orderBy(
      desc(sql`bool_or(${g.address} IS NULL)`),
      desc(sql`bool_or(${l.licenseType} = ${SHORT_TERM_RENTALS})`),
      desc(max(l.cityviewLicenseId)),
      l.address,
    );
  return rows.flatMap((row) => row.address ?? []);
}

export type AddressGeocodeRow = typeof muniAddressGeocodes.$inferInsert;

/** Store geocodes. A row replaces any earlier row for the same address. */
export async function recordGeocodes(db: Database, geocodes: readonly AddressGeocodeRow[]): Promise<void> {
  if (!geocodes.length) return;
  const g = muniAddressGeocodes;
  await db.orm.delete(g).where(
    inArray(
      g.address,
      geocodes.map((geocode) => geocode.address),
    ),
  );
  await db.appendRows(g, geocodes);
}
