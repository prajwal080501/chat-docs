-- Track every document an answer was generated from, so deleting a document can redact it.
ALTER TABLE "ChatMessage" ADD COLUMN "sourceDocumentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
CREATE INDEX "ChatMessage_sourceDocumentIds_idx" ON "ChatMessage" USING GIN ("sourceDocumentIds");
