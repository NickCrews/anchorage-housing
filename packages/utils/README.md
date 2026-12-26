# `@anchorage-housing/utils`

Helpers shared by the scraper packages and by code that runs in the browser.

**This package has no runtime dependencies, and must keep it that way.** It
uses only Node built-ins (`fetch`, `AbortSignal`, `performance`, `fs`, `child_process`), so every
package can depend on it without pulling in anything else. Code that needs a
third-party library belongs in the package that uses it.

| module | what it is |
| --- | --- |
| `dates` | ISO `YYYY-MM-DD` dates, the representation used throughout |
| `csv` | `parseCsv` and `formatCsvRow`: the CSV of the hand-maintained files, every value text; `blank`: an empty field as null. Imports nothing, so the browser UI can use it too |
| `git` | `gitCommit`: the commit a folder is checked out at. Runs `git`, so only Node code can import it |
| `log` | leveled logging to stderr; `describeError` and `rootCause` for run logs |
| `checks` | `CheckResult` and `report`: the data-quality checks a run ends with, logged, and whether any error-severity one failed |
| `progress` | `Progress`: periodic `done/total, failed, elapsed, left` lines for a long pass; `formatDuration` |
| `concurrency` | `mapWithConcurrency`: one job per item, at most N at a time |
| `pace` | `TokenBucket` and `Pacer`: a request rate per remote service, with the service's failure policy: what counts as a rate limit and a timeout (`classify`), whether a rate limit slows down and waits or pauses every request (`rateLimit`), and whether a lowered rate recovers (`recoverAfter`) |
| `retry` | `withRetries`: the paced attempt loop; each failure goes to the pacer, which applies its policy |
| `http` | `fetchText`: a GET with a timeout that throws `HttpStatusError` (with any `Retry-After`) on a non-2xx response; `fetchCookies`: the cookies a page sets, for a `Cookie` header |
| `airbnbValues` | `LISTING_TYPES` and `BUILDING_TYPES`, the closed sets the Airbnb columns hold, with their types, Imports nothing, so the browser UI uses it too |
| `sql` | `sqlLiteral` and `sqlList`: SQL string literals for SQL built as strings. Imports nothing, so the browser UI uses it too |
| `muni_geography` | `MUNICIPALITY_BOUNDARY`: the Muni's boundary as GeoJSON, which `municipality.sql` builds; `MUNICIPALITY_BOUNDING_BOX` is its extent; `inMunicipality` tests a coordinate against it, `inRings` tests one against any rings (the community councils use it), and `boundingBox` finds any collection's extent. A folder, imported as `@anchorage-housing/utils/muni_geography` |

Import by module path:

```ts
import { addDays } from '@anchorage-housing/utils/dates';
```

`muni_geography/municipality.sql` builds `municipality.geojson` from the
Muni's community council polygons and explains the 1 km padding; rerun it
rather than editing the GeoJSON by hand.

Each service gets its own `Pacer`, made once with that service's limits and
policy; every call to the service passes it to `withRetries`. By default a
429 (`HttpStatusError`) halves the rate and is retried after a wait, honouring
`Retry-After`; the CityView portal, ArcGIS and the geocoder use that.
Airbnb's requests are paced by airbnb-dlp instead.
