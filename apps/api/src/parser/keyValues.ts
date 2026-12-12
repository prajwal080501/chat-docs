/**
 * Deterministic key-value extraction (no LLM).
 *
 * Sources:
 *  - field lines:  "**Ref:** ABC-123", "- **Commencement Date:** 1 July", "Date: 12 May 2026"
 *  - table rows:   | Annual Base Salary | Paid monthly | 65,00,000 |
 *                  -> "Annual Base Salary (Annual Value (INR))": "65,00,000"
 *
 * Table pairs matter most: a flattened table row embeds poorly, while
 * "Annual Base Salary (Annual Value (INR)): 65,00,000" is a sentence-like fact.
 */

export interface KeyValue {
  key: string;
  value: string;
  source: "field" | "table";
}

const MAX_VALUE = 240;
const clip = (s: string) => (s.length > MAX_VALUE ? `${s.slice(0, MAX_VALUE)}…` : s);
const strip = (s: string) => s.replace(/\*\*|__/g, "").replace(/\s+/g, " ").trim();

const BOLD_FIELD = /^\s*(?:[-*+]\s+)?\*\*([^*\n]{1,60}?):?\*\*:?\s+(.+)$/;
const PLAIN_FIELD = /^\s*(?:[-*+]\s+)?([A-Z][A-Za-z0-9 &/()'.-]{0,40}):\s+(.+)$/;

export function isTableLine(line: string): boolean {
  return /^\s*\|.*\|\s*$/.test(line);
}

const isSeparatorRow = (cells: string[]) => cells.every((c) => /^:?-{3,}:?$/.test(c) || c === "");

export function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => strip(c));
}

function tableKeyValues(tableLines: string[]): KeyValue[] {
  const rows = tableLines.map(splitRow).filter((r) => !isSeparatorRow(r));
  if (rows.length < 2) return [];
  const [header, ...body] = rows;
  const out: KeyValue[] = [];

  for (const row of body) {
    const rowKey = row[0];
    if (!rowKey) continue;
    const filled = row.slice(1).filter(Boolean);
    if (header.length <= 2 || filled.length === 1) {
      // Two-column table, or a summary row like "Total CTC | | 1,20,00,000".
      if (filled.length) out.push({ key: rowKey, value: clip(filled[filled.length - 1]), source: "table" });
      continue;
    }
    for (let i = 1; i < row.length; i++) {
      if (!row[i]) continue;
      const column = header[i] ? ` (${header[i]})` : "";
      out.push({ key: `${rowKey}${column}`, value: clip(row[i]), source: "table" });
    }
  }
  return out;
}

export function extractKeyValues(markdown: string): KeyValue[] {
  const out: KeyValue[] = [];
  const lines = markdown.split("\n");

  for (let i = 0; i < lines.length; i++) {
    if (isTableLine(lines[i])) {
      const table: string[] = [];
      while (i < lines.length && isTableLine(lines[i])) table.push(lines[i++]);
      i--;
      out.push(...tableKeyValues(table));
      continue;
    }
    if (/^\s*#/.test(lines[i])) continue; // headings are not fields
    const m = BOLD_FIELD.exec(lines[i]) ?? PLAIN_FIELD.exec(lines[i]);
    if (m) {
      const key = strip(m[1]);
      const value = strip(m[2]);
      if (key && value) out.push({ key, value: clip(value), source: "field" });
    }
  }

  const seen = new Set<string>();
  return out.filter((kv) => {
    const id = `${kv.key.toLowerCase()}=${kv.value.toLowerCase()}`;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
}
