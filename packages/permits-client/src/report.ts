/**
 * One monthly "Building Permit Activity Detail" report from Development
 * Services: every building permit processed in a month, under section headings
 * ("Commercial Application", "Residential Application", and in some months
 * "Other"), then a total line. The reports are PDFs printed from Excel with
 * real text: a header row (`Permit #`, `Worktype`, `Issued To`, `Address`,
 * `Parcel`, `Units`, `Legal`, `Valuation`) at the top of each page, one line
 * per permit, and a long value wrapped onto the next line.
 *
 * The report's `Issued:` line gives the month, but a permit is listed in the
 * month it was processed, not issued: for every new building in both, the
 * month matches the processed date in the Muni's Dwelling Units Dashboard,
 * and its issue date is often weeks later.
 *
 * The parser reads PDF.js's text items with their positions on the page as
 * displayed, so a page stored rotated reads like the rest. An item belongs to
 * the header whose left edge is the nearest at or left of it, except a dollar
 * amount right of `Units`, which is the valuation: that column is
 * right-aligned, so a long amount starts left of its header. A line with
 * text under `Permit #` and under another header starts a permit; any other
 * line continues the one above, and a permit id wrapped onto it is joined
 * without a space (`RETROF2210` + `02`).
 *
 * Page footers (`DB: V: 2`, `Page: 1 of 1`, the print time) are dropped by
 * their text before lines are formed: on a full page the footer shares a
 * baseline with the last permit. So is anything above a page's title.
 *
 * A header, section or total line that is missing or unreadable throws, so a
 * layout change fails the read instead of storing NULLs. `test/report.test.ts`
 * parses real reports.
 */

import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

import type { IsoDate } from '@anchorage-housing/utils/dates';

/** The report's sections, by the heading it prints over each. */
export const APPLICATIONS = ['Commercial', 'Residential', 'Other'] as const;
export type Application = (typeof APPLICATIONS)[number];

/** One permit line of a report. Text is as printed, with a wrapped line joined by a space. */
export interface ReportedPermit {
  /** `R26-3089`, `C26-2026`, `F26-1442`, `RETROE201528`. */
  permitId: string;
  /** The section the line is under. */
  application: Application;
  /** `BldgNew`, `BldgAlter`, `Reroof`, `Fire`; null when blank. */
  workType: string | null;
  /**
   * Who the permit was issued to: a contractor, `SPINELL HOMES INC *R'28`,
   * or the owner, `KRAUSE JILL E & GREGORY S`; `TBA '28` when not yet named.
   * Contractor names carry the report's suffixes (`'28`, `*R`, `^`, `+`, `~`).
   */
  issuedTo: string | null;
  /** House number and street without a suffix: `5967 TAKOTNA`, `E 4070 67TH`. */
  address: string | null;
  /** The Muni's 11-digit Parcel_ID, `00642162000`, or null when blank. */
  parcelId: string | null;
  /**
   * The Units column as printed. Filled unevenly: blank or 0 on many new
   * dwellings since 2022, square footage on some (`2990`), and negative on
   * some demolitions (`-3`).
   */
  units: number | null;
  /** `BIRCH MEADOW LT 54 G:1238`. */
  legal: string | null;
  /** Dollars, as declared on the application. */
  valuation: number | null;
}

export interface PermitReport {
  /** The month the report covers, from its `Issued:` line: '2026-11-01', '2026-11-30'. Permits processed in it. */
  periodStart: IsoDate;
  periodEnd: IsoDate;
  /** The report's own `Total Records:`. */
  totalRecords: number;
  /**
   * The report's own `Total Value:`, in dollars. Excel sums unrounded
   * valuations, so it can differ from the sum of the printed ones by cents.
   */
  totalValuation: number;
  permits: ReportedPermit[];
}

/** A text item, `x` from the page's left and `y` from its bottom, as displayed. */
export interface TextItem {
  page: number;
  x: number;
  y: number;
  text: string;
}

const HEADERS = ['Permit #', 'Worktype', 'Issued To', 'Address', 'Parcel', 'Units', 'Legal', 'Valuation'] as const;
type Header = (typeof HEADERS)[number];

const TITLE = 'Building Permit Activity Detail';

/** Items whose baselines differ by at most this many points are one line. */
const LINE_TOLERANCE = 2;
/** An item may start this many points left of its header and still be under it. */
const COLUMN_SLACK = 4;

const MONEY = /^\$?\d{1,3}(,\d{3})*\.\d\d$/;
const DATE_RANGE = /^(\d{2})\/(\d{2})\/(\d{4}) - (\d{2})\/(\d{2})\/(\d{4})$/;
const FOOTER = [/^DB:/, /^Page: \d+ of \d+$/, /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d\d:\d\d [AP]M$/];

export class ReportLayoutError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ReportLayoutError';
  }
}

export async function parsePermitReport(pdf: Uint8Array): Promise<PermitReport> {
  return parseItems(await textItems(pdf));
}

/** Every non-blank text item, page by page. */
async function textItems(pdf: Uint8Array): Promise<TextItem[]> {
  // PDF.js detaches the buffer it is given.
  const task = getDocument({ data: pdf.slice(), verbosity: 0 });
  try {
    const doc = await task.promise;
    const items: TextItem[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const viewport = page.getViewport({ scale: 1 });
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item)) continue;
        const text = item.str.trim();
        if (!text) continue;
        const [x, down] = viewport.convertToViewportPoint(item.transform[4] as number, item.transform[5] as number);
        items.push({ page: n, x: x!, y: viewport.height - down!, text });
      }
    }
    return items;
  } finally {
    await task.destroy();
  }
}

/** Items grouped into lines, top to bottom, each line's items left to right. */
function lines(items: readonly TextItem[]): TextItem[][] {
  const sorted = [...items].sort((a, b) => a.page - b.page || b.y - a.y || a.x - b.x);
  const out: TextItem[][] = [];
  for (const item of sorted) {
    const line = out.at(-1);
    const first = line?.[0];
    if (line && first && first.page === item.page && first.y - item.y <= LINE_TOLERANCE) line.push(item);
    else out.push([item]);
  }
  for (const line of out) line.sort((a, b) => a.x - b.x);
  return out;
}

export function parseItems(items: readonly TextItem[]): PermitReport {
  let range: [IsoDate, IsoDate] | null = null;
  let totals: { records: number; valuation: number } | null = null;
  let application: Application | null = null;
  let columns: Map<Header, number> | null = null;
  const permits: ReportedPermit[] = [];
  let cells: Map<Header, string[]> | null = null;

  const finish = (): void => {
    if (cells) permits.push(toPermit(cells, application));
    cells = null;
  };

  // Each page's title is its top line; a report has printed a stray `P` above it.
  const titleY = new Map(items.filter((item) => item.text === TITLE).map((item) => [item.page, item.y]));
  const body = items.filter(
    (item) =>
      !FOOTER.some((pattern) => pattern.test(item.text)) &&
      item.y <= (titleY.get(item.page) ?? Infinity) + LINE_TOLERANCE,
  );
  for (const line of lines(body)) {
    const texts = line.map((item) => item.text);
    const joined = texts.join(' ');

    if (joined === TITLE) continue;
    if (texts[0] === 'Issued:') {
      const match = DATE_RANGE.exec(texts.slice(1).join(' '));
      if (!match) throw new ReportLayoutError(`unreadable Issued: line: ${joined}`);
      const [, m1, d1, y1, m2, d2, y2] = match;
      range = [`${y1}-${m1}-${d1}`, `${y2}-${m2}-${d2}`];
      continue;
    }
    const heading = /^(?:(Commercial|Residential) Application|(Other))$/.exec(joined);
    if (heading) {
      finish();
      application = (heading[1] ?? heading[2]) as Application;
      continue;
    }
    if (texts[0] === 'Permit #') {
      finish();
      columns = headerColumns(line);
      continue;
    }
    if (texts[0] === 'Total Records:') {
      finish();
      totals = parseTotals(texts);
      continue;
    }
    if (!columns) throw new ReportLayoutError(`a line above the first header row: ${joined}`);
    if (totals) throw new ReportLayoutError(`a line below the total line: ${joined}`);

    const placed = line.map((item) => [columnOf(item, columns!), item.text] as const);
    const startsPermit = placed[0]![0] === 'Permit #' && placed.some(([header]) => header !== 'Permit #');
    if (startsPermit) {
      finish();
      cells = new Map();
    } else if (!cells) {
      throw new ReportLayoutError(`a continuation line with no permit above it: ${joined}`);
    }
    for (const [header, text] of placed) {
      const list = cells!.get(header) ?? [];
      list.push(text);
      cells!.set(header, list);
    }
  }
  finish();

  if (!range) throw new ReportLayoutError('no Issued: line');
  if (!totals) throw new ReportLayoutError('no Total Records: line');
  return {
    periodStart: range[0],
    periodEnd: range[1],
    totalRecords: totals.records,
    totalValuation: totals.valuation,
    permits,
  };
}

function headerColumns(line: readonly TextItem[]): Map<Header, number> {
  const columns = new Map<Header, number>();
  for (const item of line) {
    if ((HEADERS as readonly string[]).includes(item.text)) columns.set(item.text as Header, item.x);
  }
  const missing = HEADERS.filter((header) => !columns.has(header));
  if (missing.length) throw new ReportLayoutError(`the header row lacks ${missing.join(', ')}`);
  return columns;
}

function columnOf(item: TextItem, columns: ReadonlyMap<Header, number>): Header {
  if (MONEY.test(item.text) && item.x > columns.get('Units')! + COLUMN_SLACK) return 'Valuation';
  let best: Header = 'Permit #';
  for (const header of HEADERS) {
    if (columns.get(header)! <= item.x + COLUMN_SLACK) best = header;
  }
  return best;
}

function parseTotals(texts: readonly string[]): { records: number; valuation: number } {
  const records = Number(texts[1]);
  const valueAt = texts.indexOf('Total Value:');
  const valuation = valueAt < 0 ? NaN : money(texts[valueAt + 1] ?? '');
  if (!Number.isInteger(records) || Number.isNaN(valuation)) {
    throw new ReportLayoutError(`unreadable total line: ${texts.join(' ')}`);
  }
  return { records, valuation };
}

function money(text: string): number {
  return MONEY.test(text) ? Number(text.replace(/[$,]/g, '')) : NaN;
}

function toPermit(cells: ReadonlyMap<Header, string[]>, application: Application | null): ReportedPermit {
  const text = (header: Header): string | null => cells.get(header)?.join(' ') || null;
  const permitId = cells.get('Permit #')?.join('');
  if (!permitId) throw new ReportLayoutError('a permit line with no permit id');
  if (!application) throw new ReportLayoutError(`permit ${permitId} is above every section heading`);

  // A report printed through Distiller merges a units value with the start of the legal description: `0 SILVER CREST BLK`.
  const merged = /^(-?\d+) (.+)$/.exec(text('Units') ?? '');
  const units = merged ? merged[1]! : text('Units');
  const legal = merged ? [merged[2], text('Legal')].filter(Boolean).join(' ') : text('Legal');
  if (units !== null && !/^-?\d+$/.test(units)) {
    throw new ReportLayoutError(`permit ${permitId}: Units is not a whole number: ${units}`);
  }
  const valuation = text('Valuation');
  if (valuation !== null && Number.isNaN(money(valuation))) {
    throw new ReportLayoutError(`permit ${permitId}: Valuation is not an amount: ${valuation}`);
  }
  return {
    permitId,
    application,
    workType: text('Worktype'),
    issuedTo: text('Issued To'),
    address: text('Address'),
    parcelId: text('Parcel'),
    units: units === null ? null : Number(units),
    legal,
    valuation: valuation === null ? null : money(valuation),
  };
}
