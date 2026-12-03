// The browser-suite runner's classification and its published-data preflight (no browser).
import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { checkPublishedData, selectSuites, SUITES } from "./run-browser-suites.mjs";

const files = readdirSync(new URL(".", import.meta.url)).filter((name) => name.endsWith(".browser.mjs")).map((name) => name.replace(/\.browser\.mjs$/, ""));
const classified = [...SUITES.smoke, ...SUITES.syntheticSlow, ...SUITES.published, ...Object.keys(SUITES.special)];

test("every browser suite is classified exactly once, so none is silently left out", () => {
  assert.deepEqual([...classified].sort(), [...files].sort());
  assert.equal(new Set(classified).size, classified.length);
});

test("smoke suites bring their own API data; published suites say they need a backend", () => {
  for (const suite of [...SUITES.smoke, ...SUITES.syntheticSlow]) {
    const source = readFileSync(new URL(`./${suite}.browser.mjs`, import.meta.url), "utf8");
    assert.match(source, /\.route\(/, `${suite} answers API calls in the browser`);
  }
  for (const suite of SUITES.published) {
    const source = readFileSync(new URL(`./${suite}.browser.mjs`, import.meta.url), "utf8");
    assert.match(source.slice(0, 1500), /backend/i, `${suite}'s header documents its backend dependency`);
  }
});

test("suite selection: groups, names, default and refusals", () => {
  assert.deepEqual(selectSuites([]), SUITES.smoke);
  assert.deepEqual(selectSuites(["smoke", "--readonly-proxy"]), SUITES.smoke);
  assert.deepEqual(selectSuites(["all"]), [...SUITES.smoke, ...SUITES.syntheticSlow, ...SUITES.published]);
  assert.deepEqual(selectSuites(["home", "renting", "home"]), ["home", "renting"]);
  assert.throws(() => selectSuites(["seo-static"]), /needs a build:static site/);
  assert.throws(() => selectSuites(["nope"]), /unknown suite/);
});

test("the published-data preflight accepts a Guide list and explains anything else", async (t) => {
  let answer = { status: 200, body: JSON.stringify([{ slug: "a" }]) };
  const server = createServer((req, res) => { res.writeHead(answer.status, { "content-type": "application/json" }); res.end(answer.body); });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  assert.equal(await checkPublishedData(base), null);
  answer = { status: 502, body: "" };
  assert.match(await checkPublishedData(base), /HTTP 502, not a published Guide list/);
  answer = { status: 200, body: "[]" };
  assert.match(await checkPublishedData(base), /with 0 Guides/);
  assert.match(await checkPublishedData("http://127.0.0.1:9"), /unreachable/);
});
