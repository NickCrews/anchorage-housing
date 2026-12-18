/**
 * Development Services' Permit Activity Reports page, which links every
 * monthly report as a PDF: a "Detail" report (every building permit
 * processed that month, parsed by `report.ts`) and a "Summary" report (counts by type), plus
 * a weekly valuation summary. Only the detailed reports are listed here.
 *
 * muni.org sits behind Cloudflare, which answers some networks' requests for
 * its HTML pages with a challenge, whatever the client.
 */

import { fetchText, statusError } from '@anchorage-housing/utils/http';
import { Pacer } from '@anchorage-housing/utils/pace';
import { withRetries } from '@anchorage-housing/utils/retry';

import { parsePermitReport, type PermitReport } from './report.ts';

export const REPORTS_PAGE_URL =
  'https://www.muni.org/departments/public_works_infrastructure/development_services/permits_inspections/permit_activity_reports.php';

const TIMEOUT_MS = 60_000;
const ATTEMPTS = 4;
const RETRY_BACKOFF_MS = 2_000;

/**
 * Every detailed report the page links, oldest folder last as the page
 * orders them. Each URL is absolute and keeps the page's `?t=` query, which
 * changes when the Muni uploads the file again.
 *
 * A detailed report is a link into the page's "Permit activity reports"
 * folder whose file name contains "detail" in any case: `26NovDetailRpt.pdf`,
 * `2024MARDETAIL.pdf`, `2019NOVDetailled.pdf`. The links carry no text.
 */
export function detailedReportUrls(html: string, pageUrl: string = REPORTS_PAGE_URL): string[] {
  const base = /<base\s[^>]*href="([^"]+)"/i.exec(html)?.[1] ?? pageUrl;
  const urls: string[] = [];
  for (const [, href] of html.matchAll(/<a\s[^>]*href="([^"]+)"/gi)) {
    const decoded = decodeEntities(href!);
    const path = decoded.split('?')[0]!;
    if (!/\/Permit activity reports\//i.test(path)) continue;
    const file = path.split('/').at(-1)!;
    if (!/detail/i.test(file) || !/\.pdf$/i.test(file)) continue;
    const url = new URL(decoded, base).href;
    if (!urls.includes(url)) urls.push(url);
  }
  return urls;
}

function decodeEntities(text: string): string {
  return text.replaceAll('&amp;', '&');
}

export type FetchReportList = () => Promise<string[]>;
export type FetchReport = (url: string) => Promise<PermitReport>;

function reportsPacer(): Pacer {
  return new Pacer({ rate: 1, service: "muni.org's permit activity reports" });
}

/** The live page's detailed report URLs; throws when the page links none. */
export function liveReportList(pacer: Pacer = reportsPacer()): FetchReportList {
  return async () => {
    const html = await withRetries(() => fetchText(REPORTS_PAGE_URL, TIMEOUT_MS), {
      label: 'the permit activity reports page',
      attempts: ATTEMPTS,
      backoffMs: RETRY_BACKOFF_MS,
      pacer,
    });
    const urls = detailedReportUrls(html);
    if (urls.length === 0) throw new Error(`${REPORTS_PAGE_URL} links no detailed permit report`);
    return urls;
  };
}

/** Download and parse one report, paced and retried. A parse failure is not retried. */
export function liveReportFetcher(pacer: Pacer = reportsPacer()): FetchReport {
  return async (url) => {
    const pdf = await withRetries(() => fetchBytes(url), {
      label: url,
      attempts: ATTEMPTS,
      backoffMs: RETRY_BACKOFF_MS,
      pacer,
    });
    return parsePermitReport(pdf);
  };
}

async function fetchBytes(url: string): Promise<Uint8Array> {
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  const body = new Uint8Array(await response.arrayBuffer());
  if (!response.ok) throw statusError(response, url, new TextDecoder().decode(body));
  return body;
}
