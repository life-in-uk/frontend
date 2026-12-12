// A small, safe Markdown parser for published Guide content.
// It produces a plain AST; the renderer turns it into React elements, so no
// HTML from content is ever injected into the page.

export type Inline =
  | { type: "text"; value: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; value: string }
  | { type: "link"; href: string; children: Inline[] };

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | ListBlock
  | { type: "blockquote"; children: Block[] }
  | TableBlock
  | { type: "rule" };

/** A GFM table. Every row has as many cells as the header. */
export type TableBlock = {
  type: "table";
  header: Inline[][];
  align: TableAlign[];
  rows: Inline[][][];
};

/** "left" and "right" in the delimiter row mean the start and end of the line, so they follow RTL. */
export type TableAlign = "start" | "center" | "end" | undefined;

export type ListBlock = {
  type: "list";
  ordered: boolean;
  start: number;
  items: ListItem[];
};

export type ListItem = {
  children: Inline[];
  /** A Markdown task item ("[ ]" / "[x]"); presented read-only. */
  task?: "open" | "done";
  /** One level of nested unordered items. */
  sublist?: ListBlock;
};

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const UNORDERED = /^\s{0,3}[-*+]\s+(.*)$/;
const ORDERED = /^\s{0,3}(\d{1,9})[.)]\s+(.*)$/;
const QUOTE = /^\s{0,3}>\s?(.*)$/;
const RULE = /^\s{0,3}(?:-\s*){3,}$|^\s{0,3}(?:\*\s*){3,}$/;
// Any list marker at any indent: indent, marker, spacing, text.
const MARKER = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/;
const TASK = /^\[([ xX])\]\s+(.*)$/;

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  return parseBlocks(lines);
}

function parseBlocks(lines: string[]): Block[] {
  const blocks: Block[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.trim() === "") {
      index++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push({
        type: "heading",
        level: heading[1].length,
        children: parseInline(heading[2]),
      });
      index++;
      continue;
    }
    if (RULE.test(line)) {
      blocks.push({ type: "rule" });
      index++;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (index < lines.length && QUOTE.test(lines[index])) {
        quoted.push(QUOTE.exec(lines[index])![1]);
        index++;
      }
      blocks.push({ type: "blockquote", children: parseBlocks(quoted) });
      continue;
    }
    if (UNORDERED.test(line) || ORDERED.test(line)) {
      const parsed = parseList(lines, index);
      blocks.push(parsed.list);
      index = parsed.next;
      continue;
    }
    const table = parseTable(lines, index);
    if (table) {
      blocks.push(table.table);
      index = table.next;
      continue;
    }
    const paragraph: string[] = [];
    while (
      index < lines.length &&
      !startsOtherBlock(lines[index]) &&
      !tableAlign(lines, index)
    ) {
      paragraph.push(lines[index].trim());
      index++;
    }
    blocks.push({
      type: "paragraph",
      children: parseInline(paragraph.join(" ")),
    });
  }
  return blocks;
}

/** A blank line or the start of a block that ends a paragraph or a table. */
function startsOtherBlock(line: string): boolean {
  return (
    line.trim() === "" ||
    HEADING.test(line) ||
    QUOTE.test(line) ||
    UNORDERED.test(line) ||
    ORDERED.test(line) ||
    RULE.test(line)
  );
}

/** A table row's cells: outer pipes are optional, and `\\|` is a literal pipe. */
function tableCells(line: string): string[] {
  const cells = [""];
  const text = line.trim().replace(/^\|/, "");
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "\\" && i + 1 < text.length) {
      cells[cells.length - 1] += text[i + 1] === "|" ? "|" : text.slice(i, i + 2);
      i++;
    } else if (text[i] === "|") {
      if (i < text.length - 1) cells.push(""); // the last pipe only closes the row
    } else cells[cells.length - 1] += text[i];
  }
  return cells.map((cell) => cell.trim());
}

/**
 * The column alignments if a table starts at `index`: a header row with a pipe, then a delimiter
 * row with the same number of cells. Anything else, such as prose containing a pipe, is not a table.
 */
function tableAlign(lines: string[], index: number): TableAlign[] | null {
  const delimiter = lines[index + 1];
  if (!delimiter?.includes("|") || !lines[index].includes("|")) return null;
  const marks = tableCells(delimiter);
  if (!marks.every((mark) => /^:?-+:?$/.test(mark))) return null;
  if (tableCells(lines[index]).length !== marks.length) return null;
  return marks.map((mark) => {
    const start = mark.startsWith(":");
    if (mark.endsWith(":")) return start ? "center" : "end";
    return start ? "start" : undefined;
  });
}

function parseTable(lines: string[], start: number): { table: TableBlock; next: number } | null {
  const align = tableAlign(lines, start);
  if (!align) return null;
  const row = (line: string) => {
    const cells = tableCells(line);
    return align.map((_, column) => parseInline(cells[column] ?? ""));
  };
  const rows: Inline[][][] = [];
  let next = start + 2;
  while (next < lines.length && !startsOtherBlock(lines[next])) rows.push(row(lines[next++]));
  return { table: { type: "table", header: row(lines[start]), align, rows }, next };
}

/**
 * How a table's cells are marked up, shared by the app and the prerendered page. A table whose
 * first header cell is empty compares its columns, so its first cells are the row headers.
 */
export function tablePresentation(table: TableBlock): { label: string; rowHeaders: boolean } {
  const names = table.header.map((cell) => inlineText(cell).trim());
  return { label: names.filter(Boolean).join(" · "), rowHeaders: table.header.length > 1 && names[0] === "" };
}

type RawItem = { text: string; nested: string[] };

/**
 * A list starting at `start`. Items share the first item's marker type.
 * Unordered markers indented to the current item's text become one nested
 * level (deeper markers stay at that level); other indented lines continue
 * the previous item. A blank line or unindented text ends the list.
 */
function parseList(
  lines: string[],
  start: number,
): { list: ListBlock; next: number } {
  const first = MARKER.exec(lines[start])!;
  const ordered = /\d/.test(first[2]);
  const items: RawItem[] = [];
  // Column where the current item's text starts; nested markers reach it.
  let contentColumn = Infinity;
  let index = start;
  while (index < lines.length) {
    const current = lines[index];
    const marker = MARKER.exec(current);
    const indent = marker ? marker[1].length : 0;
    const markerOrdered = marker ? /\d/.test(marker[2]) : false;
    if (marker && indent <= 3 && indent < contentColumn) {
      if (markerOrdered !== ordered) break;
      items.push({ text: marker[4], nested: [] });
      contentColumn = indent + marker[2].length + marker[3].length;
    } else if (marker && !markerOrdered && indent >= contentColumn) {
      items[items.length - 1].nested.push(marker[4]);
    } else if (
      items.length > 0 &&
      current.trim() !== "" &&
      /^\s{2,}\S/.test(current)
    ) {
      // Indented continuation of the previous item (or nested item).
      const item = items[items.length - 1];
      if (item.nested.length > 0)
        item.nested[item.nested.length - 1] += " " + current.trim();
      else item.text += " " + current.trim();
    } else break;
    index++;
  }
  return {
    list: {
      type: "list",
      ordered,
      start: ordered ? Number(first[2].slice(0, -1)) : 1,
      items: items.map((item) => ({
        ...listItem(item.text),
        ...(item.nested.length > 0 && {
          sublist: {
            type: "list" as const,
            ordered: false,
            start: 1,
            items: item.nested.map(listItem),
          },
        }),
      })),
    },
    next: index,
  };
}

function listItem(text: string): ListItem {
  const task = TASK.exec(text);
  if (!task) return { children: parseInline(text) };
  return {
    children: parseInline(task[2]),
    task: task[1] === " " ? "open" : "done",
  };
}

// Bare URLs end before whitespace, CJK punctuation or a closing bracket.
const BARE_URL = /^https?:\/\/[^\s<>"'，。；：！？、）》」』【】]+/;

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) {
      const last = out[out.length - 1];
      if (last && last.type === "text") last.value += buffer;
      else out.push({ type: "text", value: buffer });
      buffer = "";
    }
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    if (
      char === "\\" &&
      i + 1 < text.length &&
      /[\\`*_[\]()#>+\-.!]/.test(text[i + 1])
    ) {
      buffer += text[i + 1];
      i += 2;
      continue;
    }
    if (char === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        out.push({ type: "code", value: text.slice(i + 1, end) });
        i = end + 1;
        continue;
      }
    }
    if (text.startsWith("**", i) || text.startsWith("__", i)) {
      const marker = text.slice(i, i + 2);
      const end = text.indexOf(marker, i + 2);
      if (end > i + 2) {
        flush();
        out.push({
          type: "strong",
          children: parseInline(text.slice(i + 2, end)),
        });
        i = end + 2;
        continue;
      }
    }
    if (
      (char === "*" || char === "_") &&
      text[i + 1] !== char &&
      text[i + 1] !== " "
    ) {
      const end = text.indexOf(char, i + 1);
      if (end > i + 1 && text[end - 1] !== " ") {
        flush();
        out.push({ type: "em", children: parseInline(text.slice(i + 1, end)) });
        i = end + 1;
        continue;
      }
    }
    if (char === "[") {
      const link = matchLink(text, i);
      if (link) {
        flush();
        out.push({
          type: "link",
          href: link.href,
          children: parseInline(link.label),
        });
        i = link.end;
        continue;
      }
    }
    if (char === "h") {
      const url = BARE_URL.exec(text.slice(i));
      if (url) {
        // Do not swallow trailing ASCII punctuation into the URL.
        const value = url[0].replace(/[.,;:!?)]+$/, "");
        flush();
        out.push({
          type: "link",
          href: value,
          children: [{ type: "text", value }],
        });
        i += value.length;
        continue;
      }
    }
    buffer += char;
    i++;
  }
  flush();
  return out;
}

function matchLink(
  text: string,
  start: number,
): { label: string; href: string; end: number } | null {
  let depth = 0;
  let close = -1;
  for (let i = start; i < text.length; i++) {
    if (text[i] === "\\") {
      i++;
      continue;
    }
    if (text[i] === "[") depth++;
    else if (text[i] === "]") {
      depth--;
      if (depth === 0) {
        close = i;
        break;
      }
    }
  }
  if (close < 0 || text[close + 1] !== "(") return null;
  const end = text.indexOf(")", close + 2);
  if (end < 0) return null;
  const href = text.slice(close + 2, end).trim();
  if (!href || /\s/.test(href)) return null;
  return { label: text.slice(start + 1, close), href, end: end + 1 };
}

/** Plain text of inline nodes, used for comparisons and accessible names. */
export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((node) =>
      node.type === "text" || node.type === "code"
        ? node.value
        : inlineText(node.children),
    )
    .join("");
}

/** Letters of the right-to-left scripts a Guide can contain (Arabic script covers Urdu). */
const RTL_LETTER = /(?=\p{L})[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;
/** Any other letter (Latin, Han, Devanagari, …) is a left-to-right letter. */
const LTR_LETTER = /(?![\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}])\p{L}/u;

/**
 * The base direction of a text from its letters alone: "ltr" or "rtl" when every
 * letter is in scripts of one direction, null when it mixes both or has none.
 * Direction only: this never identifies a language (Latin letters are not English).
 */
export function letterDirection(text: string): "ltr" | "rtl" | null {
  const rtl = RTL_LETTER.test(text);
  const ltr = LTR_LETTER.test(text);
  return rtl === ltr ? null : rtl ? "rtl" : "ltr";
}

/**
 * The `dir` a block needs inside a container of direction `container`: set only
 * when all of its letters run the other way (an English letter quoted on an Urdu
 * page). Mixed text keeps the container's direction, so an Urdu sentence that
 * starts with "UK261" or "£220" stays right-to-left.
 */
export function blockDir(text: string, container: "ltr" | "rtl"): "ltr" | "rtl" | undefined {
  const direction = letterDirection(text);
  return direction && direction !== container ? direction : undefined;
}

/** A list's text items, for direction: each item with its nested items. */
export function listItemText(item: ListItem): string {
  return inlineText(item.children) + (item.sublist ? " " + item.sublist.items.map(listItemText).join(" ") : "");
}

/** All text in a block (for direction). */
export function blockText(block: Block): string {
  switch (block.type) {
    case "heading":
    case "paragraph":
      return inlineText(block.children);
    case "list":
      return block.items.map(listItemText).join(" ");
    case "blockquote":
      return block.children.map(blockText).join(" ");
    case "table":
      return [block.header, ...block.rows].flat().map(inlineText).join(" ");
    case "rule":
      return "";
  }
}

/**
 * Directions for a list in a container: the whole list turns when every item does
 * (its markers and indent follow); otherwise only the items that turn, each on its own.
 */
export function listDirs(block: ListBlock, container: "ltr" | "rtl"): { list?: "ltr" | "rtl"; items: ("ltr" | "rtl" | undefined)[] } {
  const items = block.items.map((item) => blockDir(listItemText(item), container));
  const first = items[0];
  if (first && items.every((dir) => dir === first)) return { list: first, items: block.items.map(() => undefined) };
  return { items };
}

export const EVIDENCE_PREFIX = "#guide-evidence-";

/** Evidence keys referenced by "查看官方依据" links, in document order. */
export function evidenceKeys(nodes: Inline[]): string[] {
  const keys: string[] = [];
  for (const node of nodes) {
    if (node.type === "link" && node.href.startsWith(EVIDENCE_PREFIX))
      keys.push(node.href.slice(EVIDENCE_PREFIX.length));
    else if (
      node.type === "strong" ||
      node.type === "em" ||
      node.type === "link"
    )
      keys.push(...evidenceKeys(node.children));
  }
  return keys;
}

/** A top-level section heading of a Guide body, with the anchor id it is rendered with. */
export type GuideSection = { block: Block; id: string; text: string };

/**
 * The Guide's top-level H2 sections, in order, with stable ids (`guide-section-1`, …) for the
 * "On this page" list. Headings nested inside lists or quotes are not sections.
 */
export function guideSections(blocks: readonly Block[]): GuideSection[] {
  const sections: GuideSection[] = [];
  for (const block of blocks) {
    if (block.type === "heading" && block.level <= 2) {
      const text = inlineText(block.children).replace(/\s+/g, " ").trim();
      if (text) sections.push({ block, id: `guide-section-${sections.length + 1}`, text });
    }
  }
  return sections;
}

// A standalone "Last updated: YYYY-MM-DD" paragraph at the very start of a Guide body repeats the
// page header's "Updated" date. Only that exact case is hidden, and only when its date is the
// Guide's own update date (UK time); any other wording, position or date stays. The published
// content, its hash and the structured data are unchanged: this is presentation only.
const LEADING_UPDATED = /^(?:最后更新|最後更新|Last updated|آخری تازہ کاری|अंतिम अपडेट)\s*[:：]\s*(\d{4}-\d{2}-\d{2})[.。۔।]?$/iu;

function ukDate(instant: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" })
    .format(new Date(instant));
}

/** The body without a leading "Last updated" line that only repeats the header's update date. */
export function withoutRepeatedUpdatedLine(blocks: Block[], updatedAt: string): Block[] {
  const first = blocks[0];
  if (first?.type !== "paragraph") return blocks;
  const match = LEADING_UPDATED.exec(inlineText(first.children).replace(/\s+/g, " ").trim());
  return match && match[1] === ukDate(updatedAt) ? blocks.slice(1) : blocks;
}
