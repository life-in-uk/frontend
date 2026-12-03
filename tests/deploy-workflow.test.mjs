// The production deploy workflow's fail-fast safeguards, run as GitHub runs them
// (`bash -e`, the default shell of a `run:` step without `shell:`):
// - the sitemap tooling checkout is excluded from git status, so checkRelease
//   (deploy-site, preflight-site) accepts the release, also on a rollback;
// - the early release re-check fails the job, before any AWS access, when a
//   check fails (its output is piped to tail, so it needs pipefail).
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const workflow = readFileSync(new URL("../.github/workflows/deploy-production.yml", import.meta.url), "utf8");
const lines = workflow.split("\n");

/** The line index of a step, by its `- name:` or `- uses:` text. */
function stepIndex(match) {
  const index = lines.findIndex((line) => /^\s*- (name|uses): /.test(line) && line.includes(match));
  assert.ok(index >= 0, `the workflow has a step matching ${match}`);
  return index;
}

/** The script of a step's `run: |` block. */
function runScript(name) {
  const start = stepIndex(name);
  const run = lines.findIndex((line, index) => index > start && /^\s*run: \|\s*$/.test(line));
  assert.ok(run > start && !lines.slice(start + 1, run).some((line) => /^\s*- (name|uses): /.test(line)), `${name} has a run: | block`);
  const indent = lines[run].search(/\S/);
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && line.search(/\S/) <= indent) break;
    body.push(line);
  }
  const strip = Math.min(...body.filter((line) => line.trim()).map((line) => line.search(/\S/)));
  return body.map((line) => line.slice(strip)).join("\n");
}

function bash(script, { cwd, env = {} } = {}) {
  return spawnSync("bash", ["-e", "-c", script], { cwd, env: { ...process.env, ...env }, encoding: "utf8" });
}

function git(cwd, ...args) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
}

const EXCLUDE = "Keep the tooling checkout out of the release's git status";
const RECHECK = "Re-check the release before any AWS access";

test("step order: tooling checkout, its exclusion, the early re-check, then AWS access and every release check", () => {
  const tooling = lines.findIndex((line) => line.includes("path: tooling"));
  const exclude = stepIndex(EXCLUDE);
  const recheck = stepIndex(RECHECK);
  const firstAws = Math.min(stepIndex("OIDC claims"), stepIndex("aws-actions/configure-aws-credentials"));
  assert.ok(tooling > 0 && tooling < exclude, "the exclusion follows the tooling checkout");
  assert.ok(exclude < recheck && recheck < firstAws, "the early re-check runs before any AWS access");
  for (const command of ["node scripts/edge/preflight-site.mjs", "node scripts/edge/deploy-site.mjs", "node tooling/scripts/edge/publish-sitemap.mjs"]) {
    const use = lines.findIndex((line) => line.includes(command));
    assert.ok(use > exclude, `${command} runs after the exclusion`);
  }
});

test("the exclusion step cleans the tooling checkout (also on an older commit) and fails on any other change", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-tooling-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, "init", "-q");
  writeFileSync(join(dir, ".gitignore"), "dist\n"); // an older release: no tooling entry
  git(dir, "add", ".");
  git(dir, "-c", "user.name=t", "-c", "user.email=t@example.invalid", "commit", "-qm", "release");
  mkdirSync(join(dir, "tooling", "scripts"), { recursive: true });
  writeFileSync(join(dir, "tooling", "scripts", "x.mjs"), "");
  assert.match(git(dir, "status", "--porcelain"), /tooling/, "the tooling checkout makes the tree dirty");

  const script = runScript(EXCLUDE);
  const clean = bash(script, { cwd: dir });
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.equal(git(dir, "status", "--porcelain"), "", "the tree is clean for checkRelease");

  writeFileSync(join(dir, "stray.txt"), "");
  const dirty = bash(script, { cwd: dir });
  assert.notEqual(dirty.status, 0, "any other untracked change stops the job");
});

test("the early re-check fails the job when either release check fails, and passes when both do", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-recheck-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  // A stand-in `node`: each script exits with the status the test sets, printing a line like the real ones.
  writeFileSync(join(dir, "node"), '#!/usr/bin/env bash\ncase "$1" in\n  *check-release-output.mjs) echo "release output"; exit "${OUTPUT_STATUS:-0}" ;;\n  *deploy-site.mjs) echo "not a deployable release"; exit "${DEPLOY_STATUS:-0}" ;;\nesac\nexit 99\n');
  chmodSync(join(dir, "node"), 0o755);
  const script = runScript(RECHECK);
  const run = (env) => bash(script, { cwd: dir, env: { PATH: `${dir}:${process.env.PATH}`, API_BASE: "https://lifeinuk.info", SITE_BUCKET: "b", DISTRIBUTION: "d", FUNCTION: "f", ...env } });

  assert.equal(run({}).status, 0, "both checks pass");
  assert.notEqual(run({ DEPLOY_STATUS: "1" }).status, 0, "deploy-site's release check fails the step through the tail pipe");
  assert.notEqual(run({ OUTPUT_STATUS: "1" }).status, 0, "the release output check fails the step");
});

/** A step's `if:` condition (the line after its name), or "" when it has none. */
function stepCondition(name) {
  const start = stepIndex(name);
  const line = lines.slice(start + 1, start + 4).find((row) => /^\s*if: /.test(row));
  return line ? line.trim().slice(4) : "";
}

const FRESH_CHECK = "Published content check (the fresh build)";
const PRE_AWS_CHECK = "Published content re-check (before any AWS access)";
const LIVE_CHECK = "Published content on the live site";

test("published content is checked on the fresh build, again before AWS access, and on the live site after the full sitemap", () => {
  const build = stepIndex("Release build from the production Guide API");
  assert.ok(build < stepIndex(FRESH_CHECK) && stepIndex(FRESH_CHECK) < stepIndex("Keep the release for deployment"), "the fresh build is checked before it is kept");
  assert.ok(stepIndex(RECHECK) < stepIndex(PRE_AWS_CHECK), "after the release re-check");
  assert.ok(stepIndex(PRE_AWS_CHECK) < Math.min(stepIndex("OIDC claims"), stepIndex("aws-actions/configure-aws-credentials")), "before any AWS access");
  assert.ok(stepIndex("Sitemap phase 2") < stepIndex(LIVE_CHECK) && stepIndex(LIVE_CHECK) < stepIndex("Report"), "the live site after the full sitemap");
  for (const name of [FRESH_CHECK, PRE_AWS_CHECK]) {
    assert.equal(stepCondition(name), "inputs.rollback_run_id == ''", `${name}: never on a rollback (an older artifact is stale by design)`);
    const run = lines.slice(stepIndex(name) + 1, stepIndex(name) + 4).find((row) => /^\s*run: /.test(row)) ?? "";
    assert.match(run, /verify-published-content\.mjs --api "\$API_BASE" --dist dist$/, `${name} checks the built dist`);
  }
  assert.equal(stepCondition(LIVE_CHECK), "${{ !inputs.preflight && inputs.rollback_run_id == '' }}", "live check: real fresh deployments only");
  const live = runScript(LIVE_CHECK);
  assert.match(live, /--site "\$PUBLIC_ORIGIN"/);
  assert.doesNotMatch(live, /--slugs/, "the whole site: pages that link to a republished Guide by title change too");
});

test("the live content step retries for edge propagation and fails the job when pages stay stale", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deploy-content-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "node"), '#!/usr/bin/env bash\necho "run" >> runs.txt\nif [ "$(wc -l < runs.txt)" -ge "${PASS_ON:-99}" ]; then echo "Published content check passed: 405"; exit 0; fi\necho "FAIL /en/x"; echo "Published content check FAILED: 1 of 405"; exit 1\n');
  writeFileSync(join(dir, "sleep"), "#!/usr/bin/env bash\nexit 0\n");
  chmodSync(join(dir, "node"), 0o755); chmodSync(join(dir, "sleep"), 0o755);
  const run = (env) => { rmSync(join(dir, "runs.txt"), { force: true }); return bash(runScript(LIVE_CHECK), { cwd: dir, env: { PATH: `${dir}:${process.env.PATH}`, API_BASE: "https://lifeinuk.info", PUBLIC_ORIGIN: "https://lifeinuk.info", ...env } }); };
  assert.equal(run({ PASS_ON: "2" }).status, 0, "passes once the edge serves the new pages");
  const stale = run({});
  assert.notEqual(stale.status, 0, "stays stale: the job fails");
  assert.equal(readFileSync(join(dir, "runs.txt"), "utf8").trim().split("\n").length, 3, "three attempts");
  assert.match(stale.stdout, /FAIL \/en\/x/);
});

test("a rollback keeps every rollback safety control; only the published-content checks are skipped", () => {
  assert.equal(stepCondition("Check the rollback run"), "inputs.rollback_run_id != ''", "the rollback run is vetted (same workflow, main, unexpired artifact)");
  assert.equal(stepCondition("Fetch the rollback release"), "inputs.rollback_run_id != ''");
  for (const name of [RECHECK, "Deploy (upload, function test + publish, stale objects, invalidation)", "Verify the public site", "Sitemap phase 2"])
    assert.doesNotMatch(stepCondition(name), /rollback_run_id/, `${name} also runs for a rollback`);
  const skipped = lines.filter((line) => /^\s*if: .*inputs\.rollback_run_id == ''/.test(line)).length;
  const skippedSteps = [FRESH_CHECK, PRE_AWS_CHECK, LIVE_CHECK, "Select the release commit", "actions/setup-node", "Install, lint, test", "Release build from the production Guide API", "Keep the release for deployment"]
    .filter((name) => stepCondition(name).includes("rollback_run_id == ''"));
  assert.equal(skippedSteps.length, skipped, "only fresh-build steps and the published-content checks skip rollbacks");
  // Owner approval and manual dispatch are unchanged.
  assert.match(workflow, /^on:\n {2}workflow_dispatch:/m);
  assert.match(workflow, /environment:\n {6}name: production/);
});

test("CI's font install is bounded: per-command timeouts, retries and a step timeout", () => {
  const ci = readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8").split("\n");
  const start = ci.findIndex((line) => line.includes("- name: Fonts for the five locales"));
  assert.ok(start > 0);
  const step = ci.slice(start, ci.findIndex((line, index) => index > start && /^\s*- name: /.test(line)));
  assert.ok(step.some((line) => /timeout-minutes: \d+/.test(line)), "step timeout");
  assert.ok(step.filter((line) => /timeout \d+ sudo apt-get/.test(line)).length === 2, "each apt-get has a timeout");
  assert.ok(step.some((line) => /for attempt in 1 2 3/.test(line)), "retries");
});
