import { Router, type Request } from "express";
import multer from "multer";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "../lib/prisma.js";
import { ingestDocument } from "../ingest/pipeline.js";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
const UPLOAD_ROOT = path.resolve(process.cwd(), "uploads");

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1 },
});

type DocParams = { id: string; docId: string };

export const documentsRouter = Router({ mergeParams: true });

documentsRouter.get("/", async (req: Request<{ id: string }>, res) => {
  const documents = await prisma.document.findMany({
    where: { spaceId: req.params.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      parseStatus: true,
      createdAt: true,
      _count: { select: { chunks: true } },
    },
  });
  res.json(documents);
});

documentsRouter.post("/", upload.single("file"), async (req: Request<{ id: string }>, res) => {
  const spaceId = req.params.id;
  const file = req.file;

  if (!file) {
    res.status(400).json({ error: "No file uploaded" });
    return;
  }
  if (!file.originalname.toLowerCase().endsWith(".pdf")) {
    res.status(400).json({ error: "Only PDF files are supported" });
    return;
  }

  const uploadDir = path.join(UPLOAD_ROOT, spaceId);
  await mkdir(uploadDir, { recursive: true });

  const safeName = path.basename(file.originalname).replace(/[^\w.\- ]/g, "_");
  const fileName = `${Date.now()}-${safeName}`;
  await writeFile(path.join(uploadDir, fileName), file.buffer);

  const document = await prisma.document.create({
    data: {
      name: file.originalname,
      filePath: `uploads/${spaceId}/${fileName}`,
      textContent: "",
      parseStatus: "pending",
      spaceId,
    },
  });

  res.status(201).json({
    id: document.id,
    name: document.name,
    parseStatus: document.parseStatus,
    createdAt: document.createdAt,
  });

  // Fire-and-forget: parse → chunk → embed in the background (status is polled by the UI)
  void ingestDocument(document.id, file.buffer, file.originalname);
});

// GET single document status
documentsRouter.get("/:docId/status", async (req: Request<DocParams>, res) => {
  const document = await prisma.document.findFirst({
    where: { id: req.params.docId, spaceId: req.params.id },
    select: { id: true, parseStatus: true, parseError: true },
  });
  if (!document) {
    res.status(404).json({ error: "Document not found" });
    return;
  }
  res.json(document);
});

// GET chunks for a document (view parsed content)
documentsRouter.get("/:docId/chunks", async (req: Request<DocParams>, res) => {
  const document = await prisma.document.findFirst({
    where: { id: req.params.docId, spaceId: req.params.id },
    select: { id: true },
  });
  if (!document) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  const chunks = await prisma.chunk.findMany({
    where: { documentId: req.params.docId },
    orderBy: [{ pageNumber: "asc" }, { createdAt: "asc" }],
    select: {
      id: true,
      pageNumber: true,
      heading: true,
      content: true,
      metadata: true,
    },
  });

  res.json(chunks);
});

// GET serve PDF file
documentsRouter.get("/:docId", async (req: Request<DocParams>, res) => {
  const document = await prisma.document.findFirst({
    where: { id: req.params.docId, spaceId: req.params.id },
  });
  if (!document) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  try {
    const buffer = await readFile(path.resolve(process.cwd(), document.filePath));
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename*=UTF-8''${encodeURIComponent(document.name)}`
    );
    res.send(buffer);
  } catch {
    res.status(404).json({ error: "File not found on disk" });
  }
});

documentsRouter.delete("/:docId", async (req: Request<DocParams>, res) => {
  const document = await prisma.document.findFirst({
    where: { id: req.params.docId, spaceId: req.params.id },
  });
  if (!document) {
    res.status(404).json({ error: "Document not found" });
    return;
  }

  try {
    await unlink(path.resolve(process.cwd(), document.filePath));
  } catch {
    // File may already be gone from disk.
  }
  await prisma.document.delete({ where: { id: document.id } });
  res.json({ success: true });
});
