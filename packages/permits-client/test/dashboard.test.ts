/**
 * Queries the live Dwelling Units Dashboard, whose API and model are the
 * risk, and decodes a small answer offline to cover the data-shape format's
 * repeat and null bits.
 *
 * Live expectations are values that should not change: a permit's
 * processed date, issue date and units, and sums of past years, which equal
 * the Muni's published counts of permitted dwelling units.
 */

import { describe, expect, it } from 'vitest';

import { liveDashboardFetcher, parseQueryAnswer } from '../src/dashboard.ts';

describe('the live dashboard', () => {
  it('returns every new-housing permit since 2011', async () => {
    const dashboard = await liveDashboardFetcher()();

    expect(dashboard.refreshedAt).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
    expect(dashboard.permits.length).toBeGreaterThanOrEqual(4_203);
    expect(new Set(dashboard.permits.map((p) => p.permitId)).size).toBe(dashboard.permits.length);
    expect(dashboard.permits.find((p) => p.permitId === 'R26-3089')).toMatchObject({
      applicationType: 'RESBLDG',
      workType: 'BldgNew',
      processedDate: '2026-11-12',
      issueDate: '2026-11-23',
      dwellingUnits: 1,
      proposedUse: 'R-3',
      townHouse: 'N',
    });

    const unitsProcessedIn = (year: string) =>
      dashboard.permits
        .filter((p) => p.processedDate?.startsWith(year))
        .reduce((total, p) => total + (p.dwellingUnits ?? 0), 0);
    expect(['2019', '2020', '2021', '2022', '2023', '2024', '2025'].map(unitsProcessedIn)).toEqual([
      298, 437, 301, 399, 261, 289, 401,
    ]);
  });
});

describe('parseQueryAnswer', () => {
  const columns = [
    { N: 'G0', DN: 'D0' }, // AP NO
    { N: 'G1' }, // AP NAME
    { N: 'G2', DN: 'D1' }, // AP TYPE
    { N: 'G3' },
    { N: 'G4' },
    { N: 'G5', DN: 'D2' }, // AP STATUS
    { N: 'G6' }, // PROCESSED DT
    { N: 'G7' }, // ISSUE DT
    { N: 'G8' }, // DWELLING UNITS
    { N: 'G9' },
    { N: 'G10' },
    { N: 'G11' },
  ];
  const answer = (rows: unknown[], extra: Record<string, unknown> = {}) => ({
    results: [
      {
        result: {
          data: {
            dsr: {
              DS: [
                {
                  PH: [{ DM0: rows }],
                  ValueDicts: { D0: ['R26-1', 'R26-2'], D1: ['RESBLDG'], D2: ['Issued', 'Closed'] },
                  ...extra,
                },
              ],
            },
          },
        },
      },
    ],
  });

  it('repeats, nulls and looks up values', () => {
    const permits = parseQueryAnswer(
      answer([
        // Every value given; AP NAME (bit 1) null.
        { S: columns, C: [0, 0, 'BldgNew', 'None', 0, 1_797_120_000_000, 1_797_724_800_000, 4, 'R-2', 'R-2', 'N'], 'Ø': 0b10 },
        // Repeats AP TYPE through PROCESSED DT (bits 2-6) and Proposed Use through Town House (bits 9-11); ISSUE DT (bit 7) null.
        { C: [1, 2], R: 0b1110_0111_1100, 'Ø': 0b1000_0010 },
      ]),
    );

    expect(permits).toEqual([
      {
        permitId: 'R26-1',
        permitName: null,
        applicationType: 'RESBLDG',
        workType: 'BldgNew',
        subWorkType: 'None',
        status: 'Issued',
        processedDate: '2026-12-13',
        issueDate: '2026-12-20',
        dwellingUnits: 4,
        proposedUse: 'R-2',
        existingUse: 'R-2',
        townHouse: 'N',
      },
      {
        permitId: 'R26-2',
        permitName: null,
        applicationType: 'RESBLDG',
        workType: 'BldgNew',
        subWorkType: 'None',
        status: 'Issued',
        processedDate: '2026-12-13',
        issueDate: null,
        dwellingUnits: 2,
        proposedUse: 'R-2',
        existingUse: 'R-2',
        townHouse: 'N',
      },
    ]);
  });

  it('refuses an answer cut short', () => {
    expect(() => parseQueryAnswer(answer([], { RT: [['1']] }))).toThrow('only the first 0 rows');
  });
});
