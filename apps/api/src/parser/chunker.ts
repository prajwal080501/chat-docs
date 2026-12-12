import { cleanPage, removeRepeatedHeadersFooters } from "./clean.js";
import { extractKeyValues, isTableLine, type KeyValue } from "./keyValues.js";

export interface ChunkMetadata {
  kind: "text" | "table" | "mixed";
  kv: KeyValue[];
  [key: string]: unknown;
}

export interface RawChunk {
  pageNumber: number | null;
  heading: string | null;
  content: string;
  metadata: ChunkMetadata;
}

/** ~500 tokens. Big enough to hold a clause or a table, small enough to cite precisely. */
const MAX_CHARS = 2000;
/** Chunks smaller than this are merged into a neighbour on the same page. */
const MIN_CHARS = 200;
/** A split table's caption (title, units, date) is repeated on every piece, up to this size. */
const MAX_CAPTION = 400;

const PAGE_MARKER = /<!--\s*page:\s*(\d+)\s*-->/g;

/** Split parser output into [pageNumber, markdown] pairs. */
function splitPages(markdown: string): { page: number; text: string }[] {
  const markers = [...markdown.matchAll(PAGE_MARKER)];
  if (markers.length > 0) {
    return markers.map((m, i) => ({
      page: Number(m[1]),
      text: markdown.slice(m.index! + m[0].length, markers[i + 1]?.index ?? markdown.length),
    }));
  }
  // Legacy documents (parsed before page markers existed) used "---" between pages.
  return markdown.split(/\n---\n/).map((text, i) => ({ page: i + 1, text }));
}

interface Block {
  text: string;
  isTable: boolean;
  /** For tables too big for one chunk: the short lines above it, repeated on every piece. */
  caption?: string;
}

/** Paragraphs and tables. A table is always a single block. */
function toBlocks(text: string): Block[] {
  const blocks: Block[] = [];
  const lines = text.split("\n");
  let para: string[] = [];
  const flush = () => {
    const t = para.join("\n").trim();
    if (t) blocks.push({ text: t, isTable: false });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    if (isTableLine(lines[i])) {
      flush();
      const table: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) table.push(lines[i++]);
      i--;
      blocks.push({ text: table.join("\n"), isTable: true });
    } else if (!lines[i].trim()) {
      flush();
    } else {
      para.push(lines[i]);
    }
  }
  flush();
  return blocks;
}

/**
 * A big table is split into several chunks, and only the first would sit next to its title.
 * Without "Table 1 ... percent change, annual rate", a piece holding the row "Total assets | 1.4"
 * is indistinguishable from the same row in other tables of the document (in dollars, say).
 * So short paragraphs right above an oversized table move into it as a caption.
 */
function attachCaptions(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const block of blocks) {
    if (!block.isTable || block.text.length <= MAX_CHARS) {
      out.push(block);
      continue;
    }
    const caption: Block[] = [];
    let size = 0;
    while (out.length && caption.length < 3) {
      const prev = out[out.length - 1];
      if (prev.isTable || /^#{1,6}\s/.test(prev.text) || size + prev.text.length > MAX_CAPTION) break;
      size += prev.text.length;
      caption.unshift(out.pop()!);
    }
    out.push(caption.length ? { ...block, caption: caption.map((b) => b.text).join("\n") } : block);
  }
  return out;
}

/** Split an oversized block. Tables split by rows, repeating the caption and header rows. */
function splitOversized(block: Block): Block[] {
  if (block.text.length <= MAX_CHARS) return [block];

  if (block.isTable) {
    const [header, separator, ...rows] = block.text.split("\n");
    const head = `${block.caption ? `${block.caption}\n\n` : ""}${header}\n${separator}`;
    const parts: Block[] = [];
    let current: string[] = [];
    for (const row of rows) {
      if (current.length && head.length + current.join("\n").length + row.length > MAX_CHARS) {
        parts.push({ text: `${head}\n${current.join("\n")}`, isTable: true });
        current = [];
      }
      current.push(row);
    }
    if (current.length) parts.push({ text: `${head}\n${current.join("\n")}`, isTable: true });
    return parts;
  }

  // Long paragraph: split on sentence boundaries, falling back to whitespace.
  const parts: Block[] = [];
  let rest = block.text;
  while (rest.length > MAX_CHARS) {
    const window = rest.slice(0, MAX_CHARS);
    const cut = Math.max(window.lastIndexOf(". "), window.lastIndexOf("\n"), window.lastIndexOf(" "));
    const at = cut > MAX_CHARS / 2 ? cut + 1 : MAX_CHARS;
    parts.push({ text: rest.slice(0, at).trim(), isTable: false });
    rest = rest.slice(at);
  }
  if (rest.trim()) parts.push({ text: rest.trim(), isTable: false });
  return parts;
}

const headingText = (h: string) => h.replace(/\*\*|__/g, "").trim();

interface Section {
  page: number;
  heading: string | null;
  blocks: Block[];
}

/** Split pages into sections at markdown headings, tracking the heading path (H1 > H2 > H3). */
function toSections(pages: { page: number; text: string }[]): Section[] {
  const sections: Section[] = [];
  const path: string[] = [];

  for (const { page, text } of pages) {
    let lines: string[] = [];
    const flush = () => {
      const blocks = toBlocks(lines.join("\n"));
      if (blocks.length) sections.push({ page, heading: path.filter(Boolean).join(" > ") || null, blocks });
      lines = [];
    };
    for (const line of text.split("\n")) {
      const m = /^(#{1,6})\s+(.+)$/.exec(line);
      if (m) {
        flush();
        const level = Math.min(m[1].length, 3);
        path.length = level - 1;
        path[level - 1] = headingText(m[2]);
        // Keep the heading in the text too: it often carries facts (e.g. a job title),
        // and it must survive when small sections are merged.
        lines.push(`${"#".repeat(level)} ${headingText(m[2])}`, "");
      } else {
        lines.push(line);
      }
    }
    flush(); // a section never spans pages, so every chunk has one exact page number
  }
  return sections;
}

function makeChunk(page: number, heading: string | null, blocks: Block[]): RawChunk {
  const content = blocks.map((b) => b.text).join("\n\n");
  const tables = blocks.filter((b) => b.isTable).length;
  return {
    pageNumber: page,
    heading,
    content,
    metadata: {
      kind: tables === 0 ? "text" : tables === blocks.length ? "table" : "mixed",
      kv: extractKeyValues(content),
    },
  };
}

/**
 * Parser markdown -> retrieval chunks. No LLM involved.
 *  1. split into pages (page markers), clean each page, drop repeated headers/footers
 *  2. split pages into sections at headings
 *  3. pack paragraphs/tables into chunks of <= MAX_CHARS (tables never split mid-row)
 *  4. merge tiny chunks into a neighbour on the same page
 *  5. extract key-value pairs per chunk
 */
export function chunkMarkdown(markdown: string): RawChunk[] {
  if (!markdown.trim()) return [];

  const rawPages = splitPages(markdown);
  const cleaned = removeRepeatedHeadersFooters(rawPages.map((p) => cleanPage(p.text)));
  const pages = rawPages.map((p, i) => ({ page: p.page, text: cleaned[i] })).filter((p) => p.text);

  const packed: { page: number; heading: string | null; blocks: Block[] }[] = [];
  for (const section of toSections(pages)) {
    let current: Block[] = [];
    let size = 0;
    for (const block of attachCaptions(section.blocks).flatMap(splitOversized)) {
      if (current.length && size + block.text.length > MAX_CHARS) {
        packed.push({ page: section.page, heading: section.heading, blocks: current });
        current = [];
        size = 0;
      }
      current.push(block);
      size += block.text.length + 2;
    }
    if (current.length) packed.push({ page: section.page, heading: section.heading, blocks: current });
  }

  // Merge tiny chunks (e.g. a lone "Date: ..." line) forward into the next chunk on the same page.
  const merged: typeof packed = [];
  for (const chunk of packed) {
    const prev = merged[merged.length - 1];
    const prevSize = prev ? prev.blocks.reduce((n, b) => n + b.text.length, 0) : 0;
    const size = chunk.blocks.reduce((n, b) => n + b.text.length, 0);
    if (prev && prev.page === chunk.page && prevSize < MIN_CHARS && prevSize + size <= MAX_CHARS) {
      prev.blocks.push(...chunk.blocks);
      prev.heading = prev.heading ?? chunk.heading;
    } else {
      merged.push(chunk);
    }
  }

  return merged.map((c) => makeChunk(c.page, c.heading, c.blocks));
}

/** Table rows as readable facts, used to enrich embedding text. */
export function tableFacts(chunk: RawChunk): string[] {
  return chunk.metadata.kv.filter((kv) => kv.source === "table").map((kv) => `${kv.key}: ${kv.value}`);
}

