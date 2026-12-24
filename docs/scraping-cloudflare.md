# Scraping sites behind Cloudflare

muni.org is behind Cloudflare. It serves the CityView license portal
(`packages/licenses-client`) and Development Services' permit reports
(`packages/permits-client`). Cloudflare refuses a request in three ways, and
each has its own cause:

- **403 with `cf-mitigated: challenge`**, a "Just a moment..." page: a
  challenge, asking for a browser that runs Cloudflare's JavaScript. The
  error reads `HTTP 403 for <url>: a Cloudflare challenge; cf-ray <id>`; the
  cf-ray id lets the site's owner find the request in Cloudflare's logs.
  Whether a request is challenged depends on the network it comes from, not
  the client, so a challenge seen locally says nothing about CI: test there
  with `workflow_dispatch`. Don't get past one by imitating a browser.
- **429**: a rate limit. The default policy of `Pacer` (`utils/pace`) halves
  the request rate and retries after a wait.
- **520 and timeouts**: the server behind Cloudflare failing. They are
  retried, and the reads that still fail count against a scrape's
  failure-rate check.

## What muni.org has challenged

- 2026-12-18, from a Claude Code cloud sandbox: curl and Node's `fetch` were
  both challenged on every HTML page tried (Development Services' permit
  activity reports page, the home page, CityView). PDFs under `/Documents/`
  answered 200.
- GitHub's runners read CityView through 2026-12-17. Since 2026-12-18 every
  one has been challenged, whatever its operating system, region or client, so
  the license scrape fails before reading a page. Cloudflare WARP and Tor are
  challenged too. The permit scrape, first run on 2026-12-18, has never
  succeeded there. Tests and options are in
  [#126](https://github.com/NickCrews/anchorage-housing/issues/126).
- CityView answers 429 to GitHub's runners above about one request a second
  (see [`packages/licenses-client`](../packages/licenses-client/README.md#pacing)).
