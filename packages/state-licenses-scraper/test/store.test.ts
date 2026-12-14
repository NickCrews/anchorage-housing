/** Converting a layer feature to a row. No network. */

import { describe, expect, it } from 'vitest';

import { toRow } from '../src/store.ts';

const at = (iso: string) => ({ attributes: { LicenseNumber: '1', IssueDate: Date.parse(iso) } });

describe('toRow', () => {
  it('takes a date as its calendar date in Alaska', () => {
    // Alaska midnight: 09:00 UTC in winter, 08:00 UTC in summer.
    expect(toRow(at('2026-12-01T09:00:00Z'), '2026-12-14').issueDate).toBe('2026-12-01');
    expect(toRow(at('2026-07-01T08:00:00Z'), '2026-12-14').issueDate).toBe('2026-07-01');
    // 17:46 on October 2 in Anchorage.
    expect(toRow(at('2016-10-03T01:46:14Z'), '2026-12-14').issueDate).toBe('2016-10-02');
  });

  it('trims text and reads blanks as NULL', () => {
    const row = toRow({ attributes: { LicenseNumber: ' 7 ', Owners: '  ', BusinessName: 'Chugach Properties ' } }, '2026-12-14');
    expect([row.licenseNumber, row.owners, row.businessName]).toEqual(['7', null, 'Chugach Properties']);
  });
});
