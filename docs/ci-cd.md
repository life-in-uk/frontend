# CI/CD (frontend)

Two workflows, both built on the existing release tooling (`build:release`,
`deploy:site`, `verify:site`; see `docs/deploy-cloudfront.md`). The backend has
its own pipeline (backend repository, `docs/ci-cd.md`).

| Workflow | When | AWS access |
|---|---|---|
| `.github/workflows/ci.yml` | every pull request and push to `main` | none |
| `.github/workflows/deploy-production.yml` | manual, then owner approval | OIDC role, deploy job only |

## CI

Lint, unit tests, `build:release` against the **public production Guide API**
(read-only; page counts come from the published inventory, never hardcoded),
`scripts/ci/check-release-output.mjs` (no local/private URLs in any uploaded
file, no `noindex` except `404.html`, the build used the production origin and
API, robots.txt allows crawling and names the sitemap), the generated
CloudFront function, and `verify:site` against the local edge emulator
(canonicals, hreflang pages, redirects with query strings, real 404s, owner
paths blocked, caching headers, sitemap, robots). `actionlint` checks the
workflow files. `scripts/seo/verify-published-content.mjs` checks every
Guide page of the build against the API it was built from (title, metadata,
JSON-LD, article, sitemap lastmod). The release build is uploaded as an
artifact for 14 days.

A second job, **Browser smoke**, runs the synthetic-data browser suites in
Chrome with Noto fonts for all five scripts (`npm run test:browser:smoke`; see
[Browser suites](#browser-suites)). It needs no backend and sends no
production requests.

**What reads production data.** Nothing in CI or the deploy workflow writes
to production except the deploy job after owner approval.

| Check | Data | Where |
|---|---|---|
| Lint, unit tests, browser smoke | fixtures and synthetic API answers; no network | CI |
| `build:release`, published-content check of the build | public production Guide API (GETs) | CI, Deploy production build job |
| Published-content re-check, `verify:site`, live content check | public production API and site (GETs) | Deploy production deploy job (fresh releases; `verify:site` also for rollbacks) |
| `published` browser suites | read-only proxy to the production API, or a local backend | local only, never CI |

A pull request that needs backend changes not yet in production fails the
release build until the backend is deployed: deploy the backend first.
The build retries HTTP 429 (production nginx allows 10 API requests/s per IP).

## Release

1. Merge to `main` with CI green.
2. Actions → **Deploy production** → Run workflow (branch `main`); `ref` blank
   for current `main`, or a full commit SHA on `main`.
3. The build job repeats lint/tests, builds from `https://lifeinuk.info/api`,
   checks every Guide page of the fresh build against that API
   (`verify-published-content.mjs --dist dist`) and keeps the release as
   artifact `production-site` (90 days).
4. Approve the **production** environment when asked. The deploy job re-checks
   the release, checks its Guide pages against the API again (content
   published while the run waited for approval fails the run before any AWS
   access: build again), assumes the deploy role, runs `deploy:site --execute`
   (assets → files → HTML, CloudFront `test-function` gate, publish, delete
   objects not in the release, invalidate `/*`) and then
   `verify:site --base https://lifeinuk.info --production` (retried for up to
   3 minutes while the edge updates).
5. After the full sitemap is published, the deploy job checks the live Guide
   pages against the API (`--site https://lifeinuk.info`, retried while the
   edge updates).
6. The run summary shows the commit and the run ID to use for a rollback.

**After a content release** (backend `deploy/PUBLISHING.md`), run the same
workflow on the current `main`: the build picks up the new Guides from
production. Withdrawn pages disappear because the deploy removes objects
that are not in the release. Until then the prerendered pages (what crawlers
and visitors without JavaScript see: title, description, JSON-LD, article,
sitemap lastmod) still show the previous content. The full procedure is
[`docs/release/guide-content-publication.md`](release/guide-content-publication.md).

## Rollback

Actions → **Deploy production** → `rollback_run_id` = the run ID of the last
good deploy (from its summary, or
`gh run list --workflow deploy-production.yml --status success`). The exact
artifact of that run is redeployed and verified; nothing is rebuilt. The run
must be a successful **Deploy production** run on `main` of this repository;
any other run ID (CI, pull requests, other branches) is refused, because those
could carry an artifact of the same name built from unreviewed code.

A rollback skips the published-content checks: its artifact is older than the
published content on purpose. A rollback restores the pages of that moment: Guides published later are
missing until the next normal release. Artifacts are kept 90 days; for an
older commit run a normal release with `ref` = that commit (rebuilt from
current content).

## Browser suites

`tests/run-browser-suites.mjs` starts a dev server and runs `tests/*.browser.mjs`
by data source. Every suite file must be listed in it (a unit test checks).

| Group | Data | Command |
|---|---|---|
| `smoke` (CI) | synthetic: each suite answers its API calls in the browser; `/api` is proxied to a closed port | `npm run test:browser:smoke` |
| `synthetic` | `smoke` plus the slower Underground and Roads suites | `node tests/run-browser-suites.mjs synthetic` |
| `published` | real published Guides and live travel data through `/api` | `npm run test:browser:published` |

The `published` suites need a local backend or the read-only production proxy
(`npm run dev:api-proxy`; `--readonly-proxy` starts it for the run). Without
one the runner stops at once and says so. The proxy sends cached, paced GETs
only; never run it in CI. The first run over a slow connection can hit a
suite's 30 s page wait while the proxy cache is cold: run it again.
The preview, production-isolation, `seo-static` and `seo-api-failure` suites
need their own servers or builds (see each file's header).

## Preflight (read-only)

Actions → **Deploy production** with `preflight` ticked (optionally with
`rollback_run_id`, to preview a rollback). The build job runs as usual (its
artifact is kept 7 days as `preflight-site`, so it can never be redeployed as
a rollback). After approval, the deploy job prints its OIDC claims (`sub`,
`ref`, `environment`, …; never the token), assumes the role and runs
`scripts/edge/preflight-site.mjs`: the role ARN, the LIVE function compared
with this release's, the bucket compared with the release (identical,
changed, new, would delete, and whether the deletion guard would stop the
deploy), and three probes the role must be **denied** (distribution config,
IAM, listing all buckets). It makes no upload, deletion, function update,
publish or invalidation, and fails on any problem.

Run it before the first real deploy, and whenever the role or the setup changes.

## One-time setup (owner approval required; nothing here has been applied)

**Order matters.** Configure the GitHub `production` environment (below)
*before* creating the IAM role. A job that names an environment makes GitHub
create it automatically **without protection rules**, and the role's trust
policy only checks the environment name, so the reviewer rule and the
`main`-only branch rule are what make approval mandatory. In the environment,
also untick "Allow administrators to bypass configured protection rules".
That setting exists only in the web UI (Settings → Environments →
production); the REST API can neither set nor read it.

**AWS** (account 919693204623; the GitHub OIDC provider already exists):

```bash
aws iam create-role --role-name LifeInUK-GitHub-FrontendDeploy --max-session-duration 3600 \
  --description "GitHub Actions: life-in-uk/frontend production deploys" \
  --assume-role-policy-document file://infra/aws/frontend-deploy-trust.json
aws iam put-role-policy --role-name LifeInUK-GitHub-FrontendDeploy --policy-name deploy-site \
  --policy-document file://infra/aws/frontend-deploy-policy.json
```

The trust policy accepts only jobs of this repository that run in the
`production` environment (immutable OIDC subject with the organization and
repository IDs) for a run on `refs/heads/main` (`token.actions.githubusercontent.com:ref`,
a GitHub condition key IAM supports), with audience `sts.amazonaws.com`. A
workflow run from any other branch is refused by AWS even if GitHub's
environment branch rule were missing. The
permissions are limited to: list/put/delete objects in the site bucket,
describe/get/update/test/publish the `lifeinuk-viewer-request` function, and
create/get invalidations of distribution `E2VQEY0DI83CFH`. It cannot change
the distribution, DNS, certificates, other buckets or other projects.

**GitHub** (repository settings):

- Environment `production`: required reviewer = owner; administrators may not bypass; deployment branches =
  `main` only; prevent self-review off (single owner).
- Variables (repository or environment): `AWS_FRONTEND_DEPLOY_ROLE_ARN`
  = `arn:aws:iam::919693204623:role/LifeInUK-GitHub-FrontendDeploy`,
  `SITE_BUCKET` = `lifeinuk-site-919693204623-eu-west-2`,
  `CLOUDFRONT_DISTRIBUTION_ID` = `E2VQEY0DI83CFH`,
  `CLOUDFRONT_FUNCTION_NAME` = `lifeinuk-viewer-request`. None of these are secrets.
- Branch protection on `main`: require the `CI` check.
- No AWS keys or other secrets are stored in GitHub.
