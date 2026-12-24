# SCA Eagles Master Schedule

School-branded public athletics schedule for Scottsdale Christian Academy.

## Publishing and configuration

This repository is a **fresh import**: no commits or previous account history were transferred.
The action uses two GitHub repository secrets instead of storing workbook URLs in the source:

- `SCA_FACILITIES_URL` — the read-only Field & Gym Excel workbook share link.
- `SCA_TRANSPORTATION_URL` — the read-only Transportation Excel workbook share link.

Configure both at **Settings → Secrets and variables → Actions → New repository secret**.
The source links should not be pasted into commits or public issues.

With both secrets configured, run **Actions → Refresh SCA schedules → Run workflow**.
GitHub Pages should use **Settings → Pages → Source: GitHub Actions**.

The workflow publishes the site to the organization root: `https://sca-eagles.github.io/`.

## How the files fit together

- `dashboard/`: static website, published to the root of GitHub Pages.
- `scripts/refresh.mjs`: downloads the read-only source spreadsheets and generates site JSON.
- `data/`: latest successful copies of normalized schedule JSON; updated by Actions.
- `.github/workflows/refresh.yml`: updates the website approximately twice hourly.

Only athletics transportation rows from the active academic-year sheet are included in the published transport JSON. Event names like field trips, teacher surnames, or grade-only labels are excluded. Middle school golf, swimming, cross-country, and spiritline are included.

## Operations

Do not retire the original site until the new site and its automatic refresh have been verified. Update any coach/parent shortcuts to the new website only after testing.

## Official game locations

Game cards in Today, Month and Timeline open accessible details dialogs. The
build runs `scripts/game-locations.mjs` to publish `game-locations.json` from
AZPreps365's SCA team schedules and the CCSL QuickScores schedule list. The
official schedule supplies the game venue. When the venue name uniquely matches a school in the AIA member-school
directory, the directory can supply a missing Arizona street address,
including bracket games. Existing QuickScores venue addresses take priority.
The dashboard links to the official schedule and address sources.

Matching requires the same date, team category and, when specified, opponent.
Duplicate matches require a unique start time. Conditional playoff placeholders,
unknown team categories and unmatched games show missing details rather than a
predicted venue. New sources/league categories must be explicitly supported by
the parser. Source fetch failures omit affected results, and the UI rejects
location data older than 36 hours. A missing address never gets a directions link.

Validation: `node --test tests/game-locations.test.mjs`. To inspect a standalone
refresh without spreadsheet credentials: `node scripts/game-locations.mjs /tmp/sca-locations`.


## Family features and schedule reliability

My Teams saves multiple favorites on the device. Individual team/school selections survive reloads. Shared URLs carry the view, date, and selection; they do not overwrite another family's saved favorites. The Games view lists a 14-day range of competitions. Game links match the exact published event and fall back to its date if it no longer matches.

Recent schedule changes start with the first successful upgraded refresh. Each later successful refresh compares normalized public calendar events by their existing UID. The published list keeps added and removed events, and updates to the date, start, end, or location, for 72 hours (maximum 1,000 entries). Description or title edits still revise the subscribed calendar and are left off that list. A removed entry is not proof of cancellation. Date or identity changes may appear as a removal and addition. The calendar state in data/calendar-state.json preserves revisions and does not change existing calendar URLs or UIDs. Calendar providers control their own sync intervals.

The browser stores a validated complete published schedule snapshot, and a service worker caches the website shell for later offline visits. Offline data is labeled with the last successful Arizona update; it cannot provide live official locations. The site must first be opened successfully online.

The transportation worksheet defaults to the academic year starting July 1 in Arizona. Set the repository Actions variable SCA_SCHOOL_YEAR (for example 2026-2027) if a different rollover date is needed. The refresh refuses a missing expected sheet or changed transportation columns; it never silently selects an older year.

The published `status.json` includes `fetchedAt` for the schedule snapshot and `lastCheckedAt` for the latest successful pipeline check. GitHub Pages is redeployed after every successful refresh, even when the Excel exports are unchanged and no data commit is made. Consumers should read freshness from `https://sca-eagles.github.io/status.json`, not from the git copy of `data/status.json`, because timestamp-only updates are intentionally not committed.

The Schedule Health workflow checks the published `lastCheckedAt` (falling back to `fetchedAt`) and the latest completed refresh. It runs after each refresh and on an hourly backup schedule. Unchanged daily exports are not treated as stale when the pipeline checked within 90 minutes. A failed refresh, a failed source, or a refresh that stopped running still fails the check. GitHub failure notification delivery depends on user/repository notification settings. It does not change the external Cloudflare trigger.

Run `npm ci` and `npm test` for logic regressions; run `npx playwright install chromium` and `npm run test:browser` for desktop and iPhone-sized Chromium tests. Browser tests use existing published repository data through a local fixture server, not the live Excel sources.
