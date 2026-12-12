/**
 * Deterministic clean-up of parser output (no LLM):
 *  - HTML tables -> markdown pipe tables (LlamaParse emits HTML tables)
 *  - HTML entities decoded
 *  - headers/footers repeated across pages removed
 */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (full, code: string) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : full;
    }
    return ENTITIES[code.toLowerCase()] ?? full;
  });
}

function cellText(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, " ").replace(/<[^>]+>/g, ""))
    .replace(/\s+/g, " ")
    .replace(/\|/g, "/")
    .trim();
}

/** Convert one HTML <table> into a markdown table. colspan cells are padded with empty cells. */
function htmlTableToMarkdown(tableHtml: string): string {
  const rows: string[][] = [];
  for (const rowMatch of tableHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const cells: string[] = [];
    for (const cellMatch of rowMatch[1].matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t\1>/gi)) {
      cells.push(cellText(cellMatch[3]));
      const span = Number(/colspan\s*=\s*"?(\d+)/i.exec(cellMatch[2])?.[1] ?? 1);
      for (let i = 1; i < span; i++) cells.push("");
    }
    if (cells.length) rows.push(cells);
  }
  if (rows.length === 0) return cellText(tableHtml);

  const width = Math.max(...rows.map((r) => r.length));
  const pad = (r: string[]) => [...r, ...Array(width - r.length).fill("")];
  const line = (r: string[]) => `| ${pad(r).join(" | ")} |`;
  return [line(rows[0]), line(Array(width).fill("---")), ...rows.slice(1).map(line)].join("\n");
}

export function htmlTablesToMarkdown(text: string): string {
  return text.replace(/<table[\s\S]*?<\/table>/gi, (t) => `\n\n${htmlTableToMarkdown(t)}\n\n`);
}

const normalizeLine = (l: string) => l.trim().toLowerCase().replace(/\d+/g, "#");

/**
 * Remove lines that appear at the top or bottom of most pages
 * ("Confidential", "Page 3 of 40", company letterhead, ...).
 */
export function removeRepeatedHeadersFooters(pages: string[]): string[] {
  if (pages.length < 3) return pages;

  const edgeLines = (page: string) => {
    const lines = page.split("\n").map((l) => l.trim()).filter(Boolean);
    return new Set([...lines.slice(0, 2), ...lines.slice(-2)].map(normalizeLine));
  };

  const counts = new Map<string, number>();
  for (const page of pages) {
    for (const l of edgeLines(page)) counts.set(l, (counts.get(l) ?? 0) + 1);
  }
  const threshold = Math.max(3, Math.ceil(pages.length * 0.6));
  const repeated = new Set([...counts].filter(([l, c]) => c >= threshold && l.length < 120).map(([l]) => l));
  if (repeated.size === 0) return pages;

  return pages.map((page) =>
    page
      .split("\n")
      .filter((l) => !repeated.has(normalizeLine(l)) || !l.trim())
      .join("\n")
  );
}

export function cleanPage(markdown: string): string {
  return decodeEntities(htmlTablesToMarkdown(markdown))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
