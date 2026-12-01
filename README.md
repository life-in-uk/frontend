# Life in UK public design system

Internal review showcase for Issue #1, **Illustrated Everyday Britain**. This is not the production homepage. Issue #3 connects its existing Bank Holidays card to the Life in UK backend. Adjacent trust/type samples remain labelled demonstration data. The browser never fetches GOV.UK data.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. Review at 1440px and 390px widths. See [design conventions](docs/design-system.md) for brand decisions and web implementation details.

Validation:

```sh
npm test
npm run lint
npx tsc -b
npm run build
```

React, TypeScript and Vite remain the application foundation. Tailwind uses the v4 Vite plugin and CSS theme configuration. Lucide supplies UI icons. Radix Slot supports the button's `asChild` link composition; no additional UI framework or complex widget is required.

## Bank Holidays integration (Issue #3)

The card requests only `GET /api/bank-holidays`. The endpoint-specific typed boundary in `src/bank-holidays/api.ts` validates the accepted DTO: evidence artifact UUID and UTC observation timestamp, plus exactly one group for each supported division with title, calendar date, notes and bunting. It retains all divisions and provenance, but the card deliberately selects **England and Wales**.

Selection includes today in **Europe/London**, chooses the earliest event on or after that date, and preserves source order for equal dates. Empty/exhausted calendars display an explicit message. Holiday dates are validated calendar strings and formatted from their numeric components (e.g. `25 December 2026`), never parsed as instants. Evidence observation time is an instant and is displayed in UK time, labelled as observation rather than a new acquisition or editorial review.

The card loads independently, aborts on unmount and has a 10-second request deadline. Network errors, non-success HTTP responses (including 404/500), invalid JSON and malformed DTOs all show a fixed unavailable message with the existing official-source link. No fake fallback, raw errors, acquisition or inferred verification state is used.

### Local connection

Run the accepted backend against the existing development database using its normal setup, without invoking acquisition. Vite proxies the Bank Holidays and Underground paths to `http://127.0.0.1:8080` by default. For a backend on another port:

```sh
BANK_HOLIDAYS_API_TARGET=http://127.0.0.1:8081 npm run dev
```

Alternatively put that non-secret setting in a git-ignored `.env.local`. It is server-side Vite configuration, not a `VITE_` browser variable. No CORS change is needed. Production hosting must forward `/api/bank-holidays` to the backend on the same origin; the Vite development proxy is not production routing. The request target does not appear in presentation components.

### Focused tests

`npm test` uses Node's built-in test runner with TypeScript stripping (Node 22.18+). No test dependencies are installed. It covers request/validation, all divisions, deterministic selection, leap-date validation, UK-day boundaries, timezone-independent holiday formatting, provenance, malformed responses and network/HTTP failures.

Repeatable browser checks use an externally available Playwright installation with Chromium. Set `PLAYWRIGHT_MODULE` to its module file if it is outside this repository, and `FRONTEND_URL` to the running Vite URL:

```sh
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs FRONTEND_URL=http://127.0.0.1:5176 npm run test:browser
```

This checks pending/loading, title/date rendering, regional isolation, network/404/500/invalid responses, exhausted calendars, request deadline and the surrounding UI at 1440px and 390px. Fixtures are test-only. Add `REAL_BACKEND=1` to perform the final unmocked backend/browser check using already persisted evidence. It makes GET requests only and writes screenshots to `/tmp/life-uk-bank-holidays-review` (override with `SCREENSHOT_DIR`). Unit tests remain runnable without browsers, a backend or a database.

## Underground Current State (Issue #5)

The focused London Underground component reads only `GET /api/travel/underground` and can display persisted Current State. The frontend does not acquire, parse raw TfL data, poll, or project a snapshot. There are no other transport modes, location filtering, translations, Change History or freshness classifications.

`src/underground/api.ts` explicitly models `observedAt`, lines and statuses. Every field is validated before any facts render. Severity must be a signed 32-bit integer, matching the accepted backend Java `int`; it is retained without colour/ranking semantics. The accepted DTO always emits `reason: string | null` (missing source reasons become null). Invalid JSON/DTO and non-success responses fail closed.

All lines and statuses render in backend order, including repeated statuses. Keys include source positions; nothing is deduplicated or selected as primary/worst/best. Source names, descriptions and meaningful reasons retain their exact wording and whitespace. Null, empty or whitespace-only reasons add no fabricated explanation. Valid lines with no statuses still show their name without invented service information.

`Source observed: … UK time` formats the UTC instant in Europe/London; the exact timestamp is retained in the model and `<time datetime>`. It does not claim live service. A valid `200` with `lines: []` shows a neutral empty-observation message and timestamp. A `404`, `500`, network failure, request deadline or malformed response shows a distinct local unavailable message without fake facts. Loading is local, with a 10-second deadline and abort-on-unmount cleanup. Transport for London is identified through a normal attribution/navigation link, never a data request.

The new endpoint shares the existing server-side `BANK_HOLIDAYS_API_TARGET` backend setting, despite that setting's original endpoint-specific name. Both paths default to port 8080. For a separately running accepted backend:

```sh
BANK_HOLIDAYS_API_TARGET=http://127.0.0.1:8082 npm run dev
```

Production must route both relative API paths on the same origin. No CORS or backend configuration change is introduced by this frontend issue.

Validation:

```sh
node --test tests/underground.test.mjs
node --test tests/bank-holidays.test.mjs
npm test
npm run lint
npx tsc -b
npm run build
git diff --check
```

Use the same external Playwright/Chromium setup described above to run `npm run test:underground:browser`, setting `FRONTEND_URL` to the running Vite address. Default mode uses authored response fixtures to verify rendering, repeats, ordering, exact text, reasons, malformed/non-success responses, local loading, persisted-empty behaviour, no polling, cancellation and long-text wrapping at 1440px/390px. `REAL_BACKEND=1` instead performs an unmocked backend/browser verification and requires already persisted line facts. Set `REAL_BACKEND=unavailable` to verify a real development backend currently returning 404 without inserting a snapshot; this verifies the integration path and safe unavailable UI, not real line rendering. Neither mode triggers acquisition or changes evidence. Screenshots go to `/tmp/life-uk-underground-review`. The Bank Holidays browser regression suite isolates the new endpoint with a test-only empty response.

## Compact Underground status (Issue #7)

Presentation-only refinement of the same `GET /api/travel/underground` data. Each line is one compact row: a short rail in the line's TfL identity colour, the exact line name, and per status a small PCB-style LED beside the exact status text. Line colour and LED colour are independent systems.

`src/underground/presentation.ts` documents both frontend-local V1 rules:

- Line colours, keyed by backend `lineId`, are the RGB references from the TfL Colour standard, Issue 11 (https://content.tfl.gov.uk/tfl-colour-standard.pdf). Unknown ids get a neutral outlined marker.
- A status is classified only when its severity and description match the same Tube entry in TfL's severity metadata and that status is defined on https://tfl.gov.uk/status-updates/status-definitions: Good Service → normal; Minor Delays → disruption; Severe Delays, Suspended, Part Suspended, Planned Closure, Part Closure → severe. Anything else is shown as an unlit "not classified" LED.

LEDs breathe slowly (no blinking); `prefers-reduced-motion: reduce` keeps them static. Meaningful reasons are collapsed behind a button carrying `aria-expanded`, and reveal the exact source text. On wide screens the backend sequence fills two independent columns, the first half down the left and the rest down the right, so revealing a reason only lengthens its own column. Narrow screens use one column in backend order.

## Roads near you (Issue #9)

The Roads card reads only `GET /api/travel/roads?lat=<latitude>&lon=<longitude>` (backend Issue #30). It starts idle: no Roads request and no location prompt happen until the user chooses **Use my location**. The browser is then asked for one position (`getCurrentPosition`, never `watchPosition`); its coordinates are sent unchanged to the backend, which owns the 15 km relevance rule and nearest-first ordering. The frontend never filters, re-ranks or recalculates relevance, and never contacts National Highways.

`src/roads/api.ts` models the backend `RoadsResponse` exactly (absent provider values are explicit nulls) and validates every field, including geometry it does not display; malformed payloads fail closed. `404` shows "Road information is temporarily unavailable."; other failures, malformed data and the 10-second deadline show a retryable error. Unsupported geolocation, denied permission and failed/timed-out lookups each get their own message, with no raw browser error text and no automatic re-prompt.

Each disruption shows the road, direction, the provider's location description, the closure kind, any additional provider comment, the provider end time in UK time and the provider status. Provider codes such as `laneClosures` are shown as plain words ("Lane closures") without changing them. Distance is the backend's straight-line proximity in miles, not driving distance. Coordinates, geometry and provider IDs are never displayed. An empty result shows "No current National Highways disruptions found nearby." and never claims that roads are clear. The card shows the backend's snapshot time and National Highways attribution.

Coordinates are held only in component memory for the current page. **Refresh** reuses them without asking the browser again; **Use my location again** asks once more. Nothing is written to web storage, cookies or IndexedDB, and there is no polling.

Use the external Playwright setup described above to run `npm run test:roads:browser`. It mocks geolocation and every API response, so it needs no real location, backend or provider access.

## Place search for Roads (Issue #12)

The Roads card offers two equal ways to choose where to check: **Search postcode, town or place** and **Use my location**. Geolocation stays optional and is never requested automatically.

Search runs only on explicit submit (the Search button or Enter), never while typing. The query is trimmed; blank input sends nothing. `src/places/api.ts` calls `GET /api/places/search?q=…` (backend Issue #32, which alone talks to OS Names), models and validates `{query, places[], attribution}` strictly, and maps `400` to an invalid-query message, `502/503` to "temporarily unavailable", and other failures, malformed data and the 10-second deadline to a generic failure. Provider error bodies are never shown.

Several candidates are listed compactly by their backend `label` and type, with the returned OS attribution. Choosing one makes it the single active location and calls the existing Roads API with its coordinates; a single match is used directly. The active place stays visible ("Showing roads near …"), its OS attribution is shown with the Roads results, and National Highways attribution remains. No match shows "No matching place found." without falling back to geolocation. Coordinates and OS IDs are never displayed.

There is one active location at a time: choosing a place replaces a device location and vice versa. **Refresh** reuses the active location's in-memory coordinates. Queries, places and coordinates are held only in component memory; nothing is stored, logged or sent anywhere except these two backend endpoints.

Superseded work cannot win: a new search cancels the previous one, any location choice cancels a pending search, and each Roads lookup cancels and supersedes the previous one, with generation checks ignoring late responses. Place-search and Roads loading/error states are independent. `npm run test:roads:browser` covers these flows with mocked geolocation and responses only.

## Rail browser checks

`npm run test:rail:browser` requires an existing external Playwright installation
with its matching Chromium browser available. Set `PLAYWRIGHT_MODULE` to the
absolute path of that installation's module file, following the browser-test
setup above. No new project dependency is required.

Start the frontend in one terminal:

```sh
npm run dev -- --host 127.0.0.1 --port 5179 --strictPort
```

Then run the checks in another terminal:

```sh
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs FRONTEND_URL=http://127.0.0.1:5179 npm run test:rail:browser
```

The checks use authored Rail API response fixtures for station search, deferred
requests, loading, empty and unavailable states, partial cancellations, Delay
Repay links, arrivals/departures and English/Chinese rendering. They require no
backend, RDM credentials or live provider requests.

The results area includes one linked National Rail attribution/disclaimer in the
selected language. It retains the limited-board warning, provider timestamp and
Delay Repay explanation. Browser checks also verify the exact disclaimer in both
languages, wrapping at 390px/320px and no automatic Rail polling over two simulated
minutes. Station-directory source and ODbL notices remain separate.

Production must serve `/api/rail/` through the existing same-origin backend route;
the Vite proxy above is development-only. API keys belong only in the backend
process environment, never in browser variables or the bundle. The backend's
Rail production-readiness document records the remaining deployment, usage-limit
and missing RDM Schedule 2 policy checks. No public-release compliance guarantee
is implied by local test success.

## Homepage (design V1)

`/` implements the approved reference `docs/design/homepage-reference-v1.png`, replacing the internal design showcase. Shared chrome lives in `src/components/site/` (`SiteHeader`, `SiteFooter`); homepage sections in `src/components/home/`; pure selection/search logic in `src/home/`.

- Content comes from `GET /api/guides` (one request) and `GET /api/bank-holidays`. Only launched sections (`launchedTopics()` in `src/home/topics.ts`: Health & NHS, Money & Finance) are linked, counted or searched; other topics show `即将推出` without navigation. Family & Visa is never linked.
- Featured Guides use `FEATURED_GUIDE_SLUGS` when published and fill remaining places with the most recently updated Guides.
- Search is client-side and deterministic over published Guide titles/summaries and reviewed Money Quick Answer questions (`src/home/search.ts`). No external service.
- The transport panel shows no service data: stored Underground/Roads snapshots are stale and Rail awaits provider approval. Each mode links to the operator's official page. The Underground, Roads, Rail and full Bank Holidays cards are no longer mounted; their browser suites target the retired showcase.

```sh
node --test tests/home.test.mjs
PLAYWRIGHT_MODULE=/path/to/playwright/index.mjs FRONTEND_URL=http://127.0.0.1:5176 npm run test:home:browser
# REAL_BACKEND=1 for the read-only check against the running backend
```

## Travel tools dialog

The homepage transport panel opens one accessible dialog (`src/components/travel/TravelDialog.tsx`, native `<dialog>` with WAI-ARIA tabs) containing the existing first-party tools: **伦敦地铁** (`UndergroundCard`), **道路** (`RoadsCard`, with place search) and **铁路** (`RailCard`). The homepage itself makes no travel request; each tool's code and data load only when its tab is first shown, and closing the dialog unmounts the tools (aborting pending requests) and returns focus to the entry that opened it. Desktop width is 1040px; phones get a full-screen dialog.

**Freshness (product rules, not provider guarantees)** — `src/travel/freshness.ts`: Underground snapshots older than **10 minutes** and Roads snapshots older than **30 minutes** are stale. Missing, invalid or implausibly future timestamps count as stale. A stale tool hides every current-status claim (line statuses, disruptions, counts, "none nearby") and instead shows the source observation time with the operator's official page as fallback. The check is re-evaluated while the dialog is open. The backend currently has no scheduled acquisition, so today's stored snapshots are always shown as stale.

**Rail is released (2026-11-18).** Production builds include the Rail tool as a lazy chunk; it makes a request only when a visitor checks a station. Whether boards are served is the backend's decision (`RAIL_ACCESS_ENABLED`, per-viewer and per-instance limits): while Rail is off there, the tool says so with the National Rail link, and rate-limited checks ask the visitor to wait a minute. Building with `VITE_RAIL_TOOL=off` compiles the tool out and shows 暂未开放 instead. Both builds are verified by `tests/travel-production-isolation.browser.mjs`.

**Attribution** (shown with each tool's results):

- TfL: `Powered by TfL Open Data` — required by the TfL Transport Data Service licence (see the backend README review of 2026-10-03).
- National Highways: `Powered by National Highways’ Transport Data Feeds` — required by paragraph 20(a) of the National Highways Developer Portal licence (https://developer.data.nationalhighways.co.uk/terms, read 2026-11-10; "based on version 2.0 of the Open Government Licence with specific amendments for NH"). The licence text delimits the statement with a straight opening quote and a curly closing quote and contains a curly apostrophe after "Highways"; the statement is reproduced exactly between those delimiters. Paragraph 20(b) also requires following NH branding guidelines; no NH logo is used.
- Place search keeps the OS attribution returned by the backend; Rail keeps its existing National Rail, ODbL and station-data notices.

Tests (development server; `PLAYWRIGHT_MODULE` and `FRONTEND_URL` as above):

```sh
npm run test:travel:browser              # dialog a11y, focus, lazy loading, Rail unavailable, responsive
npm run test:travel-production:browser   # production builds: Rail lazy and on demand; VITE_RAIL_TOOL=off has no Rail code
npm run test:underground:browser         # REAL_BACKEND=1 checks the stored snapshot (stale → no claims)
npm run test:roads:browser
npm run test:browser                     # Bank Holidays (homepage summary)
npm run test:rail:browser
```

## Crawlable Guide pages (static prerendering)

The interactive app is unchanged. In addition, `npm run build:static` (local) builds the
app and then writes a static HTML page for every published Guide and topic hub
(health, money, family-visa, work-visa, settlement, renting) in each locale it
is published in, so search engines and readers without JavaScript get the full
article in the first response:

```
API_BASE=http://127.0.0.1:8188 npm run build:static   # needs the local backend
npx vite preview --host 127.0.0.1 --port 4173          # serves dist/<path>/index.html
```

- One content source: `scripts/prerender.mjs` reads the published Guide API and
  renders it with the app's own Markdown parser, title-reference and path
  helpers (`src/seo/staticPages.ts`). No article text is written by hand.
- Each page is the built `index.html` with the article inside `#root`; the app
  still loads and replaces it. Head tags (title, description, canonical,
  hreflang, x-default) match the backend sitemap, which lists Guides and hubs.
- Only published translations are prerendered (no Simplified Chinese fallback
  copies). zh-CN in-app paths (`/renting/…`) carry the `/zh-CN/…` canonical.
- Re-run the build after publishing; a plain `npm run build` produces the app
  without static pages and is for development only.
- **Release builds:** `PUBLIC_ORIGIN=https://lifeinuk.info npm run build:release`
  is the only deployable build. It requires a public https origin, prerenders
  with the same pipeline (`scripts/seo/`), writes `dist/seo-redirects.json`
  (zh-CN short URLs → 301 → `/zh-CN/…`), validates every page against the
  published inventory, its own sitemap included, and exits nonzero on any
  problem. Hosting requirements: `docs/seo-hosting.md`.
- `npm run test:seo:browser` checks every sitemap URL as raw HTML, the app
  taking over with JavaScript, and no-JS phone layouts (Urdu RTL).
