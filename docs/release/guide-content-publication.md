# Guide content publication: frontend release procedure

Every published Guide page is prerendered when the frontend is built: the HTML
that crawlers, link previews and visitors without JavaScript receive contains
the title, meta description, JSON-LD (`headline`, `dateModified`), the whole
article and the sitemap `<lastmod>` **as they were at build time**. JavaScript
can show updated content on an existing Guide URL as soon as the API serves
it. Newly published routes enter site navigation with the release page
inventory. The prerendered HTML changes when the frontend is rebuilt and
deployed.

So every editorial publication that changes a published Guide (new content,
title, summary or date) is followed by a frontend rebuild and deployment, with
**no code change**. A page that links to a republished Guide by its title is
refreshed by the same rebuild, which is why the checks cover every Guide page,
not only the republished ones.

## Consistency check

`scripts/seo/verify-published-content.mjs` rebuilds each published Guide page
with the prerender's own renderer from the Guide API and compares it with the
built or served HTML: `<title>`, meta description, canonical, hreflang,
JSON-LD, the whole `<article>` and the sitemap `<lastmod>`.

```sh
# A fresh build (after npm run build:release):
node scripts/seo/verify-published-content.mjs --api https://lifeinuk.info --dist dist
# The live site:
node scripts/seo/verify-published-content.mjs --api https://lifeinuk.info --site https://lifeinuk.info
# Scoped (diagnosis only; it cannot see pages that link to these Guides):
node scripts/seo/verify-published-content.mjs --api https://lifeinuk.info --site https://lifeinuk.info --slugs a,b
```

It fails closed. An unreachable API, a request with no answer within 60 s,
a malformed answer or a Guide that cannot be read is an error (exit 2). An
API that lists no Guides, or fewer or more Guides than the build or site
serves (its sitemap's Guide pages), is a failure (exit 1). A partial answer
can never pass by checking fewer pages. `--slugs` turns the completeness
comparison off, so a scoped run is for diagnosis only.

Run it **only against a build made after the publication**. Between the
publication and the frontend deployment the live site fails it by design;
that result confirms the rebuild is needed and is not a defect. A rollback
artifact is also older than the content on purpose, so the deploy workflow
skips the check for rollbacks.

The **Deploy production** workflow runs it on every fresh release: on the new
build, again before any AWS access (content published while the run waited for
approval fails the run; build again), and on the live site after the full
sitemap is published.

## Procedure

1. **Authorized backend editorial publication.** The owner authorizes the
   exact release; it runs through the backend's protected publishing workflow
   (backend `deploy/PUBLISHING.md`). Nothing in the frontend changes.
2. **Verify the API.** Every updated Guide variant returns the new content
   hash and the expected source revision
   (`GET /api/guides/{slug}/locales/{locale}`: `contentHash`,
   `sourceRevisionId`), the publication pointers match the release record,
   and Guides outside the release are unchanged. At this point the live
   prerendered pages are expected to be stale.
3. **Rebuild the frontend** from the accepted `main` commit: **Deploy
   production** with `ref` = that commit. The build reads the newly published
   content from the production API; its published-content check must pass.
   Confirm the run summary's page counts (no unexpected additions or
   withdrawals) before approving.
4. **Protected deployment.** The owner approves the `production` environment
   for that run separately. The pre-AWS re-check must pass.
5. **Verify the live site.** The workflow's `verify:site` and live
   published-content checks must pass. Then confirm, for the updated Guides:
   rendered content in a browser (five locales, phone width, Urdu RTL), static
   HTML without JavaScript, `<title>` and meta description, JSON-LD
   `dateModified`, canonical and hreflang, and sitemap `<lastmod>`. Record the
   deploy run ID as the new rollback reference.

### If a check fails

| Where | State of production | What to do |
|---|---|---|
| Fresh-build check (build job) | unchanged | Nothing was uploaded. Content changed while building, or the API answered incompletely: run the workflow again. A repeated failure is a defect: investigate before releasing. |
| Pre-AWS re-check (deploy job) | unchanged | Content was published after the build (the run waited for approval): start a new run on the same commit and approve that one. |
| Live check (after the sitemap) | the new release is live | First look at the listed pages. Only pages published after the pre-AWS check: run a new release. A few pages still old after the retries (edge caching): re-run `--site` after some minutes; if they persist, a new release (its invalidation) fixes them. Wrong or broken pages: roll back (below) and fix forward. The failed run's summary keeps its artifact run ID. |

### After a rollback

A rollback redeploys an older artifact exactly, so its prerendered Guide pages
show the content of that build. If Guides were published since, those pages,
their metadata, JSON-LD and sitemap dates are stale again: the API and the
prerendered HTML disagree until the next fresh release. The deploy workflow
skips the published-content checks for a rollback on purpose. It still applies
the rollback's own safety checks unchanged: the run must be a successful
**Deploy production** run on `main`, its artifact is re-checked
(`check-release-output`, `deploy-site`), and `verify:site` runs after the
deploy. After a rollback:

1. Record the stale pages: `verify-published-content.mjs --site` lists every
   page that no longer matches the API (expected failures, not a new defect).
2. Fix the defect that caused the rollback on `main`.
3. Run a fresh release as soon as possible (steps 3–5 above). Its checks must
   pass.

A rollback is for frontend defects. It does not undo an editorial
publication: content is withdrawn or corrected through the backend workflow,
followed by a fresh frontend release.

### Timing

If step 3 or 4 cannot follow soon after step 1, the API and the prerendered
pages disagree for that time (crawlers keep the old text). Schedule the
publication so the frontend release follows directly.

## F5 corrected replacements

Scope: nine Guides × five locales = 45 replacements (backend
`docs/editorial/releases/f5-corrected-replacements.json`, manifest SHA-256
`253e816e…`). Publication is **not authorized** yet; this is the order to
follow once it is.

1. Owner-authorized publication of the F5 release through the protected
   backend workflow.
2. Verify all 45 API variants (content hashes from the release specification)
   and the nine publication pointers; Guides outside F5, including urgent
   dental, unchanged.
3. Rebuild from the accepted frontend `main` commit (Deploy production,
   `ref` = that commit). The fresh-build content check covers all 405 Guide
   pages.
4. Separate owner approval of the `production` environment for that run.
5. Live verification: the workflow checks plus the 45 F5 pages in a browser
   (rendered and without JavaScript), titles, metadata, JSON-LD
   `dateModified`, canonical, hreflang and sitemap `<lastmod>`. The new deploy
   run ID becomes the rollback reference; the previous one stays available
   for 90 days.

A rehearsal of steps 3 and 5 against a simulated post-publication API (the
45 candidate files from PR #101, everything else from production) built 465
pages with no additions or withdrawals and passed the check for all 405 Guide
pages; the current production build failed it for all 45 F5 pages, as
expected.

## Travel Guides

Plan one frontend deployment for launch, in the same release window as the
approved first Guide.

1. **Deploy backend support.** Use a successful main CI image that includes
   [backend PR #109](https://github.com/life-in-uk/backend/pull/109). Approve
   the protected backend deployment separately. Before editorial publication,
   verify that the installed protected publisher has the reviewed
   `travel-guides` allowlist entry in `/opt/lifeinuk/editorial-ci/manifest.py`.
   Its host copy is managed separately from the image. Any required host
   update uses the existing authorized publisher installation procedure.
2. **Wait for editorial readiness.** Claude owns QR-009. Schedule the release
   when its exact five-locale candidate, per-Guide manifest and release
   specification are reviewed, and the owner can approve both publication
   and the subsequent frontend deploy. Use the existing protected
   [Guide publisher](https://github.com/life-in-uk/backend/blob/main/deploy/PUBLISHING.md).
3. **Publish, verify, then build.** After owner-authorized backend publication,
   verify the receipt, all five API variants and the backend loopback sitemap.
   Build once from a CI-green frontend main commit containing
   [frontend PR #73](https://github.com/life-in-uk/frontend/pull/73), using the
   post-publication API. The build includes one hub and one Guide per published
   locale. Get separate approval for that deployment. Verify navigation,
   locale switching, public routes, reciprocal hreflang, sitemap and links
   back to the existing tools. An earlier empty-section frontend deployment
   is redundant for this feature. If an unrelated approved frontend release
   happens first, QR-009 still needs a fresh build after publication.
4. **Withdraw or expire, then rebuild.** After an authorized backend withdrawal
   or scheduled locale expiry, verify the affected API variants and backend
   sitemap first. Rebuild and deploy through the existing frontend approval
   gate in the same release window. Confirm that withdrawn routes return 404,
   removed locales are absent from the remaining hub and article alternates,
   and `x-default` is omitted when zh-CN is absent. Keep the hub and links for
   each locale with another published Travel Guide. A frontend artifact
   rollback can restore old HTML and is separate from editorial withdrawal.

### Existing limitations

The public frontend serves build-time HTML and a release sitemap. A backend
publication, withdrawal or locale expiry does not update those files. Until a
fresh frontend deployment removes or replaces them, the public edge can still
serve old article HTML, navigation, hreflang and sitemap entries. The app
also gates newly published links against the deployed release page inventory.

A successful but empty zh-CN Guide list is distinct from a source-list
outage. Other published locales still have their own hubs and articles. If
`GET /api/guides` fails, the hydrated homepage's Featured and More Guides
sections depend on that source list and cannot render their combined cards,
even where a locale's own list succeeds. The translated home search and
section links use that locale's list independently. The release build fails
closed if a required locale API request fails.

### Engineering review observation

Both Travel Guides PRs merged on 9 December 2026 before the independent
engineering review was complete. The owner later accepted the review with
no deployment blockers. Complete and record future independent engineering
reviews before merging.
