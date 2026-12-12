import { randomUUID } from "node:crypto";
import { Prisma } from "@prisma/client";
import { prisma } from "./prisma.js";

/**
 * Chunk storage and search in Postgres (pgvector + full-text search).
 * Prisma can't read or write the halfvec / tsvector columns, so this module uses raw SQL.
 * Every search is scoped to one space and to fully indexed documents.
 */

/** Must match the halfvec(N) column and the embedding model's output size. */
export const EMBEDDING_DIMS = 3072;

const INSERT_BATCH = 50;

function toVector(values: number[]): string {
  if (values.length !== EMBEDDING_DIMS) {
    throw new Error(`Embedding has ${values.length} dimensions, expected ${EMBEDDING_DIMS}`);
  }
  return `[${values.join(",")}]`;
}

export interface ChunkInsert {
  pageNumber: number | null;
  heading: string | null;
  content: string;
  metadata: object;
  embedding: number[];
}

/**
 * Replace all chunks of a document and mark it done, in one transaction:
 * a question never sees a half-indexed document or a mix of old and new chunks.
 */
export async function replaceDocumentChunks(documentId: string, chunks: ChunkInsert[]) {
  const vectors = chunks.map((c) => toVector(c.embedding)); // validate before touching the DB

  await prisma.$transaction(
    async (tx) => {
      await tx.chunk.deleteMany({ where: { documentId } });

      for (let i = 0; i < chunks.length; i += INSERT_BATCH) {
        const rows = chunks.slice(i, i + INSERT_BATCH).map(
          (c, j) => Prisma.sql`(
            ${randomUUID()}, ${documentId}, ${c.pageNumber}, ${c.heading}, ${c.content},
            ${JSON.stringify(c.metadata)}::jsonb, ${vectors[i + j]}::halfvec
          )`
        );
        await tx.$executeRaw`
          INSERT INTO "Chunk" ("id", "documentId", "pageNumber", "heading", "content", "metadata", "embedding")
          VALUES ${Prisma.join(rows)}`;
      }

      await tx.document.update({
        where: { id: documentId },
        data: { parseStatus: "done", parseError: null },
      });
    },
    { timeout: 120_000 }
  );
}

export interface ChunkHit {
  id: string;
  documentId: string;
  docName: string;
  pageNumber: number | null;
  heading: string | null;
  content: string;
  score: number;
}

export interface KeywordHit extends ChunkHit {
  /** Share of the question's searchable terms found in this chunk (0..1). */
  coverage: number;
}

/** Number of searchable chunks in a space. */
export function countSearchableChunks(spaceId: string): Promise<number> {
  return prisma.chunk.count({ where: { document: { spaceId, parseStatus: "done" } } });
}

/**
 * Nearest chunks by cosine similarity, using the HNSW index.
 * The ORDER BY ... LIMIT runs on "Chunk" alone so Postgres can walk the index; iterative scan
 * keeps walking when the space filter rejects candidates, instead of returning too few rows.
 */
export async function vectorSearch(
  spaceId: string,
  queryEmbedding: number[],
  limit = 30
): Promise<ChunkHit[]> {
  const v = toVector(queryEmbedding);

  const [, rows] = await prisma.$transaction([
    prisma.$executeRaw`SET LOCAL hnsw.iterative_scan = 'relaxed_order'`,
    prisma.$queryRaw<(Omit<ChunkHit, "score"> & { distance: number })[]>`
      SELECT h.*, d."name" AS "docName"
      FROM (
        SELECT c."id", c."documentId", c."pageNumber", c."heading", c."content",
               c."embedding" <=> ${v}::halfvec AS distance
        FROM "Chunk" c
        WHERE c."documentId" IN (
          SELECT "id" FROM "Document" WHERE "spaceId" = ${spaceId} AND "parseStatus" = 'done'
        )
        ORDER BY c."embedding" <=> ${v}::halfvec
        LIMIT ${limit}
      ) h
      JOIN "Document" d ON d."id" = h."documentId"
      ORDER BY h.distance`,
  ]);

  return rows.map(({ distance, ...r }) => ({ ...r, score: 1 - Number(distance) }));
}

/**
 * Full-text search on the generated tsvector column (GIN index), with Postgres' English stemming.
 * Terms are OR-ed so long questions still match; ts_rank_cd rewards chunks matching more terms.
 * `terms` must be plain word tokens (letters/digits only), as produced by tokenize().
 */
export async function keywordSearch(
  spaceId: string,
  terms: string[],
  limit = 30
): Promise<KeywordHit[]> {
  if (terms.length === 0) return [];

  const rows = await prisma.$queryRaw<(Omit<KeywordHit, "score" | "coverage"> & {
    score: number;
    matched: number;
    searchable: number;
  })[]>`
    WITH terms AS (
      SELECT to_tsquery('english', t) AS q
      FROM unnest(${terms}::text[]) AS t
      WHERE numnode(to_tsquery('english', t)) > 0
    ),
    query AS (
      SELECT to_tsquery('english', ${terms.join(" | ")}) AS q, (SELECT count(*) FROM terms) AS searchable
    )
    SELECT c."id", c."documentId", d."name" AS "docName", c."pageNumber", c."heading", c."content",
           ts_rank_cd(c."tsv", query.q) AS score,
           (SELECT count(*) FROM terms WHERE c."tsv" @@ terms.q) AS matched,
           query.searchable
    FROM "Chunk" c
    JOIN "Document" d ON d."id" = c."documentId"
    CROSS JOIN query
    WHERE d."spaceId" = ${spaceId} AND d."parseStatus" = 'done' AND c."tsv" @@ query.q
    ORDER BY score DESC
    LIMIT ${limit}`;

  return rows.map(({ matched, searchable, ...r }) => ({
    ...r,
    score: Number(r.score),
    coverage: Number(searchable) > 0 ? Number(matched) / Number(searchable) : 0,
  }));
}
