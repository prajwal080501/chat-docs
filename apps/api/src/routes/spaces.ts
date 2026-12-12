import { rm } from "node:fs/promises";
import path from "node:path";
import { Router, type Request, type Response, type NextFunction } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/requireAuth.js";
import { documentsRouter } from "./documents.js";
import { chatRouter } from "./chat.js";

export const spacesRouter = Router();
spacesRouter.use(requireAuth);

spacesRouter.get("/", async (req, res) => {
  const spaces = await prisma.space.findMany({
    where: { userId: req.session!.userId },
    orderBy: { createdAt: "desc" },
    include: { _count: { select: { messages: true } } },
  });

  // Count documents, not version rows: all versions of a document share a versionGroupId.
  const groups = spaces.length
    ? await prisma.document.groupBy({
        by: ["spaceId", "versionGroupId"],
        where: { spaceId: { in: spaces.map((s) => s.id) } },
      })
    : [];
  const docsPerSpace = new Map<string, number>();
  for (const g of groups) docsPerSpace.set(g.spaceId, (docsPerSpace.get(g.spaceId) ?? 0) + 1);

  res.json(
    spaces.map((s) => ({
      ...s,
      _count: { documents: docsPerSpace.get(s.id) ?? 0, messages: s._count.messages },
    }))
  );
});

spacesRouter.post("/", async (req, res) => {
  const name = typeof req.body?.name === "string" ? req.body.name.trim() : "";
  if (!name) {
    res.status(400).json({ error: "Name is required" });
    return;
  }
  const space = await prisma.space.create({
    data: { name, userId: req.session!.userId },
  });
  res.status(201).json(space);
});

/**
 * Ownership guard for every /spaces/:id/* route: the space must belong to the
 * logged-in user, otherwise respond 404 (not 403, so we don't leak existence).
 */
async function loadOwnedSpace(req: Request, res: Response, next: NextFunction) {
  const space = await prisma.space.findFirst({
    where: { id: req.params.id as string, userId: req.session!.userId },
  });
  if (!space) {
    res.status(404).json({ error: "Space not found" });
    return;
  }
  next();
}

/** Delete a space: its documents, chunks and chat cascade in the database; its files go from disk. */
spacesRouter.delete("/:id", loadOwnedSpace, async (req: Request<{ id: string }>, res) => {
  await prisma.space.delete({ where: { id: req.params.id } });
  await rm(path.resolve(process.cwd(), "uploads", req.params.id), { recursive: true, force: true });
  res.json({ success: true });
});

spacesRouter.use("/:id/documents", loadOwnedSpace, documentsRouter);
spacesRouter.use("/:id/chat", loadOwnedSpace, chatRouter);
