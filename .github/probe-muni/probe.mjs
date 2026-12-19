// Fetches muni.org's CityView endpoints with Node's fetch and with impit, and
// prints each response's status and whether Cloudflare challenged it.
import { Impit } from 'impit';

const BASE = 'https://www.muni.org/CityViewPortal';
const TARGETS = [
  ['locator', `${BASE}/License/Locator`],
  ['status', `${BASE}/License/Status?licenseId=13923&category=B`],
];
const CLIENTS = {
  fetch: (url) => fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(30_000) }),
  'impit-chrome': (url) => new Impit({ browser: 'chrome', timeout: 30_000 }).fetch(url),
  'impit-firefox': (url) => new Impit({ browser: 'firefox', timeout: 30_000 }).fetch(url),
};

const ip = await fetch('https://api.ipify.org').then((r) => r.text()).catch((e) => `unknown (${e.message})`);
console.log(`runner ip ${ip}`);
for (const [name, client] of Object.entries(CLIENTS)) {
  for (const [target, url] of TARGETS) {
    try {
      const res = await client(url);
      const body = await res.text();
      const challenged = res.headers.get('cf-mitigated') === 'challenge';
      const title = /<title[^>]*>([^<]*)/i.exec(body)?.[1]?.trim() ?? '';
      console.log(`RESULT ${name} ${target} ${res.status} ${challenged ? 'challenged' : 'passed'} cf-ray=${res.headers.get('cf-ray')} title="${title}"`);
    } catch (err) {
      console.log(`RESULT ${name} ${target} error ${err.name}: ${err.message}`);
    }
  }
}
