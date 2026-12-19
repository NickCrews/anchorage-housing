// Loads CityView in headless Chromium and Firefox and reports whether
// Cloudflare's challenge resolves.
import { chromium, firefox } from 'playwright';

const URLS = [
  'https://www.muni.org/CityViewPortal/License/Locator',
  'https://www.muni.org/CityViewPortal/License/Status?licenseId=13923&category=B',
];

for (const [name, type] of [['chromium', chromium], ['firefox', firefox]]) {
  const browser = await type.launch();
  const page = await browser.newPage();
  for (const url of URLS) {
    try {
      const response = await page.goto(url, { timeout: 60_000 });
      // A solved challenge reloads the page with the real title.
      await page.waitForFunction(() => !document.title.startsWith('Just a moment'), null, { timeout: 30_000 }).catch(() => {});
      const title = await page.title();
      const passed = !title.startsWith('Just a moment');
      console.log(`RESULT ${name} ${new URL(url).pathname} first=${response?.status()} ${passed ? 'passed' : 'challenged'} title="${title}"`);
    } catch (err) {
      console.log(`RESULT ${name} ${new URL(url).pathname} error ${err.message.split('\n')[0]}`);
    }
  }
  const cookies = (await page.context().cookies()).map((c) => c.name);
  console.log(`cookies ${name}: ${cookies.join(', ')}`);
  await browser.close();
}
