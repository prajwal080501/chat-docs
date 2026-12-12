"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { Icons, Spinner, btnPrimary, panelClass } from "./ui";

interface PendingVersion {
  id: string;
  name: string;
  version: number;
  parseStatus: string;
  parseError: string | null;
}

interface Doc {
  id: string;
  groupId: string;
  name: string;
  version: number;
  versionCount: number;
  parseStatus: string;
  parseError: string | null;
  createdAt: string;
  _count?: { chunks: number };
  /** Written at ingestion: what the document is, and questions it can answer. */
  summary: string | null;
  suggestedQuestions: string[];
  pending: PendingVersion | null;
}

interface VersionRow {
  id: string;
  name: string;
  version: number;
  parseStatus: string;
  parseError: string | null;
  createdAt: string;
  active: boolean;
}

const PROCESSING = new Set(["pending", "parsing", "chunking"]);

async function fetchDocs(spaceId: string): Promise<Doc[] | null> {
  const res = await fetch(`/api/spaces/${spaceId}/documents`);
  return res.ok ? res.json() : null;
}

export default function DocumentPanel({
  spaceId,
  onViewDoc,
  onViewChunks,
  onAsk,
}: {
  spaceId: string;
  onViewDoc: (doc: { id: string; name: string }) => void;
  onViewChunks: (doc: { id: string; name: string }) => void;
  onAsk: (question: string) => void;
}) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<{ text: string; tone: "info" | "error" } | null>(null);
  const [dragging, setDragging] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const dragDepth = useRef(0);
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [history, setHistory] = useState<VersionRow[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);
  const versionFileRef = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<Doc | null>(null);

  const loadDocs = useCallback(async () => {
    const loaded = await fetchDocs(spaceId);
    if (loaded) setDocs(loaded);
  }, [spaceId]);

  useEffect(() => {
    let ignore = false;
    fetchDocs(spaceId).then((loaded) => {
      if (!ignore && loaded) setDocs(loaded);
    });
    return () => {
      ignore = true;
    };
  }, [spaceId]);

  // Poll while any document or pending new version is still processing
  useEffect(() => {
    const hasProcessing = docs.some(
      (d) => PROCESSING.has(d.parseStatus) || (d.pending && PROCESSING.has(d.pending.parseStatus))
    );
    if (!hasProcessing) return;

    const interval = setInterval(loadDocs, 3000);
    return () => clearInterval(interval);
  }, [docs, loadDocs]);

  async function upload(file: File, replaces?: Doc) {
    setUploading(true);
    setNotice(null);
    const formData = new FormData();
    formData.append("file", file);
    if (replaces) formData.append("replaces", replaces.id);

    try {
      const res = await fetch(`/api/spaces/${spaceId}/documents`, { method: "POST", body: formData });
      const data = await res.json();
      if (!res.ok) {
        setNotice({ text: data.error || "Upload failed", tone: "error" });
        return;
      }
      if (data.unchanged) {
        setNotice({
          text: `"${file.name}" is identical to version ${data.version} of "${data.name}", so it was not uploaded again.`,
          tone: "info",
        });
      } else if (data.version > 1) {
        setNotice({
          text: `Uploaded as version ${data.version}. The current version keeps answering until the new one is ready.`,
          tone: "info",
        });
      }
      await loadDocs();
      if (historyFor) await loadHistory(historyFor);
    } catch {
      setNotice({ text: "Upload failed", tone: "error" });
    } finally {
      setUploading(false);
    }
  }

  async function uploadMany(files: File[]) {
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length < files.length) {
      setNotice({ text: "Only PDF files are supported; other files were skipped.", tone: "error" });
    }
    for (const file of pdfs) await upload(file);
  }

  function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = [...(e.target.files ?? [])];
    e.target.value = "";
    void uploadMany(files);
  }

  // Drag and drop anywhere on the panel. A depth counter avoids flicker when moving over children.
  function onDragEnter(e: React.DragEvent) {
    if (!e.dataTransfer.types.includes("Files")) return;
    e.preventDefault();
    dragDepth.current++;
    setDragging(true);
  }
  function onDragLeave() {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  }
  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    if (!uploading) void uploadMany([...e.dataTransfer.files]);
  }

  function toggleSummary(groupId: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(groupId)) next.delete(groupId);
      else next.add(groupId);
      return next;
    });
  }

  function handleNewVersion(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file && replaceTarget.current) upload(file, replaceTarget.current);
  }

  function chooseNewVersion(doc: Doc) {
    replaceTarget.current = doc;
    versionFileRef.current?.click();
  }

  async function loadHistory(docId: string) {
    const res = await fetch(`/api/spaces/${spaceId}/documents/${docId}/versions`);
    if (res.ok) setHistory(await res.json());
  }

  async function toggleHistory(doc: Doc) {
    if (historyFor === doc.id) {
      setHistoryFor(null);
      return;
    }
    setHistoryFor(doc.id);
    setHistory([]);
    await loadHistory(doc.id);
  }

  async function handleDelete(doc: Doc) {
    const what = doc.versionCount > 1 ? `all ${doc.versionCount} versions of "${doc.name}"` : `"${doc.name}"`;
    if (!confirm(`Delete ${what}? This removes the files and everything extracted from them.`)) return;
    await fetch(`/api/spaces/${spaceId}/documents/${doc.id}`, { method: "DELETE" });
    setDocs((prev) => prev.filter((d) => d.groupId !== doc.groupId));
    if (historyFor === doc.id) setHistoryFor(null);
  }

  return (
    <div
      className={`${panelClass} relative`}
      onDragEnter={onDragEnter}
      onDragOver={(e) => e.dataTransfer.types.includes("Files") && e.preventDefault()}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div>
          <h2 className="font-semibold text-slate-900">Documents</h2>
          <p className="text-xs text-slate-500">
            {docs.length === 0 ? "PDFs only" : `${docs.length} ${docs.length === 1 ? "document" : "documents"}`}
          </p>
        </div>
        <label className={`${btnPrimary} cursor-pointer px-3 py-1.5 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
          {uploading ? <Spinner className="h-4 w-4" /> : <Icons.Upload className="h-4 w-4" />}
          {uploading ? "Uploading…" : "Upload PDF"}
          <input
            ref={fileRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            onChange={handleUpload}
            disabled={uploading}
            className="hidden"
          />
        </label>
        <input
          ref={versionFileRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={handleNewVersion}
          disabled={uploading}
          className="hidden"
        />
      </div>

      {notice && (
        <div
          className={`mx-4 mt-3 flex animate-slide-up items-start justify-between gap-2 rounded-xl px-3 py-2.5 text-xs ${
            notice.tone === "error"
              ? "border border-red-100 bg-red-50 text-red-700"
              : "border border-indigo-100 bg-indigo-50 text-indigo-800"
          }`}
          role="status"
        >
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} className="opacity-60 transition hover:opacity-100" aria-label="Dismiss">
            <Icons.Close className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <div className="scroll-thin flex-1 overflow-y-auto p-3">
        {docs.length === 0 ? (
          <button
            onClick={() => fileRef.current?.click()}
            className="flex h-full min-h-56 w-full animate-fade-in flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 p-6 text-center transition hover:border-indigo-300 hover:bg-indigo-50/40"
          >
            <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Icons.Upload className="h-6 w-6" />
            </span>
            <span className="text-sm font-medium text-slate-800">Drop PDFs here or click to upload</span>
            <span className="mt-1 text-xs text-slate-500">
              Contracts, reports, manuals: long files and tables are fine. Up to 50 MB each.
            </span>
          </button>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc, i) => {
              const showSummary = expanded.has(doc.groupId);
              return (
                <li
                  key={doc.groupId}
                  style={{ animationDelay: `${Math.min(i, 8) * 35}ms` }}
                  className="group animate-slide-up rounded-xl border border-slate-100 bg-white p-3 transition hover:border-slate-200 hover:shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                        doc.parseStatus === "failed" ? "bg-red-50 text-red-500" : "bg-rose-50 text-rose-500"
                      }`}
                    >
                      <Icons.File className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => onViewDoc({ id: doc.id, name: doc.name })}
                          className="truncate text-left text-sm font-medium text-slate-900 transition hover:text-indigo-600"
                          title={`Open ${doc.name}`}
                        >
                          {doc.name}
                        </button>
                        {doc.versionCount > 1 && (
                          <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600">
                            v{doc.version}
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                        <ParseStatusBadge status={doc.parseStatus} />
                        {doc.parseStatus === "done" && doc._count && doc._count.chunks > 0 && (
                          <button
                            onClick={() => onViewChunks({ id: doc.id, name: doc.name })}
                            className="inline-flex items-center gap-1 transition hover:text-indigo-600"
                            title="See exactly what was extracted and indexed"
                          >
                            <Icons.Layers className="h-3.5 w-3.5" />
                            {doc._count.chunks} chunks
                          </button>
                        )}
                        {doc.versionCount > 1 && (
                          <button
                            onClick={() => toggleHistory(doc)}
                            className={`inline-flex items-center gap-1 transition hover:text-indigo-600 ${
                              historyFor === doc.id ? "text-indigo-600" : ""
                            }`}
                          >
                            <Icons.History className="h-3.5 w-3.5" />
                            {doc.versionCount} versions
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        onClick={() => chooseNewVersion(doc)}
                        disabled={uploading}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-indigo-50 hover:text-indigo-600 disabled:opacity-50"
                        title="Upload a new version"
                        aria-label={`Upload a new version of ${doc.name}`}
                      >
                        <Icons.Upload className="h-4 w-4" />
                      </button>
                      <button
                        onClick={() => handleDelete(doc)}
                        className="rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600"
                        title="Delete document"
                        aria-label={`Delete ${doc.name}`}
                      >
                        <Icons.Trash className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {doc.parseStatus !== "done" && doc.parseStatus !== "failed" && <ProgressBar status={doc.parseStatus} />}

                  {doc.pending && (
                    <p
                      className={`mt-2.5 flex animate-fade-in items-start gap-1.5 rounded-lg px-2.5 py-2 text-xs ${
                        doc.pending.parseStatus === "failed" ? "bg-red-50 text-red-700" : "bg-indigo-50 text-indigo-800"
                      }`}
                    >
                      {doc.pending.parseStatus !== "failed" && <Spinner className="mt-0.5 h-3 w-3 shrink-0" />}
                      {doc.pending.parseStatus === "failed"
                        ? `Version ${doc.pending.version} failed to process${
                            doc.pending.parseError ? `: ${doc.pending.parseError}` : ""
                          }. Version ${doc.version} is still in use.`
                        : `Processing version ${doc.pending.version}… answers come from version ${doc.version} until it is ready.`}
                    </p>
                  )}

                  {doc.parseStatus === "failed" && doc.parseError && (
                    <p className="mt-2.5 rounded-lg bg-red-50 px-2.5 py-2 text-xs text-red-700">{doc.parseError}</p>
                  )}

                  {doc.parseStatus === "done" && doc.summary && (
                    <div className="mt-2.5">
                      <button
                        onClick={() => toggleSummary(doc.groupId)}
                        className="text-left text-xs leading-relaxed text-slate-600"
                        title={showSummary ? "Show less" : "Show the full summary"}
                      >
                        <span className={showSummary ? "" : "line-clamp-2"}>{doc.summary}</span>
                      </button>
                      {doc.suggestedQuestions.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {(showSummary ? doc.suggestedQuestions : doc.suggestedQuestions.slice(0, 2)).map((q) => (
                            <button
                              key={q}
                              onClick={() => onAsk(q)}
                              className="inline-flex items-start gap-1 rounded-lg border border-indigo-100 bg-indigo-50/50 px-2 py-1 text-left text-xs text-indigo-700 transition hover:-translate-y-px hover:border-indigo-200 hover:bg-indigo-50 hover:shadow-sm active:translate-y-0"
                              title="Ask this in the chat"
                            >
                              <Icons.Sparkles className="mt-0.5 h-3 w-3 shrink-0" />
                              {q}
                            </button>
                          ))}
                          {!showSummary && doc.suggestedQuestions.length > 2 && (
                            <button
                              onClick={() => toggleSummary(doc.groupId)}
                              className="rounded-lg px-2 py-1 text-xs text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
                            >
                              +{doc.suggestedQuestions.length - 2} more
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {historyFor === doc.id && (
                    <ul className="mt-3 animate-slide-up space-y-1 rounded-lg bg-slate-50 p-2">
                      {history.length === 0 && <li className="skeleton h-6" />}
                      {history.map((v) => (
                        <li key={v.id} className="flex items-center gap-2 rounded-md px-1.5 py-1 text-xs text-slate-600 hover:bg-white">
                          <span className="w-6 font-semibold text-slate-800">v{v.version}</span>
                          <span className="min-w-0 truncate" title={v.name}>{v.name}</span>
                          <span className="shrink-0 text-slate-400">{new Date(v.createdAt).toLocaleDateString()}</span>
                          <VersionState row={v} />
                          <button
                            onClick={() => onViewDoc({ id: v.id, name: `${v.name} (v${v.version})` })}
                            className="ml-auto shrink-0 font-medium text-indigo-600 hover:text-indigo-700"
                          >
                            Open
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {dragging && (
        <div className="pointer-events-none absolute inset-2 z-10 flex animate-fade-in flex-col items-center justify-center rounded-2xl border-2 border-dashed border-indigo-400 bg-indigo-50/90 text-indigo-700 backdrop-blur-sm">
          <Icons.Upload className="mb-2 h-8 w-8 animate-bounce" />
          <p className="text-sm font-semibold">Drop to upload</p>
          <p className="text-xs text-indigo-600/80">A file with the same name becomes a new version</p>
        </div>
      )}
    </div>
  );
}

const STEPS = ["pending", "parsing", "chunking"];
const STEP_LABEL: Record<string, string> = {
  pending: "Queued",
  parsing: "Reading the PDF…",
  chunking: "Indexing for search…",
};

/** A three-step bar so a long parse visibly moves. */
function ProgressBar({ status }: { status: string }) {
  const step = Math.max(0, STEPS.indexOf(status));
  return (
    <div className="mt-2.5 animate-fade-in">
      <div className="flex gap-1">
        {STEPS.map((s, i) => (
          <div key={s} className="h-1 flex-1 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                i < step ? "w-full bg-indigo-500" : i === step ? "w-full animate-pulse bg-indigo-400" : "w-0"
              }`}
            />
          </div>
        ))}
      </div>
      <p className="mt-1 text-[11px] text-slate-500">{STEP_LABEL[status] ?? status}</p>
    </div>
  );
}

function VersionState({ row }: { row: VersionRow }) {
  const base = "shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-medium";
  if (row.active) return <span className={`${base} bg-emerald-100 text-emerald-800`}>In use</span>;
  if (row.parseStatus === "failed") return <span className={`${base} bg-red-100 text-red-800`}>Failed</span>;
  if (PROCESSING.has(row.parseStatus)) return <span className={`${base} bg-indigo-100 text-indigo-800`}>Processing</span>;
  return <span className={`${base} bg-slate-200/70 text-slate-600`}>Replaced</span>;
}

function ParseStatusBadge({ status }: { status: string }) {
  const base = "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium";
  switch (status) {
    case "pending":
      return <span className={`${base} bg-amber-50 text-amber-700`}>Queued</span>;
    case "parsing":
    case "chunking":
      return (
        <span className={`${base} bg-indigo-50 text-indigo-700`}>
          <Spinner className="h-2.5 w-2.5" /> Processing
        </span>
      );
    case "done":
      return (
        <span className={`${base} bg-emerald-50 text-emerald-700`}>
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Ready
        </span>
      );
    case "failed":
      return <span className={`${base} bg-red-50 text-red-700`}>Failed</span>;
    default:
      return null;
  }
}
