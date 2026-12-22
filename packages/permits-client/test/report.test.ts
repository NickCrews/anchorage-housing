/**
 * Downloads real reports from muni.org, one per layout case the parser must
 * handle, and parses them. The reports' layout is the risk, so these tests
 * use no saved or synthetic PDFs: when the Muni changes how it prints them,
 * they fail.
 *
 * Expected values are the reports as published on 2026-12-14. Each report
 * is found by its file name on the live page, so a re-upload (a new `?t=`)
 * does not break the test unless its contents changed.
 */

import { describe, expect, it } from 'vitest';

import type { PermitReport } from '../src/report.ts';
import { detailedReportUrls, liveReportFetcher, liveReportList } from '../src/reports.ts';

const fetchReport = liveReportFetcher();
let list: Promise<string[]> | undefined;

/** The live page's report URLs, read once, when a test first needs them. */
function reportUrls(): Promise<string[]> {
  return (list ??= liveReportList()());
}

async function report(fileName: string): Promise<PermitReport> {
  const url = (await reportUrls()).find((u) => new URL(u).pathname.endsWith(`/${encodeURIComponent(fileName)}`));
  if (!url) throw new Error(`the reports page links no ${fileName}`);
  return fetchReport(url);
}

/** The parsed permits add up to the report's own totals. */
function expectComplete(parsed: PermitReport): void {
  expect(parsed.permits).toHaveLength(parsed.totalRecords);
  const sum = parsed.permits.reduce((total, permit) => total + (permit.valuation ?? 0), 0);
  expect(Math.abs(sum - parsed.totalValuation)).toBeLessThan(1);
}

describe('the reports page', { tags: ['network', 'blocks-datacenter-ips'] }, () => {
  it('links every detailed report since January 2019, and no summary', async () => {
    const urls = await reportUrls();
    expect(urls.length).toBeGreaterThanOrEqual(93);
    expect(urls.some((u) => u.includes('/2019/2019JANUARYDETAILED.pdf?t='))).toBe(true);
    expect(urls.filter((u) => /summary/i.test(u))).toEqual([]);
  });
});

describe('detailedReportUrls', () => {
  it('resolves against the base href and keeps the query', () => {
    const html =
      '<base href="https://www.muni.org/" />' +
      '<a href="Documents/Departments/X/Permit activity reports/2026/26NovDetailRpt.pdf?t=1&amp;u=2">' +
      '<a href="Documents/Departments/X/Permit activity reports/2026/26JANSUMMARY.pdf?t=1">' +
      '<a href="Documents/Other/26NovDetailRpt.pdf">';
    expect(detailedReportUrls(html)).toEqual([
      'https://www.muni.org/Documents/Departments/X/Permit%20activity%20reports/2026/26NovDetailRpt.pdf?t=1&u=2',
    ]);
  });
});

describe('detailed reports on muni.org', { tags: ['network', 'blocks-datacenter-ips'] }, () => {
  it('reads both sections, wrapped names and right-aligned amounts', async () => {
    const parsed = await report('26NovDetailRpt.pdf');

    expect(parsed).toMatchObject({
      periodStart: '2026-11-01',
      periodEnd: '2026-11-30',
      totalRecords: 174,
      totalValuation: 26_664_337.48,
    });
    expectComplete(parsed);
    expect(parsed.permits[0]).toEqual({
      permitId: 'F26-1442',
      application: 'Commercial',
      workType: 'Fire',
      issuedTo: "ACCEL FIRE SYSTEM INC '28",
      address: '1725 ABBOTT',
      parcelId: '01426345000',
      units: null,
      legal: 'EAST DIMOND CENTER TR B-6 FRAG LT 1 G:2333',
      valuation: 28_190,
    });
    const byNumber = (n: string) => parsed.permits.find((permit) => permit.permitId === n);
    // Issued To wrapped onto a second line.
    expect(byNumber('C26-2031')?.issuedTo).toBe("NORTH ARCHITECTURE CONSTRUCTION DEVELOPMENT LLC'28");
    // An amount long enough to start left of the Valuation header.
    expect(byNumber('C26-2026')?.valuation).toBe(1_249_059.05);
    // No address, parcel or legal description.
    expect(byNumber('C26-2022')).toMatchObject({ workType: 'FillGrade', address: null, parcelId: null, legal: null });
    expect(byNumber('R26-3089')).toEqual({
      permitId: 'R26-3089',
      application: 'Residential',
      workType: 'BldgNew',
      issuedTo: "SPINELL HOMES INC *R'28",
      address: '12011 SHORE',
      parcelId: '01910108000',
      units: 1,
      legal: 'SHORE CREST BLK 1 LT 7 G:2728',
      valuation: 462_939.33,
    });
  });

  it('reads an Other section and a permit id wrapped onto two lines', async () => {
    const parsed = await report('2022FEBRUARYDETAILED.pdf');

    expectComplete(parsed);
    expect(parsed.permits.filter((permit) => permit.application === 'Other')).toEqual([
      {
        permitId: 'RETROF221002',
        application: 'Other',
        workType: 'Fire',
        issuedTo: 'GMW FIRE PROTECTION INC~',
        address: '4335 WISCONSIN',
        parcelId: '01019365000',
        units: null,
        legal: 'GREEN VALLEY #3 TR B G:1727',
        valuation: 8_000,
      },
    ]);
  });

  it('ignores a stray letter above each page title', async () => {
    const parsed = await report('2024APRDETAIL.pdf');

    expect(parsed).toMatchObject({ periodStart: '2024-04-01', totalRecords: 396 });
    expectComplete(parsed);
  });

  it('reads pages stored rotated, with units merged into the legal description', async () => {
    const parsed = await report('2025APRDETAILED.pdf');

    expect(parsed).toMatchObject({ periodStart: '2025-04-01', totalRecords: 507 });
    expectComplete(parsed);
    expect(parsed.permits.find((permit) => permit.permitId === 'R25-1461')).toMatchObject({
      units: 0,
      legal: 'SILVER CREST BLK 2 LT 10 G:2439',
      valuation: 21_068,
    });
  });

  it('reads a permit that shares its line with the page footer', async () => {
    const parsed = await report('2025JUNDETAILED.pdf');

    expectComplete(parsed);
    expect(parsed.permits.find((permit) => permit.permitId === 'C25-1658')).toMatchObject({
      workType: 'BldgAlter',
      issuedTo: 'HPM INC^',
      parcelId: '00801166000',
      valuation: 3_000_000,
    });
  });

  it('reads negative units', async () => {
    const parsed = await report('2020JULYDETAILED.pdf');

    expectComplete(parsed);
    expect(parsed.permits.find((permit) => permit.permitId === 'R20-2053')?.units).toBe(-3);
  });
});
