import { GoogleGenerativeAI, TaskType } from "@google/generative-ai";

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
const embeddingModel = genAI.getGenerativeModel(
  { model: process.env.GEMINI_EMBEDDING_MODEL ?? "gemini-embedding-001" },
  { apiVersion: "v1" }
);

const BATCH_SIZE = 100;

/**
 * Embed document chunks. RETRIEVAL_DOCUMENT (paired with RETRIEVAL_QUERY for questions)
 * tells the model these vectors are for search, which improves matching at no extra cost.
 */
export async function embedTexts(texts: string[], title?: string): Promise<number[][]> {
  const allEmbeddings: number[][] = [];

  for (let i = 0; i < texts.length; i += BATCH_SIZE) {
    const batch = texts.slice(i, i + BATCH_SIZE);
    const result = await embeddingModel.batchEmbedContents({
      requests: batch.map((text) => ({
        content: { role: "user", parts: [{ text }] },
        taskType: TaskType.RETRIEVAL_DOCUMENT,
        ...(title ? { title } : {}),
      })),
    });

    for (const embedding of result.embeddings) {
      allEmbeddings.push(embedding.values);
    }
  }

  return allEmbeddings;
}

/** Embed a user question for search. */
export async function embedQuery(text: string): Promise<number[]> {
  const result = await embeddingModel.embedContent({
    content: { role: "user", parts: [{ text }] },
    taskType: TaskType.RETRIEVAL_QUERY,
  });
  return result.embedding.values;
}
