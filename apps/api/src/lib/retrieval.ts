import { embedQuery } from "./embeddings.js";
import { keywordSearch, vectorSearch, type ChunkHit, type KeywordHit } from "./vectorStore.js";

/**
 * Retrieval without any LLM calls. Both searches run inside Postgres:
 * pgvector (HNSW) for meaning, full-text search (GIN) for exact terms.
 * Only the top candidates come back to Node, where they are fused with RRF.
 */

const CANDIDATES = 30;

export type { ChunkHit };

const STOPWORDS = new Set(
  ("a an and are as at be by can do does for from has have how i in is it its me my of on or our " +
    "please tell that the their there this to was what when where which who why will with you your")
    .split(" ")
);

/**
 * Lowercase word tokens, letters/digits only (safe to pass to to_tsquery).
 * Digit separators are removed so "1,20,00,000" becomes "12000000", matching the tsv column.
 */
export function tokenize(text: string): string[] {
  return [
    ...new Set(
      text
        .toLowerCase()
        .replace(/(\d)[,.](?=\d)/g, "$1")
        .replace(/[^\p{L}\p{N}\s]/gu, " ")
        .split(/\s+/)
        .filter((t) => t.length > 1 && !STOPWORDS.has(t))
    ),
  ];
}

export interface RetrievalResult {
  semantic: ChunkHit[];
  keyword: KeywordHit[];
}

/** Run both searches for a space in parallel. */
export async function hybridSearch(spaceId: string, query: string): Promise<RetrievalResult> {
  const [semantic, keyword] = await Promise.all([
    embedQuery(query).then((v) => vectorSearch(spaceId, v, CANDIDATES)),
    keywordSearch(spaceId, tokenize(query), CANDIDATES),
  ]);
  return { semantic, keyword };
}

/** Reciprocal Rank Fusion: score = Σ 1/(k + rank). Merges ranked lists without normalising scores. */
export function reciprocalRankFusion(...lists: ChunkHit[][]): ChunkHit[] {
  const K = 60;
  const fused = new Map<string, ChunkHit>();

  for (const list of lists) {
    list.forEach((hit, rank) => {
      const rrf = 1 / (K + rank + 1);
      const existing = fused.get(hit.id);
      if (existing) existing.score += rrf;
      else fused.set(hit.id, { ...hit, score: rrf });
    });
  }

  return [...fused.values()].sort((a, b) => b.score - a.score);
}

/**
 * Minimum cosine similarity between the question and the best chunk.
 * Below it, we answer "not found" without calling the LLM at all.
 * Calibrated on an offer letter, a two-column paper, a 59-page tax guide and a table-heavy
 * statistical release (gemini-embedding-001): answerable questions scored 0.63-0.81, unrelated
 * ones 0.53-0.55. Related-but-unanswerable ones (0.58-0.67) can't be separated by score; the
 * prompt's "Not found in your documents." rule handles those.
 */
export const MIN_SIMILARITY = Number(process.env.RAG_MIN_SIMILARITY ?? 0.6);

/**
 * Minimum share of the question's terms that one chunk must contain to count as a keyword match.
 * Above one half, so a two-term question ("capital of France") needs both terms, not just one.
 */
const MIN_KEYWORD_COVERAGE = 0.6;

/** Pass if the best chunk is semantically close enough, or a chunk contains most of the question's terms. */
export function passesConfidenceGate({ semantic, keyword }: RetrievalResult): boolean {
  const bestSimilarity = semantic[0]?.score ?? 0;
  const bestCoverage = Math.max(0, ...keyword.map((k) => k.coverage));
  return bestSimilarity >= MIN_SIMILARITY || bestCoverage >= MIN_KEYWORD_COVERAGE;
}

/** Pick the top fused chunks that fit the context budget sent to the LLM. */
export function selectContext(fused: ChunkHit[], maxSources = 6, maxChars = 12000): ChunkHit[] {
  const picked: ChunkHit[] = [];
  let used = 0;
  for (const hit of fused) {
    if (picked.length >= maxSources) break;
    if (used + hit.content.length > maxChars && picked.length > 0) continue;
    picked.push(hit);
    used += hit.content.length;
  }
  return picked;
}
