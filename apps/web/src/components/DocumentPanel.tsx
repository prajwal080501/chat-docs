"use client";

import { useEffect, useState, useRef, useCallback } from "react";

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
  const [notice, setNotice] = useState<string | null>(null);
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
        setNotice(data.error || "Upload failed");
        return;
      }
      if (data.unchanged) {
        setNotice(`"${file.name}" is identical to version ${data.version} of "${data.name}", so it was not uploaded again.`);
      } else if (data.version > 1) {
        setNotice(
          `Uploaded as version ${data.version}. The current version keeps answering until the new one is ready.`
        );
      }
      await loadDocs();
      if (historyFor) await loadHistory(historyFor);
    } catch {
      setNotice("Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) upload(file);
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
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 flex flex-col h-full">
      <div className="p-4 border-b border-gray-200 flex justify-between items-center">
        <h2 className="font-semibold text-gray-900">Documents</h2>
        <label className="bg-blue-600 text-white px-3 py-1.5 rounded-md hover:bg-blue-700 text-sm font-medium cursor-pointer">
          {uploading ? "Uploading..." : "+ Upload PDF"}
          <input
            ref={fileRef}
            type="file"
            accept=".pdf"
            onChange={handleUpload}
            disabled={uploading}
            className="hidden"
          />
        </label>
        <input
          ref={versionFileRef}
          type="file"
          accept=".pdf"
          onChange={handleNewVersion}
          disabled={uploading}
          className="hidden"
        />
      </div>

      {notice && (
        <div className="mx-4 mt-3 flex items-start justify-between gap-2 rounded-md bg-blue-50 px-3 py-2 text-xs text-blue-800">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-blue-500 hover:text-blue-700" aria-label="Dismiss">
            &times;
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto p-4">
        {docs.length === 0 ? (
          <p className="text-gray-400 text-sm text-center py-8">
            No documents yet. Upload a PDF to get started.
          </p>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc) => (
              <li key={doc.groupId} className="p-3 rounded-md hover:bg-gray-50 group">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <button
                      onClick={() => onViewDoc({ id: doc.id, name: doc.name })}
                      className="text-sm text-gray-900 hover:text-blue-600 truncate text-left"
                      title={doc.name}
                    >
                      {doc.name}
                    </button>
                    {doc.versionCount > 1 && (
                      <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-xs font-medium text-gray-600">
                        v{doc.version}
                      </span>
                    )}
                    <ParseStatusBadge status={doc.parseStatus} />
                  </div>
                  <div className="ml-2 flex shrink-0 gap-3 opacity-0 group-hover:opacity-100 focus-within:opacity-100">
                    <button
                      onClick={() => chooseNewVersion(doc)}
                      disabled={uploading}
                      className="text-xs text-blue-500 hover:text-blue-700 disabled:opacity-50"
                    >
                      New version
                    </button>
                    <button onClick={() => handleDelete(doc)} className="text-xs text-red-400 hover:text-red-600">
                      Delete
                    </button>
                  </div>
                </div>

                {doc.pending && (
                  <p
                    className={`mt-1.5 text-xs ${
                      doc.pending.parseStatus === "failed" ? "text-red-600" : "text-blue-700"
                    }`}
                  >
                    {doc.pending.parseStatus === "failed"
                      ? `Version ${doc.pending.version} failed to process${
                          doc.pending.parseError ? `: ${doc.pending.parseError}` : ""
                        }. Version ${doc.version} is still in use.`
                      : `Processing version ${doc.pending.version}… answers come from version ${doc.version} until it is ready.`}
                  </p>
                )}

                {doc.parseStatus === "done" && doc.summary && (
                  <div className="mt-2">
                    <p className="text-xs leading-relaxed text-gray-600">{doc.summary}</p>
                    {doc.suggestedQuestions.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {doc.suggestedQuestions.map((q) => (
                          <button
                            key={q}
                            onClick={() => onAsk(q)}
                            className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-left text-xs text-blue-700 hover:bg-blue-50"
                            title="Ask this in the chat"
                          >
                            {q}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {doc.parseStatus === "failed" && doc.parseError && (
                  <p className="mt-1.5 text-xs text-red-600">{doc.parseError}</p>
                )}

                <div className="mt-1.5 flex items-center gap-2">
                  {doc.parseStatus === "done" && doc._count && doc._count.chunks > 0 && (
                    <>
                      <span className="text-xs text-gray-400">{doc._count.chunks} chunks</span>
                      <button
                        onClick={() => onViewChunks({ id: doc.id, name: doc.name })}
                        className="text-xs text-blue-500 hover:text-blue-700"
                      >
                        View parsed content
                      </button>
                    </>
                  )}
                  {doc.versionCount > 1 && (
                    <button onClick={() => toggleHistory(doc)} className="text-xs text-gray-500 hover:text-gray-700">
                      {historyFor === doc.id ? "Hide history" : `History (${doc.versionCount})`}
                    </button>
                  )}
                </div>

                {historyFor === doc.id && (
                  <ul className="mt-2 space-y-1 border-l-2 border-gray-100 pl-3">
                    {history.map((v) => (
                      <li key={v.id} className="flex items-center gap-2 text-xs text-gray-600">
                        <span className="font-medium">v{v.version}</span>
                        <span className="truncate" title={v.name}>{v.name}</span>
                        <span className="shrink-0 text-gray-400">{new Date(v.createdAt).toLocaleDateString()}</span>
                        <VersionState row={v} />
                        <button
                          onClick={() => onViewDoc({ id: v.id, name: `${v.name} (v${v.version})` })}
                          className="ml-auto shrink-0 text-blue-500 hover:text-blue-700"
                        >
                          View PDF
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function VersionState({ row }: { row: VersionRow }) {
  if (row.active) return <span className="shrink-0 rounded bg-green-100 px-1.5 text-green-800">In use</span>;
  if (row.parseStatus === "failed") return <span className="shrink-0 rounded bg-red-100 px-1.5 text-red-800">Failed</span>;
  if (PROCESSING.has(row.parseStatus)) return <span className="shrink-0 rounded bg-blue-100 px-1.5 text-blue-800">Processing</span>;
  return <span className="shrink-0 rounded bg-gray-100 px-1.5 text-gray-600">Replaced</span>;
}

function ParseStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "pending":
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-yellow-100 text-yellow-800">
          Queued
        </span>
      );
    case "parsing":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-blue-100 text-blue-800">
          <Spinner /> Parsing
        </span>
      );
    case "chunking":
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium bg-purple-100 text-purple-800">
          <Spinner /> Chunking
        </span>
      );
    case "done":
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-green-100 text-green-800">
          Ready
        </span>
      );
    case "failed":
      return (
        <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-red-100 text-red-800">
          Failed
        </span>
      );
    default:
      return null;
  }
}

function Spinner() {
  return <span className="animate-spin h-3 w-3 border-2 border-current border-t-transparent rounded-full" />;
}
