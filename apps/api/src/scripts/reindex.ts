/**
 * Re-chunk and re-embed documents from their stored parse output (no LlamaParse cost).
 * Run after changing the chunker or embedding model:
 *   npm run reindex -w apps/api            # active version of every parsed document
 *   npm run reindex -w apps/api -- <docId> # one document
 */
import { prisma } from "../lib/prisma.js";
import { reindexDocument } from "../ingest/pipeline.js";

const ids = process.argv.slice(2);
const docs = await prisma.document.findMany({
  where: ids.length ? { id: { in: ids } } : { textContent: { not: "" }, supersededAt: null },
  select: { id: true, name: true },
});

let failed = 0;
for (const doc of docs) {
  try {
    await reindexDocument(doc.id);
  } catch (err) {
    failed++;
    console.error(`Failed to reindex ${doc.name}:`, err instanceof Error ? err.message : err);
  }
}
console.log(`Reindexed ${docs.length - failed}/${docs.length} document(s).`);
await prisma.$disconnect();
process.exit(failed ? 1 : 0);
