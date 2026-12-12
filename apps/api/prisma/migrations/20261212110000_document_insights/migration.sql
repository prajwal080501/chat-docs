-- AlterTable
ALTER TABLE "Document" ADD COLUMN "summary" TEXT,
ADD COLUMN "suggestedQuestions" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
