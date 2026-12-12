// Source review for Travel Guides: the QR-009 flight Guide's authoritative sources are
// actually monitored (allowlisted, selected by a default run, at high priority), and its
// legislative change dates are raised by the existing review queue. Offline.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderQueue, reviewQueue } from "../scripts/sources/check.mjs";
import { buildSourceInventory, inventorySummary, LOCALES } from "../scripts/sources/inventory.mjs";
import { riskFor } from "../scripts/sources/risk.mjs";
import { ALLOWLIST, parseArgs, selectSources } from "../scripts/sources/run.mjs";
import { MAINTENANCE_TRIGGERS, openTriggers, renderTriggers, triggerStatus } from "../scripts/sources/triggers.mjs";

const QR009 = JSON.parse(readFileSync(new URL("./fixtures/qr009-sources.json", import.meta.url), "utf8"));
const at = (day) => new Date(`${day}T12:00:00Z`);

function details() {
  const sources = QR009.sources.map((s) => ({ ...s, accessedAt: "2026-12-09T12:00:00Z" }));
  const guide = { slug: QR009.slug, category: QR009.category, title: "t", summary: "s", content: "c", publishedAt: "2026-12-11T00:00:00Z", updatedAt: "2026-12-11T00:00:00Z",
    sources, evidence: [{ key: "k", statement: "s", supports: sources.map((s) => ({ sourceKey: s.key, locator: "l", excerpt: null })) }] };
  return Object.fromEntries(LOCALES.map((locale) => [locale, [{ locale, sourceRevisionId: "rev", contentHash: `h-${locale}`, guide }]]));
}

test("every QR-009 source is on the official allowlist and checked by a default run, at high priority", () => {
  assert.equal(QR009.sources.length, 34);
  const inventory = buildSourceInventory(details());
  const { chosen, skipped } = selectSources(inventory, parseArgs(["check"]));
  assert.deepEqual(skipped, [], "no QR-009 source is skipped");
  assert.equal(chosen.length, new Set(QR009.sources.map((s) => s.url)).size);
  for (const source of chosen) assert.equal(source.risk, "high", source.url);
  for (const host of ["www.caa.co.uk", "www.atol.org", "www.financial-ombudsman.org.uk", "europa.eu", "eur-lex.europa.eu"]) assert.ok(ALLOWLIST.includes(host), host);
  assert.deepEqual(inventorySummary(inventory).guidesByRisk, { high: 1, medium: 0, lower: 0 });
});

test("risk: travel-guides defaults to medium; the flight Guide is high, with its reason", () => {
  assert.equal(riskFor("some-travel-guide", "travel-guides").risk, "medium");
  const qr009 = riskFor(QR009.slug, "travel-guides");
  assert.equal(qr009.risk, "high");
  assert.match(qr009.reason, /23 Oct 2027/);
  assert.match(qr009.reason, /6 Apr 2027/);
});

test("dated triggers: well-formed, on monitored official sources, for 6 April 2027 and 23 October 2027", () => {
  assert.deepEqual(MAINTENANCE_TRIGGERS.map((t) => t.due), ["2027-04-06", "2027-10-23"]);
  for (const trigger of MAINTENANCE_TRIGGERS) {
    assert.match(trigger.due, /^\d{4}-\d{2}-\d{2}$/);
    assert.equal(trigger.slug, QR009.slug);
    assert.equal(trigger.reviewed, null);
    for (const url of trigger.sources) assert.ok(ALLOWLIST.includes(new URL(url).hostname), url);
  }
  assert.equal(new Set(MAINTENANCE_TRIGGERS.map((t) => t.id)).size, MAINTENANCE_TRIGGERS.length);
});

test("dated triggers open 60 days ahead, stay open past the date, and close only when reviewed", () => {
  const [ptr] = MAINTENANCE_TRIGGERS;
  assert.equal(triggerStatus(ptr, at("2027-02-04")), "scheduled");
  assert.equal(triggerStatus(ptr, at("2027-02-05")), "due-soon");
  assert.equal(triggerStatus(ptr, at("2027-04-06")), "due");
  assert.equal(triggerStatus(ptr, at("2027-09-01")), "due", "an unreviewed trigger never expires");
  assert.deepEqual(openTriggers(at("2026-12-11")), []);
  assert.deepEqual(openTriggers(at("2027-03-01")).map((t) => [t.id, t.status]), [["package-travel-amendment-2027", "due-soon"]]);
  assert.deepEqual(openTriggers(at("2027-10-01")).map((t) => [t.id, t.status]), [["package-travel-amendment-2027", "due"], ["eu-2026-2202-applies", "due-soon"]]);
  const reviewed = MAINTENANCE_TRIGGERS.map((t, i) => (i === 0 ? { ...t, reviewed: "2027-04-10" } : t));
  assert.deepEqual(openTriggers(at("2027-10-01"), { triggers: reviewed }).map((t) => t.id), ["eu-2026-2202-applies"]);
  assert.equal(openTriggers(at("2027-03-01"), { publishedSlugs: new Set() })[0].published, false);
});

test("the existing review queue carries open triggers; with none open it is unchanged", () => {
  const inventory = buildSourceInventory(details());
  const base = { checkedAt: "2027-03-01T00:00:00Z", summary: inventorySummary(inventory), checked: 0, skipped: [] };
  const plain = renderQueue(reviewQueue(inventory, new Map()), base);
  assert.equal(renderQueue(reviewQueue(inventory, new Map()), { ...base, triggers: renderTriggers([]) }), plain);
  const md = renderQueue(reviewQueue(inventory, new Map()), { ...base, triggers: renderTriggers(openTriggers(at("2027-03-01"), { publishedSlugs: new Set([QR009.slug]) })) });
  assert.match(md, /## Dated maintenance triggers/);
  assert.match(md, /\*\*DUE SOON 2027-04-06\*\* · `flight-delays-cancellations-compensation` · The Package Travel/);
  assert.match(md, /A known change date, not a detected change/);
});
