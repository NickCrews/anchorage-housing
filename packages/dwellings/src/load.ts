/**
 * Loading the files into the database: check them, then replace the
 * `curated_` tables of dwellings and lodgings and log the load, in one
 * transaction. A file with a problem leaves the tables as they were.
 */

import type { Database } from '@anchorage-housing/db/database';
import {
  curatedDwellingFileLoads,
  curatedDwellings,
  curatedListingCampsites,
  curatedListingDwellings,
  curatedListingRegistrations,
  curatedLodgingDecisions,
  curatedLodgings,
  curatedRegistrationDwellings,
} from '@anchorage-housing/db/schema';
import { blank } from '@anchorage-housing/utils/csv';
import { toSqlTimestamp } from '@anchorage-housing/utils/dates';
import { gitCommit } from '@anchorage-housing/utils/git';

import { checkFiles, readFiles, type DwellingFiles } from './files.ts';

export class DwellingFilesError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`the dwellings files have ${problems.length} problem(s):\n${problems.join('\n')}`);
    this.name = 'DwellingFilesError';
    this.problems = problems;
  }
}

/** Read, check and load the files in `dir`. Throws `DwellingFilesError` if they have problems. */
export async function loadDwellings(db: Database, dir: string): Promise<DwellingFiles> {
  const files = await readFiles(dir);
  const problems = checkFiles(files);
  if (problems.length) throw new DwellingFilesError(problems);

  await db.transaction(async () => {
    for (const table of [
      'curated_listing_dwellings',
      'curated_registration_dwellings',
      'curated_listing_registrations',
      'curated_dwellings',
      'curated_listing_campsites',
      'curated_lodgings',
      'curated_lodging_decisions',
    ]) {
      await db.run(`DELETE FROM ${table}`);
    }
    const nullable = <T extends { unit: string; note: string }>(row: T) => ({ ...row, unit: blank(row.unit), note: blank(row.note) });
    await db.appendRows(curatedListingDwellings, files.listingDwellings.map((f) => ({ ...nullable(f), listingId: BigInt(f.listingId) })));
    await db.appendRows(curatedRegistrationDwellings, files.registrationDwellings.map(nullable));
    await db.appendRows(
      curatedListingRegistrations,
      files.listingRegistrations.map((f) => ({ ...f, listingId: BigInt(f.listingId), note: blank(f.note) })),
    );
    await db.appendRows(curatedDwellings, files.dwellings.map(nullable));
    await db.appendRows(curatedListingCampsites, files.listingCampsites.map((f) => ({ ...f, listingId: BigInt(f.listingId), note: blank(f.note) })));
    await db.appendRows(curatedLodgings, files.lodgings);
    await db.appendRows(
      curatedLodgingDecisions,
      files.lodgingDecisions.map((d, i) => ({ ...d, seq: i + 1, lodgingId: blank(d.lodgingId), note: blank(d.note) })),
    );
    await db.orm.insert(curatedDwellingFileLoads).values({
      loadedAt: toSqlTimestamp(new Date()),
      gitCommit: gitCommit(dir),
      facts: Object.values(files).reduce((sum, rows) => sum + rows.length, 0),
    });
  });
  return files;
}

/**
 * Each fact about a record the database does not have, as a line of text. Not a
 * problem that stops a load: a source can drop a record.
 */
export async function unknownRecords(db: Database): Promise<string[]> {
  const rows = await db.rows<{ problem: string }>(
    `SELECT file || ': no ' || kind || ' ' || id AS problem FROM (
       SELECT 'listing_dwellings.csv' AS file, 'listing' AS kind, listing_id::VARCHAR AS id FROM curated_listing_dwellings ANTI JOIN listings USING (listing_id)
       UNION SELECT 'listing_campsites.csv', 'listing', listing_id::VARCHAR FROM curated_listing_campsites ANTI JOIN listings USING (listing_id)
       UNION SELECT 'listing_registrations.csv', 'listing', listing_id::VARCHAR FROM curated_listing_registrations ANTI JOIN listings USING (listing_id)
       UNION SELECT 'listing_registrations.csv', 'registration', registration_id FROM curated_listing_registrations ANTI JOIN registrations USING (registration_id)
       UNION SELECT 'registration_dwellings.csv', 'registration', registration_id FROM curated_registration_dwellings ANTI JOIN registrations USING (registration_id)
       UNION SELECT 'listing_dwellings.csv', 'parcel', parcel_id FROM curated_listing_dwellings ANTI JOIN property_parcels USING (parcel_id)
       UNION SELECT 'registration_dwellings.csv', 'parcel', parcel_id FROM curated_registration_dwellings ANTI JOIN property_parcels USING (parcel_id)
       UNION SELECT 'dwellings.csv', 'parcel', parcel_id FROM curated_dwellings ANTI JOIN property_parcels USING (parcel_id)
     ) ORDER BY 1`,
  );
  return rows.map((r) => r.problem);
}
