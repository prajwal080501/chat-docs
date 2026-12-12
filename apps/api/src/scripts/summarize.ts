/**
 * Write summaries and suggested questions for active documents that have none yet
 * (uploaded before this feature, or the summary call failed). One small LLM call per
 * document; reuses stored chunks, so nothing is parsed or embedded again.
 *   npm run summarize -w apps/api
 */
import { prisma } from "../lib/prisma.js";
import { generateInsights } from "../lib/insights.js";

const docs = await prisma.document.findMany({
  where: { summary: null, supersededAt: null, parseStatus: "done" },
  select: {
    id: true,
    name: true,
    chunks: { orderBy: [{ pageNumber: "asc" }, { id: "asc" }], select: { pageNumber: true, heading: true, content: true } },
  },
});

let done = 0;
for (const doc of docs) {
  try {
    const chunks = doc.chunks.map((c) => ({ ...c, metadata: { kind: "text" as const, kv: [] } }));
    const insights = await generateInsights(doc.name, chunks);
    if (!insights) continue;
    await prisma.document.update({ where: { id: doc.id }, data: insights });
    done++;
    console.log(`${doc.name}: ${insights.summary}`);
  } catch (err) {
    console.error(`Failed to summarize ${doc.name}:`, err instanceof Error ? err.message : err);
  }
}
console.log(`Summarized ${done}/${docs.length} document(s).`);
await prisma.$disconnect();
