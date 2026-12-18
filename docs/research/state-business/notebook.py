# /// script
# requires-python = ">=3.11"
# dependencies = ["marimo", "duckdb", "pandas"]
# ///

import marimo

__generated_with = "0.26.1"
app = marimo.App(width="medium", app_title="Alaska business licenses, entities and officials")


@app.cell(hide_code=True)
def _():
    import hashlib
    import json
    import sys
    import tempfile
    import urllib.request
    from pathlib import Path

    import duckdb
    import marimo as mo
    import pandas as pd

    IN_BROWSER = sys.platform == "emscripten"
    return IN_BROWSER, Path, duckdb, hashlib, json, mo, pd, tempfile, urllib


@app.cell(hide_code=True)
def _(mo):
    mo.md(r"""
    # Alaska business licenses, entities and officials

    What the State of Alaska's Division of Corporations, Business and
    Professional Licensing publishes about every business licensed in Alaska,
    every corporation and LLC registered there, and the people and companies
    behind them; what each column means; and how the three tables join to each
    other.

    Every statement below is checked against the data as the notebook runs.
    A ✅ or ❌ beside it says whether it still holds; the summary at the end
    lists them all. The scrape that fills the tables is
    [`packages/state-business-scraper`](https://github.com/NickCrews/anchorage-housing/tree/main/packages/state-business-scraper),
    and this notebook converts the files the same way.

    **Where the data comes from.** *Live* downloads the Division's four CSV
    files, about 115 MB, and needs a real Python: run locally, or molab's
    server. The Division's server sends no CORS headers, so a browser cannot
    fetch them. *Published database* reads the `state_` tables from
    `anchoragehousing.info/anchorage_housing.duckdb`, as of its last weekly
    scrape, and also works in the browser (WebAssembly).
    """)
    return


@app.cell(hide_code=True)
def _(IN_BROWSER, mo):
    source = mo.ui.dropdown(
        options=["Live: the Division's downloads", "Published database"],
        value="Published database" if IN_BROWSER else "Live: the Division's downloads",
        label="Data from",
    )
    source
    return (source,)


@app.cell(hide_code=True)
def _(mo):
    def expect(name, passed, detail):
        """One checked statement, shown with its result."""
        return {"check": name, "passed": bool(passed), "detail": detail}

    def show_checks(checks):
        return mo.md(
            "\n".join(
                f"- {'✅' if c['passed'] else '❌'} **{c['check']}**: {c['detail']}" for c in checks
            )
        )

    return expect, show_checks


@app.cell(hide_code=True)
def _():
    # The scraper's conversion (packages/state-business-scraper/src/store.ts),
    # as SQL over the raw CSVs read with every column VARCHAR.
    def text(c):
        return f"nullif(trim(\"{c}\"), '')"

    def date(c):
        return f"CAST(try_strptime(split_part({text(c)}, ' ', 1), '%m/%d/%Y') AS DATE)"

    def zip_(c, plus):
        return f"{text(c)} || coalesce('-' || {text(plus)}, '')"

    def address(col, prefix):
        return [
            (f"{col}_line1", text(f"{prefix}ADDRESS1")),
            (f"{col}_line2", text(f"{prefix}ADDRESS2")),
            (f"{col}_city", text(f"{prefix}CITY")),
            (f"{col}_state", text(f"{prefix}STATEPROVINCE")),
            (f"{col}_zip", text(f"{prefix}ZIP")),
            (f"{col}_country", text(f"{prefix}COUNTRY")),
        ]

    LICENSE_COLUMNS = [
        ("license_number", text("LicenseNumber")),
        ("owners", text("Owners")),
        ("business_name", text("BusinessName")),
        ("status", text("Status")),
        ("issue_date", date("IssueDate")),
        ("renew_date", date("RenewDate")),
        ("expire_date", date("ExpireDate")),
        ("has_telemedicine", f"CASE {text('HasTelemedicine')} WHEN 'Yes' THEN true WHEN 'No' THEN false END"),
        ("physical_line1", text("PhysicalLine1")),
        ("physical_line2", text("PhysicalLine2")),
        ("physical_city", text("PhysicalCity")),
        ("physical_state", text("PhysicalState")),
        ("physical_zip", zip_("PhysicalZip", "PhysicalZipPlus")),
        ("physical_country", text("PhysicalCountry")),
        ("mailing_line1", text("MailingLine1")),
        ("mailing_line2", text("MailingLine2")),
        ("mailing_city", text("MailingCity")),
        ("mailing_state", text("MailingState")),
        ("mailing_zip", zip_("MailingZip", "MailingZipPlus")),
        ("mailing_country", text("MailingCountry")),
    ]
    ENTITY_COLUMNS = [
        ("entity_number", text("ENTITYNUMBER")),
        ("entity_type", text("CORPTYPE")),
        ("legal_name", text("LEGALNAME")),
        ("assumed_name", text("ASSUMEDNAME")),
        ("status", text("STATUS")),
        ("ak_formed_date", date("AKFORMEDDATE")),
        ("duration_expiration_date", date("DURATIONEXPIRATIONDATE")),
        ("is_perpetual", f"{text('DURATIONEXPIRATIONDATE')} = 'Perpetual'"),
        ("home_state", text("HOMESTATE")),
        ("home_country", text("HOMECOUNTRY")),
        ("next_biennial_report_due_date", date("NEXTBRDUEDATE")),
        ("registered_agent", text("REGISTEREDAGENT")),
        *address("mailing", "ENTITYMAILING"),
        *address("physical", "ENTITYPHYS"),
        *address("agent_mailing", "REGISTEREDMAIL"),
        *address("agent_physical", "REGISTEREDPHYS"),
    ]
    OFFICIAL_COLUMNS = [
        ("parent_entity_number", text("ParentEntityNumber")),
        ("parent_entity_name", text("ParentEntityName")),
        ("parent_entity_type", text("ParentRecordType")),
        ("official_entity_number", text("OfficialEntityNumber")),
        ("official_last_or_entity_name", text("OfficialLastOrEntityName")),
        ("official_first_name", text("OfficialFirstName")),
        ("official_title", text("OfficialTitle")),
    ]
    OUTPUTS = [
        ("state_business_licenses", LICENSE_COLUMNS, ["licenses"]),
        ("state_entities", ENTITY_COLUMNS, ["entities"]),
        ("state_entity_officials", OFFICIAL_COLUMNS, ["officials", "agents"]),
    ]
    DOWNLOADS = {
        "licenses": "https://www.commerce.alaska.gov/cbp/main/dbDownload/BusinessLicenseDownload",
        "entities": "https://www.commerce.alaska.gov/cbp/main/dbDownload/CorporationsDownload",
        "officials": "https://www.commerce.alaska.gov/cbp/main/dbDownload/OfficialsDownload",
        "agents": "https://www.commerce.alaska.gov/cbp/main/dbDownload/AgentsDownload",
    }
    PUBLISHED_DB = "https://anchoragehousing.info/anchorage_housing.duckdb"
    ARCGIS_LAYER = (
        "https://maps.commerce.alaska.gov/server/rest/services/Economics_Related/"
        "Business_Licenses/MapServer/2"
    )
    return ARCGIS_LAYER, DOWNLOADS, OUTPUTS, PUBLISHED_DB


@app.cell(hide_code=True)
def _(duckdb):
    con = duckdb.connect()
    return (con,)


@app.cell(hide_code=True)
async def _(
    DOWNLOADS,
    IN_BROWSER,
    OUTPUTS,
    PUBLISHED_DB,
    Path,
    con,
    hashlib,
    mo,
    pd,
    source,
    tempfile,
    urllib,
):
    # Builds state_business_licenses, state_entities and state_entity_officials
    # in `con`, from the downloads or the published database.
    LIVE = source.value.startswith("Live")
    downloads = None
    for _table, _, _ in OUTPUTS:
        _kind = con.sql(
            f"SELECT 'VIEW' FROM duckdb_views() WHERE view_name = '{_table}' AND database_name = 'memory' "
            f"UNION ALL SELECT 'TABLE' FROM duckdb_tables() WHERE table_name = '{_table}' AND database_name = 'memory'"
        ).fetchall()
        if _kind:
            con.sql(f"DROP {_kind[0][0]} {_table}")
    if LIVE:
        _dir = Path(tempfile.mkdtemp(prefix="state-business-"))
        _rows = []
        for _name, _url in DOWNLOADS.items():
            _request = urllib.request.Request(_url, headers={"User-Agent": "anchorage-housing notebook"})
            with urllib.request.urlopen(_request, timeout=600) as _response:
                _body = _response.read()
                _headers = dict(_response.headers)
            (_dir / f"{_name}.csv").write_bytes(_body)
            con.sql(
                f"CREATE OR REPLACE TABLE raw_{_name} AS SELECT * FROM read_csv('{_dir / _name}.csv', "
                "header = true, all_varchar = true, delim = ',', quote = '\"', escape = '\"')"
            )
            _rows.append(
                {
                    "download": _name,
                    "rows": con.sql(f"SELECT count(*) FROM raw_{_name}").fetchall()[0][0],
                    "MB": round(len(_body) / 1e6, 1),
                    "sha256": hashlib.sha256(_body).hexdigest()[:16],
                    "Content-Type": _headers.get("Content-Type"),
                    "Last-Modified": _headers.get("Last-Modified"),
                    "ETag": _headers.get("ETag"),
                    "Cache-Control": _headers.get("Cache-Control"),
                }
            )
        downloads = pd.DataFrame(_rows)
        for _table, _columns, _from in OUTPUTS:
            _select = ", ".join(f"{_sql} AS {_col}" for _col, _sql in _columns)
            con.sql(
                f"CREATE TABLE {_table} AS "
                + " UNION ALL ".join(f"SELECT {_select} FROM raw_{_n}" for _n in _from)
            )
    else:
        # Attached over HTTPS from a real Python; in the browser, fetched whole
        # (about 70 MB) and opened from memory.
        if IN_BROWSER:
            from pyodide.http import pyfetch

            _response = await pyfetch(PUBLISHED_DB)
            _path = Path(tempfile.gettempdir()) / "anchorage_housing.duckdb"
            _path.write_bytes(await _response.bytes())
            con.sql(f"ATTACH OR REPLACE '{_path}' AS pub (READ_ONLY)")
        else:
            con.sql(f"ATTACH OR REPLACE '{PUBLISHED_DB}' AS pub (READ_ONLY)")
        _has_state = con.sql(
            "SELECT count(*) FROM duckdb_tables() WHERE database_name = 'pub' AND table_name = 'state_entities'"
        ).fetchall()[0][0]
        mo.stop(not _has_state, mo.md("The published database has no `state_` tables yet. Choose *Live*."))
        for _table, _, _ in OUTPUTS:
            con.sql(f"CREATE VIEW {_table} AS SELECT * FROM pub.{_table}")
    return LIVE, downloads


@app.cell(hide_code=True)
def _(con):
    def sql(query):
        """A query's result as a DataFrame."""
        return con.sql(query).df()

    def one(query):
        """A query's single value."""
        return con.sql(query).fetchall()[0][0]

    return one, sql


@app.cell(hide_code=True)
def _(ARCGIS_LAYER, IN_BROWSER, LIVE, downloads, expect, json, mo, one, show_checks, urllib):
    # The files, and why not the ArcGIS layer.
    _checks = []
    _parts = [mo.md("## The files")]
    if LIVE:
        _parts.append(mo.ui.table(downloads, selection=None))
        _checks.append(
            expect(
                "no file says when it changed",
                downloads["Last-Modified"].isna().all() and downloads["ETag"].isna().all(),
                "no `Last-Modified` or `ETag`, so a scrape cannot ask whether a file changed; "
                "see the freshness section for what stands in",
            )
        )
        _checks.append(
            expect(
                "every file is a CSV",
                (downloads["Content-Type"] == "text/csv").all(),
                ", ".join(f"{d}: {t}" for d, t in zip(downloads["download"], downloads["Content-Type"])),
            )
        )
    else:
        _parts.append(mo.md("Read from the published database, so the files' headers are not shown."))
    _licenses = one("SELECT count(*) FROM state_business_licenses")
    if not IN_BROWSER:
        with urllib.request.urlopen(f"{ARCGIS_LAYER}/query?where=1%3D1&returnCountOnly=true&f=json") as _r:
            _layer = json.load(_r)["count"]
        _checks.append(
            expect(
                "the ArcGIS layer misses licenses the download has",
                _layer < _licenses,
                f"the Division's ArcGIS business license layer has {_layer:,} licenses and the download "
                f"{_licenses:,}: the layer keeps only Alaska addresses matched to a DCRA community, "
                f"so it drops {1 - _layer / _licenses:.0%}",
            )
        )
    _parts.append(show_checks(_checks))
    checks_files = _checks
    mo.vstack(_parts)
    return (checks_files,)


@app.cell(hide_code=True)
def _(expect, mo, one, show_checks, sql):
    # How current the files are.
    _newest = one("SELECT max(issue_date) FROM state_business_licenses")
    _by_day = sql(
        "SELECT issue_date, dayname(issue_date) AS day, count(*) AS licenses_issued "
        "FROM state_business_licenses WHERE issue_date >= (SELECT max(issue_date) FROM state_business_licenses) - 13 "
        "GROUP BY 1, 2 ORDER BY 1 DESC"
    )
    _weekend = _by_day[_by_day["day"].isin(["Saturday", "Sunday"])]["licenses_issued"].sum()
    checks_freshness = [
        expect(
            "licenses are issued every day",
            _weekend > 0,
            f"{_weekend} of the last two weeks' licenses were issued on a weekend, so the newest issue date "
            "is a fair sign of when the export was made",
        ),
    ]
    mo.vstack(
        [
            mo.md(
                f"""
    ## How current the files are

    The newest license was issued **{_newest}**. The scrape stores this as
    `state_scrape_runs.newest_license_issue_date` and warns
    (`state_downloads_fresh`) when it is more than a week old. On 2026-12-14
    (UTC) the newest was 2026-12-13, and two downloads minutes apart were
    byte-identical: the files look like a nightly export.
    """
            ),
            mo.ui.table(_by_day, selection=None),
            show_checks(checks_freshness),
        ]
    )
    return (checks_freshness,)


@app.cell(hide_code=True)
def _(expect, mo, one, show_checks, sql):
    # state_business_licenses
    _t = "state_business_licenses"
    _n = one(f"SELECT count(*) FROM {_t}")
    _expiry = sql(
        f"SELECT strftime(expire_date, '%m-%d') AS month_day, year(expire_date) AS year, count(*) AS licenses "
        f"FROM {_t} GROUP BY ALL ORDER BY 2"
    )
    _term = sql(
        f"SELECT renew_date IS NULL AS never_renewed, "
        f"year(expire_date) - year(coalesce(renew_date, issue_date)) AS years_to_expiry, count(*) AS licenses "
        f"FROM {_t} GROUP BY ALL ORDER BY 3 DESC"
    )
    _owners = sql(
        f"""SELECT CASE WHEN owners LIKE '%;%' THEN 'several people, separated by ;'
                    WHEN regexp_matches(upper(owners), '\\b(LLC|L\\.L\\.C\\.?|INC\\.?|CORP\\.?|CORPORATION|COMPANY|LTD)\\b') THEN 'a company'
                    ELSE 'a person, or a company without a suffix' END AS owners_is,
               count(*) AS licenses, round(100.0 * count(*) / sum(count(*)) OVER (), 1) AS pct
        FROM {_t} GROUP BY 1 ORDER BY 2 DESC"""
    )
    _per_owner = sql(
        f"SELECT licenses_held, count(*) AS owners FROM "
        f"(SELECT upper(owners) AS o, count(*) AS licenses_held FROM {_t} GROUP BY 1) GROUP BY 1 ORDER BY 1 LIMIT 6"
    )
    _top = sql(f"SELECT owners, count(*) AS licenses FROM {_t} GROUP BY 1 ORDER BY 2 DESC LIMIT 8")
    _muni = sql(
        f"""SELECT upper(physical_city) AS physical_city, count(*) AS licenses FROM {_t}
        WHERE physical_state = 'AK' AND upper(physical_city) IN
          ('ANCHORAGE', 'EAGLE RIVER', 'CHUGIAK', 'GIRDWOOD', 'JBER', 'INDIAN', 'BIRD CREEK',
           'ELMENDORF AFB', 'PETERS CREEK', 'FORT RICHARDSON', 'JOINT BASE ELMENDORF-RICHARDSON')
        GROUP BY 1 ORDER BY 2 DESC"""
    )
    _outside = one(f"SELECT avg(CASE WHEN physical_state IS DISTINCT FROM 'AK' THEN 1.0 ELSE 0 END) FROM {_t}")
    _never = sql(
        f"SELECT min(issue_date) AS earliest_issued, max(issue_date) AS latest_issued, count(*) AS licenses "
        f"FROM {_t} WHERE renew_date IS NULL"
    )
    checks_licenses = [
        expect("one row per license number", one(f"SELECT count(DISTINCT license_number) FROM {_t}") == _n, f"{_n:,} licenses"),
        expect("every license is Active", one(f"SELECT count(*) FROM {_t} WHERE status IS DISTINCT FROM 'Active'") == 0,
               "the file lists active licenses only; a license that lapses drops out"),
        expect("every license expires on December 31", (_expiry["month_day"] == "12-31").all(),
               "licenses run one or two calendar years, to Dec 31"),
        expect("a license expires one or two years after its last issue or renewal, rarely 0 or 3",
               _term[_term["years_to_expiry"].isin([1, 2])]["licenses"].sum() / _n > 0.9,
               "`renew_date` is NULL for a license never renewed; `issue_date` then starts its term"),
        expect("a never-renewed license is a recent one",
               str(_never["earliest_issued"][0]) >= "2023-01-01",
               f"the earliest never-renewed license was issued {_never['earliest_issued'][0]:%Y-%m-%d}"),
        expect("issue_date is missing only for a few old licenses",
               one(f"SELECT avg(CASE WHEN issue_date IS NULL THEN 1.0 ELSE 0 END) FROM {_t}") < 0.02,
               f"{one(f'SELECT count(*) FROM {_t} WHERE issue_date IS NULL'):,} have none"),
        expect("about one license in eight is for a business outside Alaska", 0.05 < _outside < 0.25,
               f"{_outside:.1%} have a physical address outside Alaska"),
        expect("has_telemedicine is always set", one(f"SELECT count(*) FROM {_t} WHERE has_telemedicine IS NULL") == 0,
               f"{one(f'SELECT count(*) FROM {_t} WHERE has_telemedicine'):,} offer telemedicine"),
    ]
    _this_year = one(f"SELECT year(max(issue_date)) FROM {_t}")
    _soon = _expiry[_expiry["year"] == _this_year]["licenses"].sum()
    mo.vstack(
        [
            mo.md(
                f"""
    ## `state_business_licenses`

    One row per active license: who holds it (`owners`), the name it trades
    under (`business_name`), when it was issued, last renewed and expires,
    and a physical and a mailing address. {_n:,} licenses.

    **Terms.** Every license expires on December 31, one or two years after
    it was issued or last renewed. {_soon:,} expire on December 31,
    {_this_year}; they drop out of the file in January unless renewed, so
    the count may dip each January. The scrape's minimum
    (`MIN_ROWS.licenses`, 60,000) leaves room for that.
    """
            ),
            mo.ui.table(_expiry, selection=None),
            mo.ui.table(_term, selection=None),
            mo.md(
                """
    **Owners.** `owners` is the licensee: a person, several people separated
    by `;` (often with a trailing `;` and doubled spaces), or a company. It
    equals `business_name` for most companies; a person usually trades under
    another name. Most owners hold one license; chains and franchises hold
    many.
    """
            ),
            mo.ui.table(_owners, selection=None),
            mo.hstack([mo.ui.table(_per_owner, selection=None), mo.ui.table(_top, selection=None)]),
            mo.md(
                """
    **Where.** `physical_city` is free text: case varies (`Anchorage`,
    `ANCHORAGE`, `anchorage`) and the Muni's communities appear under their
    own names. To select the Municipality of Anchorage, match these cities
    case-insensitively, or geocode the address; a zip prefix does not do it.
    """
            ),
            mo.ui.table(_muni, selection=None),
            show_checks(checks_licenses),
        ]
    )
    return (checks_licenses,)


@app.cell(hide_code=True)
def _(expect, mo, one, show_checks, sql):
    # state_entities
    _t = "state_entities"
    _n = one(f"SELECT count(*) FROM {_t}")
    _types = sql(f"SELECT entity_type, status, count(*) AS entities FROM {_t} GROUP BY ALL ORDER BY 3 DESC")
    _suffix = sql(
        f"""SELECT coalesce(nullif(regexp_extract(entity_number, '[A-Z]+$'), ''), '(digits only)') AS number_suffix,
               home_state = 'ALASKA' AS formed_in_alaska, count(*) AS entities
        FROM {_t} GROUP BY ALL ORDER BY 3 DESC"""
    )
    _home = sql(f"SELECT home_state, count(*) AS entities FROM {_t} GROUP BY 1 ORDER BY 2 DESC LIMIT 6")
    checks_entities = [
        expect("one row per entity number", one(f"SELECT count(DISTINCT entity_number) FROM {_t}") == _n, f"{_n:,} entities"),
        expect("statuses are Good Standing, Non-Compliant or Active Name",
               set(_types["status"]) <= {"Good Standing", "Non-Compliant", "Active Name"},
               "dissolved and withdrawn entities are not in the file"),
        expect("an entity is perpetual or has a duration date, never both",
               one(f"SELECT count(*) FROM {_t} WHERE is_perpetual AND duration_expiration_date IS NOT NULL") == 0
               and one(f"SELECT count(*) FROM {_t} WHERE NOT is_perpetual AND duration_expiration_date IS NULL") == 0,
               f"{one(f'SELECT count(*) FROM {_t} WHERE is_perpetual IS NULL')} have neither"),
        expect("D numbers are Alaska entities and F numbers foreign ones",
               one(f"SELECT avg(CASE WHEN home_state = 'ALASKA' THEN 1.0 ELSE 0 END) FROM {_t} WHERE regexp_matches(entity_number, '[0-9]D$')") > 0.99
               and one(f"SELECT avg(CASE WHEN home_state <> 'ALASKA' THEN 1.0 ELSE 0 END) FROM {_t} WHERE regexp_matches(entity_number, '[0-9]F$')") > 0.99,
               "older numbers end in D (domestic), F (foreign), PD or PF (partnerships); newer ones are digits only, "
               "whichever the home state; `home_state` is the field to use"),
    ]
    mo.vstack(
        [
            mo.md(
                f"""
    ## `state_entities`

    One row per entity registered with the Division: {_n:,} corporations,
    LLCs, partnerships, nonprofits and registered business names, formed in
    Alaska or registered there from elsewhere (`home_state`). Each has its own
    mailing and physical address and its registered agent's. `assumed_name`
    is set for {one(f"SELECT count(*) FROM {_t} WHERE assumed_name IS NOT NULL"):,}.
    A *Business Name Registration* is a name, not a company; its holder is
    its `Owner` official.
    """
            ),
            mo.ui.table(_types, selection=None),
            mo.hstack([mo.ui.table(_suffix, selection=None), mo.ui.table(_home, selection=None)]),
            show_checks(checks_entities),
        ]
    )
    return (checks_entities,)


@app.cell(hide_code=True)
def _(expect, mo, one, show_checks, sql):
    # state_entity_officials
    _t = "state_entity_officials"
    _n = one(f"SELECT count(*) FROM {_t}")
    _titles = sql(
        f"SELECT parent_entity_type, official_title, count(*) AS officials FROM {_t} "
        "GROUP BY ALL ORDER BY 3 DESC LIMIT 25"
    )
    _per = sql(
        f"SELECT officials, count(*) AS entities FROM (SELECT parent_entity_number, count(*) AS officials "
        f"FROM {_t} WHERE official_title <> 'Registered Agent' GROUP BY 1) GROUP BY 1 ORDER BY 1 LIMIT 10"
    )
    _agents = sql(
        f"SELECT official_last_or_entity_name AS agent, count(*) AS entities FROM {_t} "
        "WHERE official_title = 'Registered Agent' GROUP BY 1 ORDER BY 2 DESC LIMIT 8"
    )
    _llcs = one("SELECT count(*) FROM state_entities WHERE entity_type = 'Limited Liability Company'")
    _llcs_without = one(
        "SELECT count(*) FROM state_entities e WHERE entity_type = 'Limited Liability Company' AND NOT EXISTS "
        f"(SELECT 1 FROM {_t} o WHERE o.parent_entity_number = e.entity_number AND o.official_title IN ('Member', 'Manager'))"
    )
    _orphans = sql(
        f"SELECT parent_entity_type, count(*) AS officials FROM {_t} o WHERE NOT EXISTS "
        "(SELECT 1 FROM state_entities e WHERE e.entity_number = o.parent_entity_number) GROUP BY 1 ORDER BY 2 DESC"
    )
    _as_entity = one(f"SELECT count(*) FROM {_t} WHERE official_entity_number IS NOT NULL")
    _as_entity_found = one(
        f"SELECT count(*) FROM {_t} WHERE official_entity_number IN (SELECT entity_number FROM state_entities)"
    )
    _missed = one(
        f"""SELECT count(*) FROM {_t} o WHERE official_entity_number IS NULL AND official_first_name IS NULL
        AND upper(official_last_or_entity_name) IN (SELECT upper(legal_name) FROM state_entities)"""
    )
    _agent_match = one(
        f"""SELECT avg(CASE WHEN upper(e.registered_agent) = upper(trim(coalesce(o.official_first_name || ' ', '') || o.official_last_or_entity_name)) THEN 1.0 ELSE 0 END)
        FROM state_entities e JOIN {_t} o ON o.parent_entity_number = e.entity_number AND o.official_title = 'Registered Agent'"""
    )
    _repeats = one(f"SELECT (SELECT count(*) FROM {_t}) - (SELECT count(*) FROM (SELECT DISTINCT * FROM {_t}))")
    checks_officials = [
        expect("officials serve an entity in state_entities, or a mark", set(_orphans["parent_entity_type"]) <= {"Trademark", "Service Mark", "Certification Mark", "Collective Mark"},
               f"{_orphans['officials'].sum():,} officials belong to trademarks and service marks, which are not entities"),
        expect("nearly every LLC names a member or manager", _llcs_without / _llcs < 0.1,
               f"{_llcs_without:,} of {_llcs:,} LLCs name neither"),
        expect("an official's entity number, when set, is nearly always an entity here", _as_entity_found / _as_entity > 0.98,
               f"{_as_entity_found:,} of {_as_entity:,}"),
        expect("but an official that is an entity does not always have its number", _missed > 0,
               f"{_missed:,} officials with no first name and no entity number have a name that is an entity's legal name; "
               "match on name for those"),
        expect("state_entities.registered_agent is the agent official's name", _agent_match > 0.9,
               f"{_agent_match:.1%} match exactly, first name then last"),
        expect("a few rows repeat exactly", _repeats < 1000, f"{_repeats:,} exact repeats, kept as published"),
    ]
    mo.vstack(
        [
            mo.md(
                f"""
    ## `state_entity_officials`

    {_n:,} rows: one per official and title, so a person who is president
    and director has two, and one per registered agent
    (`official_title = 'Registered Agent'`, from the agents file). A person
    has `official_first_name` and `official_last_or_entity_name`; a company
    has its whole name in `official_last_or_entity_name` and, when it is a
    registered entity, usually `official_entity_number`. Which titles appear
    depends on the entity type: members and managers for LLCs, officers,
    directors and shareholders for corporations, partners for partnerships,
    an owner for a business name. `Alien Affiliate` is a corporation's
    foreign affiliate.
    """
            ),
            mo.ui.table(_titles, selection=None),
            mo.md(
                """
    Most entities name one or two officials. Registered agents are
    concentrated: a handful of commercial agent companies serve tens of
    thousands of entities, so an agent is no sign of who is behind one.
    """
            ),
            mo.hstack([mo.ui.table(_per, selection=None), mo.ui.table(_agents, selection=None)]),
            show_checks(checks_officials),
        ]
    )
    return (checks_officials,)


@app.cell(hide_code=True)
def _(expect, mo, one, show_checks, sql):
    # Linking licenses to entities.
    _norm = "regexp_replace(upper({}), '[^A-Z0-9]', '', 'g')"
    _kind = """CASE WHEN owners LIKE '%;%' THEN 'several people'
        WHEN regexp_matches(upper(owners), '\\b(LLC|L\\.L\\.C\\.?|INC\\.?|CORP\\.?|CORPORATION|COMPANY|LTD)\\b') THEN 'a company'
        ELSE 'other' END"""
    _match = sql(
        f"""SELECT {_kind} AS owners_is, count(*) AS licenses,
            round(100 * avg(CASE WHEN upper(owners) IN (SELECT upper(legal_name) FROM state_entities) THEN 1.0 ELSE 0 END), 1) AS pct_exact,
            round(100 * avg(CASE WHEN {_norm.format('owners')} IN (SELECT {_norm.format('legal_name')} FROM state_entities) THEN 1.0 ELSE 0 END), 1) AS pct_normalized
        FROM state_business_licenses GROUP BY 1 ORDER BY 2 DESC"""
    )
    _shared = sql(
        """SELECT upper(legal_name) AS legal_name, list(entity_number ORDER BY entity_number) AS entity_numbers,
               list(home_state ORDER BY entity_number) AS home_states
        FROM state_entities GROUP BY 1 HAVING count(*) > 1 ORDER BY 1"""
    )
    _ambiguous = one(
        """SELECT count(*) FROM (SELECT l.license_number FROM state_business_licenses l
        JOIN state_entities e ON upper(e.legal_name) = upper(l.owners) GROUP BY 1 HAVING count(*) > 1)"""
    )
    _company = _match[_match["owners_is"] == "a company"].iloc[0]
    checks_linking = [
        expect("most company licensees match an entity by name", _company["pct_exact"] > 85,
               f"{_company['pct_exact']}% exactly (case ignored), {_company['pct_normalized']}% ignoring punctuation and spaces"),
        expect("legal names are nearly unique", len(_shared) < 100,
               f"{len(_shared)} names belong to more than one entity, mostly the same name formed in two states"),
        expect("so few licenses match more than one entity", _ambiguous < 100, f"{_ambiguous} do"),
    ]
    mo.vstack(
        [
            mo.md(
                """
    ## Linking a license to its entity

    A license has no entity number; the only link is the owner's name.
    Matching `upper(owners)` to `upper(legal_name)` finds most companies;
    removing everything but letters and digits finds a few more
    (`ACME, L.L.C.` and `ACME LLC`). People and several-people owners
    match almost nothing, as they should: a sole proprietor has no entity.
    """
            ),
            mo.ui.table(_match, selection=None),
            mo.md("Legal names held by more than one entity, case ignored:"),
            mo.ui.table(_shared, selection=None),
            show_checks(checks_linking),
        ]
    )
    return (checks_linking,)


@app.cell(hide_code=True)
def _(
    checks_entities,
    checks_files,
    checks_freshness,
    checks_licenses,
    checks_linking,
    checks_officials,
    mo,
    pd,
):
    _all = pd.DataFrame(
        checks_files + checks_freshness + checks_licenses + checks_entities + checks_officials + checks_linking
    )
    _failed = int((~_all["passed"]).sum())
    mo.vstack(
        [
            mo.md(f"## Summary\n\n{len(_all) - _failed} of {len(_all)} statements hold."),
            mo.ui.table(_all, selection=None, page_size=50),
        ]
    )
    return


if __name__ == "__main__":
    app.run()
