// Markdown tables: parsing, accessible markup, and the same table HTML from the app
// (GuideMarkdown.tsx) and the prerendered page (staticPages.ts) in every language.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { evidenceKeys, guideSections, inlineText, parseMarkdown } from "../src/guides/markdown.ts";
import { GUIDE_DOMAINS } from "../src/guides/domains.ts";
import { NO_REFERENCES } from "../src/guides/titleReferences.ts";
import { renderBlocks } from "../src/seo/staticPages.ts";

const text = (cells) => cells.map(inlineText);
const only = (source) => {
  const blocks = parseMarkdown(source);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, "table");
  return blocks[0];
};
const toStatic = (source, locale = "en") =>
  renderBlocks(parseMarkdown(source), { locale, domain: GUIDE_DOMAINS.settlement, references: NO_REFERENCES });

test("a table: header, rows, inline content and escaped pipes", () => {
  const table = only("| Item | Fee |\n|---|---|\n| **ILR** `x` | £3,226 |\n| a \\| b | [GOV.UK](https://www.gov.uk/) |");
  assert.deepEqual(text(table.header), ["Item", "Fee"]);
  assert.deepEqual(table.rows.map(text), [["ILR x", "£3,226"], ["a | b", "GOV.UK"]]);
  assert.equal(table.rows[0][0][0].type, "strong");
  assert.equal(table.rows[1][1][0].type, "link");
});

test("outer pipes are optional, empty cells stay, short rows are padded and extra cells dropped", () => {
  assert.deepEqual(only("a | b\n--|--\n1 | 2").rows.map(text), [["1", "2"]]);
  assert.deepEqual(text(only("| | ILR | |\n|---|---|---|").header), ["", "ILR", ""]);
  assert.deepEqual(only("| a | b |\n|---|---|\n| 1 |\n| 1 | 2 | 3 |\n| | |").rows.map(text), [["1", ""], ["1", "2"], ["", ""]]);
});

test("alignment follows the reading direction", () => {
  assert.deepEqual(only("|a|b|c|d|\n|:--|:-:|--:|---|").align, ["start", "center", "end", undefined]);
});

test("a table ends at a blank line or another block, and starts right after a paragraph", () => {
  const types = (source) => parseMarkdown(source).map((block) => block.type);
  assert.deepEqual(types("intro\n| a |\n|---|\n| 1 |\n- item"), ["paragraph", "table", "list"]);
  assert.deepEqual(types("| a |\n|---|\n| 1 |\n\nafter"), ["table", "paragraph"]);
  assert.deepEqual(types("| a |\n|---|\n## Next"), ["table", "heading"]);
  assert.equal(parseMarkdown("> | a |\n> |---|")[0].children[0].type, "table");
});

test("pipes that are not a table stay text", () => {
  for (const source of ["a | b\nc", "| a | b |\n|---|\n| 1 |", "| a |\n| b |", "a\n---|---", "|---|", "a | b"])
    assert.deepEqual(parseMarkdown(source).map((block) => block.type), ["paragraph"], source);
  assert.deepEqual(parseMarkdown("text\n\n---\n").map((block) => block.type), ["paragraph", "rule"]);
});

test("accessible markup: column headers, row headers only in comparison tables, a named scroll area", () => {
  const html = toStatic("| | ILR | Citizen |\n|---|---|---|\n| Nature | Status | Nationality |");
  assert.equal(html, '<div class="guide-table" role="region" aria-label="ILR · Citizen" tabindex="0"><table><thead><tr><td></td><th scope="col">ILR</th><th scope="col">Citizen</th></tr></thead><tbody><tr><th scope="row">Nature</th><td>Status</td><td>Nationality</td></tr></tbody></table></div>');
  assert.doesNotMatch(toStatic("| Item | Fee |\n|---|---|\n| ILR | £1 |"), /scope="row"/);
});

test("content is escaped, unsafe links are not links, and the label cannot break out", () => {
  const html = toStatic('| "><b>x | <img src=x> |\n|---|---|\n| [y](javascript:alert) | <script> |');
  assert.doesNotMatch(html, /<b>|<img|<script|javascript:/);
});

test("sections and headings around a table are unchanged", () => {
  assert.deepEqual(guideSections(parseMarkdown("## A\n\n| x |\n|---|\n| 1 |\n\n## B")).map((s) => s.text), ["A", "B"]);
});

test("the app and the prerendered page produce the same table in every language, and evidence opens below it", async (t) => {
  const vite = await createServer({ configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
  t.after(() => vite.close());
  const { GuideMarkdown } = await vite.ssrLoadModule("/src/components/guides/GuideMarkdown.tsx");
  const app = (source, locale, open = new Set()) => renderToStaticMarkup(createElement(GuideMarkdown, {
    domain: GUIDE_DOMAINS.settlement, locale, blocks: parseMarkdown(source), evidence: new Map(), sources: new Map(), open, onToggle() {},
  }));
  const attributes = (html) => html.replaceAll('tabindex', "tabIndex").replace(/<(\w+)([^>]*)>/g, (_, tag, rest) => `<${tag} ${rest.match(/[\w-]+="[^"]*"/g)?.sort().join(" ") ?? ""}>`);
  const samples = {
    en: "| | ILR | British citizen |\n|---|:-:|--:|\n| Fee | **£3,226** | a \\| b |\n| Short |",
    "zh-CN": "| 项目 | 费用 |\n|---|---|\n| 永居 | £3,226 |",
    "zh-TW": "| 項目 | 費用 |\n|---|---|\n| 永居 | £3,226 |",
    ur: "| | ILR | برطانوی شہری |\n|---|---|---|\n| فیس | £3,226 | £1,709 |",
    hi: "| मद | शुल्क |\n|---|---|\n| ILR | £3,226 |",
  };
  for (const [locale, source] of Object.entries(samples))
    assert.equal(attributes(app(source, locale)), attributes(toStatic(source, locale)), locale);

  const cited = "| Item | Basis |\n|---|---|\n| ILR | [See](#guide-evidence-fees) |\n\nAfter [again](#guide-evidence-fees)";
  assert.deepEqual(evidenceKeys(parseMarkdown(cited)[0].rows[0][1]), ["fees"]);
  const closed = app(cited, "en");
  assert.equal((closed.match(/class="evidence-toggle"/g) ?? []).length, 2);
  const opened = app(cited, "en", new Set(["evidence-fees-0"]));
  assert.match(opened, /<\/table><\/div><[^>]*id="evidence-fees-0"/);
});
