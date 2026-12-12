import LlamaCloud from "@llamaindex/llama-cloud";
import { Readable } from "stream";

const client = new LlamaCloud({
  apiKey: process.env.LLAMA_CLOUD_API_KEY,
});

/**
 * Parsing tier, cheapest first: "fast" (rule-based) | "cost_effective" | "agentic" | "agentic_plus".
 * Parsing runs once per upload; raise the tier in .env if tables come out badly.
 */
const LLAMAPARSE_TIER = process.env.LLAMAPARSE_TIER ?? "cost_effective";

/** Marker written between pages so page numbers survive into chunking. */
export const pageMarker = (page: number) => `<!-- page: ${page} -->`;

/**
 * Parse a PDF into markdown. Pages are separated by explicit page markers
 * (not "---", which is also a legitimate markdown horizontal rule).
 */
export async function parsePdf(buffer: Buffer, fileName: string): Promise<string> {
  // Create a ReadStream from the buffer for the upload
  const stream = Readable.from(buffer) as unknown as import("fs").ReadStream;
  // Tag the stream with a path so the SDK can derive the file name
  (stream as unknown as { path: string }).path = fileName;

  const result = await client.parsing.parse({
    tier: LLAMAPARSE_TIER,
    version: "latest",
    upload_file: stream,
    expand: ["markdown"],
  });

  // Pages that failed to parse carry an `error` instead of `markdown`,
  // so log them rather than silently dropping them.
  const pages = result.markdown?.pages ?? [];
  return pages
    .map((p) => {
      if (!p.success) {
        console.warn(`LlamaParse failed on page ${p.page_number} of ${fileName}: ${p.error}`);
      }
      return `${pageMarker(p.page_number)}\n\n${p.success ? p.markdown : ""}`;
    })
    .join("\n\n");
}
