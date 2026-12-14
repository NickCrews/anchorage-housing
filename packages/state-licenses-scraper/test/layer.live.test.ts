/**
 * An audit of the live layer: its metadata, and the shape, completeness and
 * distribution of every license, through the scrape's own fetch and
 * conversion. Stricter than the scrape's checks in `checks.ts`, which only
 * guard a single scrape against a broken layer: a failure here means the
 * layer changed in a way the table, its docs or the party views may not
 * expect. Needs the network; takes about a minute.
 */

import { beforeAll, describe, expect, it } from 'vitest';

import { fetchLayer, type ArcgisFeature } from '@anchorage-housing/muni-gis-client/arcgis';
import { todayUtc } from '@anchorage-housing/utils/dates';

import { LAYER_FIELDS, toRow, type LicenseRow } from '../src/store.ts';
import { liveStateArcgisFetcher, STATE_BUSINESS_LICENSES_LAYER } from '../src/scrape.ts';

const fetchJson = liveStateArcgisFetcher();

interface LayerField {
  name: string;
  type: string;
}

let metadata: { maxRecordCount: number; geometryType: string; fields: LayerField[] };
let features: ArcgisFeature[];
let serverCount: number;
let rows: LicenseRow[];

beforeAll(async () => {
  metadata = (await fetchJson(`${STATE_BUSINESS_LICENSES_LAYER}?f=json`)) as typeof metadata;
  ({ features, serverCount } = await fetchLayer(STATE_BUSINESS_LICENSES_LAYER, {
    fetchJson,
    pageSize: 2000,
    returnGeometry: true,
  }));
  rows = features.map((feature) => toRow(feature, todayUtc()));
}, 300_000);

/** The share of `rows` for which `test` holds. */
function share(test: (row: LicenseRow) => boolean, of: readonly LicenseRow[] = rows): number {
  return of.filter(test).length / of.length;
}

function countBy(key: (row: LicenseRow) => string | null): Map<string | null, number> {
  const counts = new Map<string | null, number>();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return counts;
}

const ZIP = /^\d{5}(-\d{4})?$/;

describe('the live state business license layer', () => {
  describe('metadata', () => {
    it('is a point layer paged 2000 at a time', () => {
      expect(metadata.geometryType).toBe('esriGeometryPoint');
      expect(metadata.maxRecordCount).toBe(2000);
    });

    it('has every field the scrape reads, with the type it expects', () => {
      const types = new Map(metadata.fields.map((f) => [f.name, f.type]));
      for (const field of LAYER_FIELDS) {
        expect(types.get(field), field).toBe(
          ['IssueDate', 'RenewDate', 'ExpireDate'].includes(field) ? 'esriFieldTypeDate' : 'esriFieldTypeString',
        );
      }
    });
  });

  describe('size', () => {
    it('returns every license the server counts', () => {
      expect(features.length).toBe(serverCount);
    });

    it('holds 70,000 to 120,000 licenses', () => {
      // 85,918 on 2026-12-14.
      expect(rows.length).toBeGreaterThan(70_000);
      expect(rows.length).toBeLessThan(120_000);
    });
  });

  describe('identity', () => {
    it('numbers every license uniquely, in digits', () => {
      const numbers = rows.map((r) => r.licenseNumber);
      expect(new Set(numbers).size).toBe(rows.length);
      expect(share((r) => /^\d+$/.test(r.licenseNumber ?? ''))).toBe(1);
    });

    it('lists active licenses only', () => {
      expect([...countBy((r) => r.status).keys()]).toEqual(['Active']);
    });
  });

  describe('completeness', () => {
    it('names an owner on all but a handful', () => {
      expect(share((r) => r.owners !== null)).toBeGreaterThan(0.999);
    });

    it('names a business on all but a handful', () => {
      expect(share((r) => r.businessName !== null)).toBeGreaterThan(0.999);
    });

    it('has a mailing and a physical street line on all but a handful', () => {
      expect(share((r) => r.mailingLine1 !== null)).toBeGreaterThan(0.999);
      expect(share((r) => r.physicalLine1 !== null)).toBeGreaterThan(0.999);
    });

    it('has a community and a point on every license', () => {
      expect(share((r) => r.communityName !== null)).toBe(1);
      expect(share((r) => r.lat !== null && r.lng !== null)).toBe(1);
    });
  });

  describe('dates', () => {
    it('stores most dates as Alaska midnight, and the rest with a time of day', () => {
      const hours = features.flatMap((f) =>
        ['IssueDate', 'RenewDate', 'ExpireDate'].flatMap((field) => {
          const value = f.attributes[field];
          return typeof value === 'number' ? [new Date(value).getUTCHours()] : [];
        }),
      );
      // 2% carried a time of day on 2026-12-14; toRow takes the Alaska date.
      expect(hours.filter((h) => h === 8 || h === 9).length / hours.length).toBeGreaterThan(0.95);
    });

    it('converts an instant before Alaska midnight in UTC to the Alaska date', () => {
      const late = features.find((f) => {
        const value = f.attributes.IssueDate;
        return typeof value === 'number' && new Date(value).getUTCHours() < 8;
      });
      expect(late).toBeDefined();
      const utcDate = new Date(late!.attributes.IssueDate as number).toISOString().slice(0, 10);
      expect(toRow(late!, todayUtc()).issueDate! < utcDate).toBe(true);
    });

    it('has an expiry date on every license and an issue date on nearly all, in order', () => {
      expect(share((r) => r.expireDate !== null)).toBe(1);
      // 982 had none on 2026-12-14, licenses issued before the records were digitized.
      expect(share((r) => r.issueDate !== null)).toBeGreaterThan(0.97);
      const issued = rows.filter((r) => r.issueDate !== null);
      expect(share((r) => r.issueDate! <= r.expireDate!, issued)).toBe(1);
      const renewed = issued.filter((r) => r.renewDate !== null);
      expect(share((r) => r.issueDate! <= r.renewDate! && r.renewDate! <= r.expireDate!, renewed)).toBe(1);
    });

    it('expires within the two-year license term, give or take a lapse', () => {
      const today = todayUtc();
      const lapsed = share((r) => r.expireDate! < today);
      expect(lapsed).toBeLessThan(0.01);
      const year = Number(today.slice(0, 4));
      expect(share((r) => Number(r.expireDate!.slice(0, 4)) <= year + 4)).toBe(1);
    });

    it('issues no license in the future, and many in the last two years', () => {
      const today = todayUtc();
      const issued = rows.filter((r) => r.issueDate !== null);
      expect(share((r) => r.issueDate! <= today, issued)).toBe(1);
      const year = Number(today.slice(0, 4));
      expect(share((r) => Number(r.issueDate!.slice(0, 4)) >= year - 1, issued)).toBeGreaterThan(0.2);
    });
  });

  describe('addresses', () => {
    it('places every physical address in Alaska, and its point inside the state', () => {
      expect([...countBy((r) => r.physicalState).keys()]).toEqual(['AK']);
      expect(share((r) => r.lat! > 51 && r.lat! < 72 && r.lng! > -180 && r.lng! < -129)).toBe(1);
    });

    it('mails most licenses in Alaska and a few thousand outside it', () => {
      const outside = rows.filter((r) => r.mailingState !== 'AK').length;
      // 2,540 on 2026-12-14.
      expect(outside).toBeGreaterThan(1_000);
      expect(outside / rows.length).toBeLessThan(0.1);
    });

    it('spells the country out, almost always UNITED STATES', () => {
      expect(share((r) => r.mailingCountry === 'UNITED STATES')).toBeGreaterThan(0.99);
      expect(share((r) => r.physicalCountry === 'UNITED STATES')).toBeGreaterThan(0.99);
    });

    it('gives a US zip as five digits, or five and four, or none', () => {
      const us = (country: string | null) => country === 'UNITED STATES';
      const valid = (zip: string | null) => zip === null || ZIP.test(zip);
      expect(share((r) => valid(r.mailingZip), rows.filter((r) => us(r.mailingCountry)))).toBe(1);
      expect(share((r) => valid(r.physicalZip), rows.filter((r) => us(r.physicalCountry)))).toBe(1);
      // 6 had none on 2026-12-14.
      expect(share((r) => r.mailingZip === null)).toBeLessThan(0.001);
    });

    it('names communities across the state, Anchorage the largest', () => {
      const communities = countBy((r) => r.communityName);
      expect(communities.size).toBeGreaterThan(200);
      const [largest] = [...communities].sort((a, b) => b[1] - a[1])[0]!;
      expect(largest).toBe('Anchorage');
      expect(communities.get('Anchorage')! / rows.length).toBeGreaterThan(0.25);
      expect(communities.get('Girdwood')).toBeGreaterThan(100);
    });
  });

  describe('text', () => {
    it('trims every value, and leaves no empty string', () => {
      for (const row of rows.slice(0, 5000)) {
        for (const value of Object.values(row)) {
          if (typeof value === 'string') expect(value === value.trim() && value !== '').toBe(true);
        }
      }
    });

    it('separates several owners with semicolons on a minority of licenses', () => {
      // 4.9% on 2026-12-14; the party views split nothing on ';'.
      const several = share((r) => (r.owners ?? '').includes(';'));
      expect(several).toBeGreaterThan(0.01);
      expect(several).toBeLessThan(0.15);
    });
  });
});
