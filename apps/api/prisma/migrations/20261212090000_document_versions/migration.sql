-- Document versioning: each upload is a version row; versions of one document share a group.
ALTER TABLE "Document" ADD COLUMN "versionGroupId" TEXT;
UPDATE "Document" SET "versionGroupId" = "id";
ALTER TABLE "Document" ALTER COLUMN "versionGroupId" SET NOT NULL;

ALTER TABLE "Document" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "Document" ADD COLUMN "supersededAt" TIMESTAMP(3);
ALTER TABLE "Document" ADD COLUMN "contentHash" TEXT;

CREATE UNIQUE INDEX "Document_versionGroupId_version_key" ON "Document"("versionGroupId", "version");
CREATE INDEX "Document_spaceId_versionGroupId_idx" ON "Document"("spaceId", "versionGroupId");
