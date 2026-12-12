-- AlterTable
ALTER TABLE "ChatMessage" ADD COLUMN     "citations" JSONB NOT NULL DEFAULT '[]';
