-- Move chunk search into Postgres: pgvector for embeddings, tsvector for keywords.
CREATE EXTENSION IF NOT EXISTS vector;

-- Float[] -> halfvec(3072), converting the existing embeddings in place.
-- halfvec because HNSW indexes support plain `vector` only up to 2000 dimensions.
ALTER TABLE "Chunk" ALTER COLUMN "embedding" DROP NOT NULL;
ALTER TABLE "Chunk" ALTER COLUMN "embedding" TYPE halfvec(3072) USING "embedding"::halfvec(3072);

-- Keyword index, maintained by Postgres. Digit separators are removed first so
-- "1,20,00,000" is indexed as "12000000" and matches however the user types it.
ALTER TABLE "Chunk" ADD COLUMN "tsv" tsvector GENERATED ALWAYS AS (
  to_tsvector(
    'english'::regconfig,
    regexp_replace(coalesce("heading", '') || ' ' || "content", '(\d)[,.](?=\d)', '\1', 'g')
  )
) STORED;

CREATE INDEX "Chunk_tsv_idx" ON "Chunk" USING GIN ("tsv");

-- Approximate nearest-neighbour index for cosine distance (the <=> operator).
CREATE INDEX "Chunk_embedding_hnsw_idx" ON "Chunk" USING hnsw ("embedding" halfvec_cosine_ops);
