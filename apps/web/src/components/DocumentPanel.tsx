"use client";

import { useEffect, useState, useRef, useCallback } from "react";

interface Doc {
  id: string;
  name: string;
  parseStatus: string;
  createdAt: string;
  _count?: { chunks: number };
}

export default function DocumentPanel({
  spaceId,
  onViewDoc,
  onViewChunks,
}: {
  spaceId: string;
  onViewDoc: (doc: { id: string; name: string }) => void;
  onViewChunks: (doc: { id: string; name: string }) => void;
}) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDocs = useCallback(async () => {
    const res = await fetch(`/api/spaces/${spaceId}/documents`);
    if (res.ok) setDocs(await res.json());
  }, [spaceId]);

  useEffect(() => { loadDocs(); }, [loadDocs]);

  // Poll while any doc is still processing
  useEffect(() => {
    const hasProcessing = docs.some(
      (d) => d.parseStatus === "pending" || d.parseStatus === "parsing" || d.parseStatus === "chunking"
    );
    if (!hasProcessing) return;

    const interval = setInterval(loadDocs, 3000);
    return () => clearInterval(interval);
  }, [docs, loadDocs]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploading(true);
    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch(`/api/spaces/${spaceId}/documents`, {
        method: "POST",
        body: formData,
      });

      if (res.ok) {
        await loadDocs();
      } else {
        const data = await res.json();
        alert(data.error || "Upload failed");
      }
    } catch {
      alert("Upload failed");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleDelete(docId: string) {
    if (!confirm("Delete this document and all its chunks?")) return;
    await fetch(`/api/spaces/${spaceId}/documents/${docId}`, { method: "DELETE" });
    setDocs((prev) => prev.filter((d) => d.id !== docId));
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
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {docs.length === 0 ? (
          <p className="text-gray-400 text-sm text-center py-8">
            No documents yet. Upload a PDF to get started.
          </p>
        ) : (
          <ul className="space-y-2">
            {docs.map((doc) => (
              <li
                key={doc.id}
                className="p-3 rounded-md hover:bg-gray-50 group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <button
                      onClick={() => onViewDoc({ id: doc.id, name: doc.name })}
                      className="text-sm text-gray-900 hover:text-blue-600 truncate text-left"
                      title={doc.name}
                    >
                      {doc.name}
                    </button>
                    <ParseStatusBadge status={doc.parseStatus} />
                  </div>
                  <button
                    onClick={() => handleDelete(doc.id)}
                    className="text-xs text-red-400 hover:text-red-600 opacity-0 group-hover:opacity-100 ml-2 shrink-0"
                  >
                    Delete
                  </button>
                </div>
                {doc.parseStatus === "done" && doc._count && doc._count.chunks > 0 && (
                  <div className="mt-1.5 flex items-center gap-2">
                    <span className="text-xs text-gray-400">{doc._count.chunks} chunks</span>
                    <button
                      onClick={() => onViewChunks({ id: doc.id, name: doc.name })}
                      className="text-xs text-blue-500 hover:text-blue-700"
                    >
                      View parsed content
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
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
