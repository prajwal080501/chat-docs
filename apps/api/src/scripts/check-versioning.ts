/**
 * End-to-end check of document versioning against the local database and running API.
 * Creates a throwaway user + space, exercises versioning, then deletes everything it created.
 * Costs a handful of embedding calls; never calls LlamaParse or the chat LLM.
 *
 *   npm run dev                                  # API must be running on :4000
 *   npm run check:versioning -w apps/api
 */
import { createHash } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { signToken } from "../lib/auth.js";
import { indexDocument } from "../ingest/pipeline.js";
import { hybridSearch } from "../lib/retrieval.js";

const API = process.env.API_URL ?? "http://localhost:4000";
const p = new PrismaClient();
let failures = 0;
const check = (cond: boolean, label: string) => {
  if (!cond) failures++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${label}`);
};

const NAME = "Employment Contract.pdf";
const contract = (salary: string) =>
  `<!-- page: 1 -->\n\n# Employment Contract\n\n## Compensation\n\n` +
  `The employee's annual salary is INR ${salary}, paid monthly.\n\n` +
  `| Component | Annual Value (INR) |\n| --- | --- |\n| Base Salary | ${salary} |\n\n` +
  `<!-- page: 2 -->\n\n## Notice Period\n\nEither party may terminate with 60 days written notice.`;

const user = await p.user.create({
  data: { email: `versioning-check-${Date.now()}@test.invalid`, passwordHash: "unused" },
});

try {
  const space = await p.space.create({ data: { name: "versioning-check", userId: user.id } });
  const cookie = `token=${await signToken({ userId: user.id, email: user.email })}`;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${API}/api/spaces/${space.id}${path}`, { ...init, headers: { ...(init.headers ?? {}), cookie } });

  const createVersion = (version: number, groupId?: string, contentHash?: string) =>
    p.document.create({
      data: {
        name: NAME,
        filePath: "uploads/versioning-check/none.pdf",
        textContent: "",
        spaceId: space.id,
        parseStatus: "pending",
        version,
        contentHash: contentHash ?? `hash-${version}`,
        ...(groupId ? { versionGroupId: groupId } : {}),
      },
    });

  const salariesFound = async () => {
    const r = await hybridSearch(space.id, "What is the annual salary?");
    const found = [...r.semantic, ...r.keyword].map((h) => h.content.match(/INR (\d[\d,]*\d)/)?.[1]);
    return [...new Set(found.filter(Boolean))].sort().join(",");
  };

  // 1. First version becomes active.
  const v1 = await createVersion(1);
  await indexDocument(v1.id, NAME, contract("10,00,000"));
  check((await salariesFound()) === "10,00,000", "v1 indexed: answers come from v1");

  // An answer that cites v1, as the chat route would store it.
  const v1Chunk = await p.chunk.findFirstOrThrow({ where: { documentId: v1.id }, select: { id: true } });
  await p.chatMessage.create({
    data: {
      spaceId: space.id,
      role: "assistant",
      content: "The salary is INR 10,00,000 [S1].",
      citations: JSON.stringify([
        { sourceId: "S1", chunkId: v1Chunk.id, documentId: v1.id, docName: NAME, page: 1, snippet: "salary" },
      ]),
    },
  });
  const citationState = async () => {
    const [msg] = await (await api("/chat")).json();
    const c = msg.citations[0];
    return `${c.status} v${c.version}->v${c.currentVersion} changed=${msg.sourcesChanged}`;
  };
  check((await citationState()) === "current v1->vnull changed=false", "answer citing active v1 is current");

  // 2. A new version is uploaded but not indexed yet: v1 keeps answering.
  const v2 = await createVersion(2, v1.versionGroupId);
  let list = await (await api("/documents")).json();
  check(
    list.length === 1 && list[0].version === 1 && list[0].pending?.version === 2,
    "while v2 processes: one document listed, v1 active, v2 pending"
  );
  check((await salariesFound()) === "10,00,000", "while v2 processes: answers still come from v1");

  // 3. v2 finishes: atomic switch, v1 superseded and its chunks removed.
  await indexDocument(v2.id, NAME, contract("12,00,000"));
  check((await salariesFound()) === "12,00,000", "v2 indexed: answers come only from v2");
  const v1After = await p.document.findUniqueOrThrow({
    where: { id: v1.id },
    select: { supersededAt: true, _count: { select: { chunks: true } } },
  });
  check(v1After.supersededAt !== null && v1After._count.chunks === 0, "v1 superseded, chunks deleted");
  const afterV2 = await citationState();
  check(afterV2 === "outdated v1->v2 changed=true", `old answer's citation marked outdated (${afterV2})`);

  // 4. Out of order: v3 and v4 uploaded, v4 finishes first; v3 must not take over afterwards.
  const v3 = await createVersion(3, v1.versionGroupId);
  const v4 = await createVersion(4, v1.versionGroupId);
  await indexDocument(v4.id, NAME, contract("15,00,000"));
  await indexDocument(v3.id, NAME, contract("13,00,000"));
  check((await salariesFound()) === "15,00,000", "v3 finishing after v4 does not replace v4");
  const v3After = await p.document.findUniqueOrThrow({
    where: { id: v3.id },
    select: { supersededAt: true, _count: { select: { chunks: true } } },
  });
  check(v3After.supersededAt !== null && v3After._count.chunks === 0, "late v3 superseded with no chunks");

  list = await (await api("/documents")).json();
  check(
    list.length === 1 && list[0].version === 4 && list[0].versionCount === 4 && !list[0].pending,
    "list: one document, v4 active, 4 versions, nothing pending"
  );
  const history = await (await api(`/documents/${v1.id}/versions`)).json();
  const historyText = history.map((v: { version: number; active: boolean }) => `${v.version}${v.active ? "*" : ""}`).join(",");
  check(historyText === "4*,3,2,1", `history newest first, v4 active (${historyText})`);

  // 5. Identical re-upload (same name, case-insensitive; same bytes) is skipped without parsing.
  const bytes = Buffer.from("%PDF-1.4 versioning-check\n");
  const sha = createHash("sha256").update(bytes).digest("hex");
  const other = await createVersion(1, undefined, sha);
  await p.document.update({ where: { id: other.id }, data: { name: "Policy.pdf", parseStatus: "done" } });
  const form = new FormData();
  form.append("file", new Blob([bytes], { type: "application/pdf" }), "policy.PDF");
  const dupRes = await api("/documents", { method: "POST", body: form });
  const dup = await dupRes.json();
  check(dupRes.status === 200 && dup.unchanged === true && dup.id === other.id, "identical re-upload skipped, no parse");

  // 6. Deleting a document removes every version and chunk.
  const del = await (await api(`/documents/${v2.id}`, { method: "DELETE" })).json();
  const left = await p.document.count({ where: { versionGroupId: v1.versionGroupId } });
  check(del.deletedVersions === 4 && left === 0, "delete removes all 4 versions");
  const afterDelete = await citationState();
  check(afterDelete === "deleted vnull->vnull changed=true", `old answer's citation marked deleted (${afterDelete})`);

  // 7. Another user cannot see this space's documents.
  const outsider = await p.user.create({ data: { email: `outsider-${Date.now()}@test.invalid`, passwordHash: "unused" } });
  const outsiderCookie = `token=${await signToken({ userId: outsider.id, email: outsider.email })}`;
  const denied = await fetch(`${API}/api/spaces/${space.id}/documents`, { headers: { cookie: outsiderCookie } });
  check(denied.status === 404, `another user gets 404 (got ${denied.status})`);
  await p.user.delete({ where: { id: outsider.id } });
} finally {
  await p.user.delete({ where: { id: user.id } }); // cascades to space, documents, chunks, messages
  await p.$disconnect();
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll versioning checks passed");
process.exit(failures ? 1 : 0);
