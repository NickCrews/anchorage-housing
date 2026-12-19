// Gets Cloudflare's clearance for CityView in headless Firefox, then tries
// the clearance cookies from the browser itself, from impit emulating
// Firefox, and from Node's fetch.
import { Impit } from 'impit';
import { firefox } from 'playwright';

const ORIGIN = 'https://www.muni.org';
const LOCATOR = `${ORIGIN}/CityViewPortal/License/Locator`;
const PAGES = [13923, 16427, 50].map((id) => `${ORIGIN}/CityViewPortal/License/Status?licenseId=${id}&category=B`);
const RESULTS = `${ORIGIN}/CityViewPortal/License/LocatorResults?searchValue=*&jurisdictionFilter=&licenseType=&pageNumber=0`;

const notChallenged = () => !document.title.startsWith('Just a moment');

const browser = await firefox.launch();
const page = await browser.newPage();
const start = Date.now();
await page.goto(LOCATOR, { timeout: 60_000 });
await page.waitForFunction(notChallenged, null, { timeout: 60_000 }).catch(() => {});
console.log(`RESULT browser locator "${await page.title()}" after ${Date.now() - start} ms`);

for (const url of PAGES) {
  const t = Date.now();
  const response = await page.goto(url, { timeout: 60_000 });
  await page.waitForFunction(notChallenged, null, { timeout: 60_000 }).catch(() => {});
  console.log(`RESULT browser ${url.split('?')[1]} first=${response?.status()} "${await page.title()}" after ${Date.now() - t} ms`);
}

const cookies = await page.context().cookies();
const cookie = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
const userAgent = await page.evaluate(() => navigator.userAgent);
console.log(`clearance ${cookies.some((c) => c.name === 'cf_clearance')} ua=${userAgent}`);
await browser.close();

const headers = { Cookie: cookie, 'User-Agent': userAgent };
const clients = {
  'impit-firefox': (url, extra = {}) => new Impit({ browser: 'firefox', timeout: 30_000 }).fetch(url, { headers: { ...headers, ...extra } }),
  fetch: (url, extra = {}) => fetch(url, { headers: { ...headers, ...extra }, redirect: 'manual' }),
};
for (const [name, client] of Object.entries(clients)) {
  for (const url of [...PAGES, RESULTS]) {
    try {
      const extra = url === RESULTS ? { 'X-Requested-With': 'XMLHttpRequest' } : {};
      const res = await client(url, extra);
      const body = await res.text();
      const title = /<title[^>]*>([^<]*)/i.exec(body)?.[1]?.trim() ?? body.slice(0, 40);
      console.log(`RESULT ${name} ${url.split('/').pop().slice(0, 40)} ${res.status} ${res.headers.get('cf-mitigated') ?? 'no-challenge'} "${title}"`);
    } catch (err) {
      console.log(`RESULT ${name} ${url.split('/').pop().slice(0, 40)} error ${err.message}`);
    }
  }
}
