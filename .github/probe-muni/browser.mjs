// Loads the License Locator in headless Firefox, then fetches the Locator's
// results and license pages from inside it, as the page's own scripts do.
import { firefox } from 'playwright';

const ORIGIN = 'https://www.muni.org';
const browser = await firefox.launch();
const page = await browser.newPage();
await page.goto(`${ORIGIN}/CityViewPortal/License/Locator`, { timeout: 60_000 });
console.log(`RESULT locator "${await page.title()}"`);

const results = await page.evaluate(async () => {
  const res = await fetch('/CityViewPortal/License/LocatorResults?searchValue=*&jurisdictionFilter=&licenseType=&pageNumber=0', {
    headers: { 'X-Requested-With': 'XMLHttpRequest' },
  });
  return { status: res.status, mitigated: res.headers.get('cf-mitigated'), body: await res.text() };
});
console.log(`RESULT in-page results ${results.status} ${results.mitigated ?? 'no-challenge'} ${results.body.length} chars`);
try {
  const json = JSON.parse(results.body);
  const text = json.View.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  console.log(`VIEW TEXT ${text.slice(0, 1500)}`);
  console.log(`MARKERS ${JSON.stringify(json.LocationMarkers).slice(0, 800)}`);
} catch {
  console.log(`BODY ${results.body.slice(0, 300)}`);
}

for (const id of [13923, 16427]) {
  const r = await page.evaluate(async (id) => {
    const res = await fetch(`/CityViewPortal/License/Status?licenseId=${id}&category=B`);
    const body = await res.text();
    return { status: res.status, mitigated: res.headers.get('cf-mitigated'), title: /<title[^>]*>([^<]*)/i.exec(body)?.[1]?.trim() };
  }, id);
  console.log(`RESULT in-page status ${id} ${r.status} ${r.mitigated ?? 'no-challenge'} "${r.title}"`);
}
await browser.close();
