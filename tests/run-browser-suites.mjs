// Runs the browser suites (tests/*.browser.mjs) against a dev server, with their data needs explicit.
//
//   node tests/run-browser-suites.mjs smoke        # CI: synthetic API data only, no backend, no network
//   node tests/run-browser-suites.mjs synthetic    # every suite that brings its own API data
//   node tests/run-browser-suites.mjs published --readonly-proxy   # suites that need published Guides
//   node tests/run-browser-suites.mjs all --readonly-proxy
//   node tests/run-browser-suites.mjs uiux home    # named suites
//
// - Starts a Vite dev server on a free port unless FRONTEND_URL points at a running one.
// - "smoke" and "synthetic" suites answer every API call they need in the browser. Their dev server
//   proxies /api to a closed local port, so a suite that starts depending on a backend fails here
//   instead of silently reading whatever backend happens to be running.
// - "published" suites read real published Guides through the dev server's /api proxy (a local
//   backend, or `npm run dev:api-proxy`: read-only, cached and paced GETs to production). Their
//   data source is checked first; without one they fail at once with this explanation, instead of
//   timing out 30 s into a page wait. --readonly-proxy starts that proxy for the run (never in CI).
// - Other suites need their own servers or builds; they are listed and never run here.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

export const SUITES = {
  // Synthetic data, fast and stable: the CI smoke subset.
  smoke: ["accessibility", "uiux", "home", "guide-search", "site-header", "education", "household", "travel-guides", "guide-direction", "health", "money",
    "family-visa", "family-visa-navigator", "bank-holidays", "rail", "rail-visual"],
  // Synthetic data too, but long-running live-status UIs (timers, polling); run locally or on demand.
  syntheticSlow: ["underground", "roads"],
  // Real published Guides (and live travel data) through /api.
  published: ["renting", "settlement", "work-visa", "family-visit", "guide-references", "money-ni-number", "travel-page"],
  // Need a different server or build; see each file's header.
  special: {
    "family-visa-preview": "the draft preview dev server (npm run dev:family-visa-preview)",
    "family-visa-production-isolation": "a production build served by vite preview",
    "travel-production-isolation": "a production build served by vite preview",
    "seo-static": "a build:static site and a local backend (API_BASE)",
    "seo-api-failure": "a build:release dist/ (static host; its control reads the production API)",
  },
};

export function selectSuites(args) {
  const names = args.filter((arg) => !arg.startsWith("--"));
  const groups = { smoke: SUITES.smoke, synthetic: [...SUITES.smoke, ...SUITES.syntheticSlow], published: SUITES.published,
    all: [...SUITES.smoke, ...SUITES.syntheticSlow, ...SUITES.published] };
  const selected = [];
  for (const name of names.length ? names : ["smoke"]) {
    if (groups[name]) selected.push(...groups[name]);
    else if (SUITES.special[name]) throw new Error(`${name} needs ${SUITES.special[name]}; run it directly as its header describes`);
    else if ([...SUITES.smoke, ...SUITES.syntheticSlow, ...SUITES.published].includes(name)) selected.push(name);
    else throw new Error(`unknown suite or group: ${name}`);
  }
  return [...new Set(selected)];
}

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer().once("error", reject).listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

async function waitFor(url, timeoutMs, process) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (process && process.exitCode !== null) throw new Error(`${url}: the server exited (${process.exitCode})`);
    try { if ((await fetch(url)).status < 500) return; } catch { /* not up yet */ }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  throw new Error(`${url} did not start within ${timeoutMs / 1000} s`);
}

function start(command, args, env, label) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "";
  child.stdout.on("data", (chunk) => { log += chunk; });
  child.stderr.on("data", (chunk) => { log += chunk; });
  child.label = label;
  child.log = () => log;
  return child;
}

/** The published-data suites read /api/guides through the dev server; it must answer with Guides. */
export async function checkPublishedData(frontend) {
  let response;
  try { response = await fetch(`${frontend}/api/guides`); } catch (error) { return `the dev server at ${frontend} is unreachable (${error.message})`; }
  const body = await response.text();
  let list = null;
  try { list = JSON.parse(body); } catch { /* not JSON */ }
  if (response.status !== 200 || !Array.isArray(list) || list.length === 0)
    return `${frontend}/api/guides answered HTTP ${response.status}${Array.isArray(list) ? ` with ${list.length} Guides` : ""}, not a published Guide list`;
  return null;
}

async function main() {
  const args = process.argv.slice(2);
  const suites = selectSuites(args);
  const needsData = suites.some((suite) => SUITES.published.includes(suite));
  const children = [];
  const stop = () => { for (const child of children) child.kill("SIGTERM"); };
  process.on("SIGINT", () => { stop(); process.exit(130); });
  try {
    let apiTarget = `http://127.0.0.1:${await freePort()}`; // closed: synthetic suites must not need a backend
    if (needsData && args.includes("--readonly-proxy")) {
      const port = await freePort();
      children.push(start(process.execPath, ["scripts/dev/readonly-api-proxy.mjs", String(port)], {}, "read-only API proxy"));
      apiTarget = `http://127.0.0.1:${port}`;
    } else if (needsData) {
      apiTarget = process.env.BANK_HOLIDAYS_API_TARGET || "http://127.0.0.1:8080";
    }
    let frontend = process.env.FRONTEND_URL?.replace(/\/$/, "");
    if (!frontend) {
      const port = await freePort();
      const vite = start(process.execPath, [join(ROOT, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", String(port), "--strictPort"],
        { BANK_HOLIDAYS_API_TARGET: apiTarget }, "dev server");
      children.push(vite);
      frontend = `http://127.0.0.1:${port}`;
      await waitFor(frontend, 60_000, vite);
    }
    if (needsData) {
      const problem = await checkPublishedData(frontend);
      if (problem) throw new Error(`${problem}.\nThe published-data suites (${SUITES.published.join(", ")}) read real published Guides through /api: ` +
        "start a local backend or `npm run dev:api-proxy` (read-only, production), or pass --readonly-proxy.");
    }
    const shots = mkdtempSync(join(tmpdir(), "browser-suites-"));
    const env = { FRONTEND_URL: frontend, PLAYWRIGHT_MODULE: join(ROOT, "tests/support/playwright-channel.mjs"), SCREENSHOT_DIR: shots };
    console.log(`Browser suites against ${frontend} (${suites.length}): ${suites.join(", ")}`);
    const results = [];
    for (const suite of suites) {
      const began = Date.now();
      const child = start(process.execPath, [`tests/${suite}.browser.mjs`], env, suite);
      const timer = setTimeout(() => child.kill("SIGKILL"), 15 * 60_000);
      const code = await new Promise((resolve) => child.on("close", (status, signal) => resolve(signal ? 1 : status)));
      clearTimeout(timer);
      const output = child.log().trim().split("\n");
      const seconds = ((Date.now() - began) / 1000).toFixed(0);
      results.push({ suite, code });
      console.log(`${code === 0 ? "PASS" : "FAIL"} ${suite} (${seconds} s): ${output.at(-1)?.slice(0, 200) ?? ""}`);
      if (code !== 0) console.log(output.slice(-25).map((line) => `    ${line}`).join("\n"));
    }
    const failed = results.filter((row) => row.code !== 0);
    console.log(failed.length ? `${failed.length} of ${results.length} browser suites FAILED: ${failed.map((row) => row.suite).join(", ")}`
      : `All ${results.length} browser suites passed. Screenshots: ${shots}`);
    process.exitCode = failed.length ? 1 : 0;
  } catch (error) {
    console.error(`run-browser-suites: ${error.message}`);
    for (const child of children) if (child.exitCode !== null) console.error(`${child.label} log:\n${child.log().slice(-2000)}`);
    process.exitCode = 2;
  } finally {
    stop();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
