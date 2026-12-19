// Fetches CityView with impit emulating Firefox, through one route.
// Usage: node impit.mjs <name> [<proxy url>]
import { Impit } from 'impit';

const [name, proxyUrl] = process.argv.slice(2);
const impit = new Impit({ browser: 'firefox', timeout: 60_000, ...(proxyUrl ? { proxyUrl } : {}) });
const base = 'https://www.muni.org/CityViewPortal/License';
let cookie = '';
for (const [label, url, headers] of [
  ['locator', `${base}/Locator`, {}],
  ['results', `${base}/LocatorResults?searchValue=*&jurisdictionFilter=&licenseType=&pageNumber=0`, { 'X-Requested-With': 'XMLHttpRequest' }],
  ['status-13923', `${base}/Status?licenseId=13923&category=B`, {}],
]) {
  try {
    const res = await impit.fetch(url, { headers: { ...headers, ...(cookie ? { Cookie: cookie } : {}) } });
    const body = await res.text();
    const set = res.headers.getSetCookie?.() ?? [];
    if (set.length) cookie = [cookie, ...set.map((c) => c.split(';')[0])].filter(Boolean).join('; ');
    const title = /<title[^>]*>([^<]*)/i.exec(body)?.[1]?.trim() ?? body.slice(0, 40).replace(/\s+/g, ' ');
    console.log(`RESULT impit ${name} ${label} ${res.status} ${res.headers.get('cf-mitigated') ?? 'no-challenge'} "${title}"`);
  } catch (err) {
    console.log(`RESULT impit ${name} ${label} error ${err.message}`);
  }
}
