-- AlterTable
ALTER TABLE "Document" ADD COLUMN     "parseError" TEXT,
ADD COLUMN     "parseStatus" TEXT NOT NULL DEFAULT 'pending',
ALTER COLUMN "textContent" SET DEFAULT '';
