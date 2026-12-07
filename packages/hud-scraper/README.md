# `@anchorage-housing/hud-scraper`

The HUD scrape, `pnpm scrape hud`: reads HUD's Fair Market Rents for the
Municipality of Anchorage from the [HUD User API](https://www.huduser.gov/portal/dataset/fmr-api.html),
one fiscal year per request from FY2017 to the current one, into
`hud_fair_market_rents`. A Fair Market Rent is HUD's 40th-percentile gross
rent (rent plus utilities) for a dwelling of each bedroom count, set once a
fiscal year; HUD's fiscal year N starts October 1 of year N-1.
Fair Market Rent is defined in [TERMINOLOGY.md](TERMINOLOGY.md).

The API needs a free token, from
<https://www.huduser.gov/hudapi/public/register>, in `HUD_API_TOKEN`.
`pnpm scrape` reads it from the repo's git-ignored `.env`:

```sh
printf 'HUD_API_TOKEN=%s\n' "$(pbpaste)" >> .env   # token on the clipboard
```

Without one the scrape logs a failed run and changes nothing. HUD's bulk
spreadsheets sit behind a browser challenge, so the scrape does not read
them.

```sh
pnpm scrape hud
```

Each scrape replaces the rows of the years it read, and logs itself in
`hud_scrape_runs`. A rent outside $300 to $10,000 a month fails the scrape.

HUD's answer names the FMR area ("Anchorage, AK HUD Metro FMR Area") but
gives no code for it, so `area_code` is the entity asked for,
`0202099999`. `test/scrape.test.ts` holds a recorded answer.
