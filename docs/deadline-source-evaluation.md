# Deadline-aware discovery: source feasibility and integrity

Research checked: 2026-12-09. This is an implementation decision record, **not** an inventory of verified open jobs.

## Existing feed audit

- Lever, Greenhouse and Ashby are already normalized from official public employer boards. Preserve board IDs, exact employer URLs, conservative verification, session isolation, and five-minute successful-board caching.
- Previous parser matched only a small set of English application-date phrases; date conversion did not cover every recognized date format (notably numeric dates and day-first named months). It also merged all published dates into a single explicit category.
- Current Phase 5A reads a date only when it appears in an application-deadline context; rejects malformed full dates; retains source statement as supporting text; distinguishes priority, conditional, rolling, open-until-filled, and unpublished evidence.
- Dates without a published year remain evidence but are **not** converted into an assumed calendar year. A numeric MM/DD/YYYY date is treated as US-style; any future non-US provider will need source-specific locale parsing.
- The count of *actual* deadline-bearing jobs after this patch is **not yet measured** on a runtime with live providers. Do not claim the 100-opportunity goal has been met.

## Verified expansion through existing Greenhouse integration

Six additional employers had accessible official Greenhouse board pages when checked on 2026-12-09. Their boards are integrated through the existing registered-board adapter, without a new API key or web crawler:

| Employer | Sector | Official board | Public board vacancies at research time |
| --- | --- | --- | ---: |
| Data & Society | Nonprofit research / fellowships | https://job-boards.greenhouse.io/datasocietyresearchinstitute | 1 |
| Cell Signaling Technology | Life sciences / internship and engineering | https://job-boards.greenhouse.io/cellsignalingtechnology79 | 19 |
| Edmentum | Education technology | https://job-boards.greenhouse.io/edmentum | 40 |
| Planet | Earth observation and geospatial technology | https://job-boards.greenhouse.io/planetlabs | 113 |
| Samsung Semiconductor | Semiconductor research and engineering | https://job-boards.greenhouse.io/samsungsemiconductor | 71 |
| Submittable | Social-impact software | https://job-boards.greenhouse.io/submittable | 9 |

The counts above are snapshots of official public board pages, **not** counts of deadline-confirmed opportunities, nor claims that API retrieval succeeded. Real app retrieval and resulting deadline categories must still be checked after a local pull. Examples of genuinely published dates observed include the Data & Society New Futures Fellowship and specific Planet, Samsung Semiconductor, Edmentum and Submittable roles. Some Cell Signaling Technology internship descriptions say *applications reviewed by* a date; **review timing is not a guaranteed application closing date**, and the detector must not promote such statements to a confirmed deadline.

## Source selection

| Source | Verified published interface | Credentials / risk | Decision |
| --- | --- | --- | --- |
| USAJOBS Search | Official JSON REST Search API; contains `ApplicationCloseDate` (last date applications are accepted), `PositionEndDate` (last date posted), agency, source URL and application URL. | Requires a user-issued API key plus documented headers; published terms require accurate attribution, official listing links and no false OPM affiliation. | **First integration candidate once API access is obtained.** Filter for public applicants, bound pages and cache modestly; represent federal agencies as employers rather than describing USAJOBS as the employer. |
| USAJOBS Historic JOA | Official unauthenticated JSON endpoint with announcement closing type, dates and status; covers current *and* past announcements. | Not validated as a suitable *currently accepting applications* feed; cannot equate `PositionCloseDate` or historical records with a current confirmed opportunity. | Investigate separately, but do not activate without live-response status validation. |
| ORISE / Zintellect | Official ORISE research-program pages publish tables with `Application Deadline` columns; Zintellect describes opportunities across research, scholarship and internship programs. | The ORISE EPA table did not expose populated rows to our static page inspection; no documented public machine-readable Zintellect API was verified. | Strong research/fellowship candidate. Verify feed/HTML, access terms, live listing dates and stable identifiers before coding an adapter. |
| PageUp | Official developer API exists, but recruitment API docs describe OAuth customer credentials and scopes. | Do not confuse an employer's publicly viewable career pages/RSS with the privileged tenant API. | Test an individual employer's official permitted public feed before adding any board. |
| Workday | Employers publish public careers sites. | Public ATS internals and reuse permissions vary; no official cross-tenant public API contract verified for ATLAS. | Investigate employer-by-employer; do not use an undocumented aggregator shortcut. |
| PeopleAdmin | Official university recruitment pages exist. | No verified open, stable public structured feed or reuse terms. | Research candidates individually first. |

## Sources (official)

- https://developer.usajobs.gov/api-reference/get-api-search
- https://developer.usajobs.gov/guides/authentication
- https://developer.usajobs.gov/apirequest/index
- https://developer.usajobs.gov/api-reference/get-api-historicjoa
- https://orise.orau.gov/epa/current-research-opportunities.html
- https://www.zintellect.net/Home/About
- https://developers.pageuppeople.com/Api/Recruitment/Applicant

## Controlled rollout

1. User requests USAJOBS API access via https://developer.usajobs.gov/apirequest/ (never commit or paste the key into the PR). Store the authorization key and the contact email only in untracked server environment configuration.
2. Once credentials are available, implement a bounded server-only fetcher and fixtures using official Search API field names. Verify a *live* response before publishing results. Respect `ApplicationCloseDate`, `PositionEndDate`, and conditional closing type distinctly.
3. Add exact source-provider/link and agency-level identity checks across analysis, save and application-page verification before exposing results. Keep a modest retrieval quota and five-minute-or-longer cache. No background crawling.
4. Limit the source's share of general discoveries by source diversity controls, not by manufacturing deadlines or hiding important constraints.
5. Measure live confirmed, future deadlines grouped by actual employer, industry and opportunity type. The goal of 100 is aspirational; publish only verified current-source evidence.

Never scrape credentials, submit applications, invent application deadlines or merge/deploy this branch without approval.
