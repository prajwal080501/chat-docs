"use client";

import { useEffect, useState } from "react";
import { Modal, ModalHeader } from "./ui";

interface KeyValue {
  key: string;
  value: string;
  source: "field" | "table";
}

interface ChunkData {
  id: string;
  pageNumber: number | null;
  heading: string | null;
  content: string;
  metadata: { kind?: "text" | "table" | "mixed"; kv?: KeyValue[] };
}

export default function ChunkViewer({
  spaceId,
  docId,
  docName,
  onClose,
}: {
  spaceId: string;
  docId: string;
  docName: string;
  onClose: () => void;
}) {
  const [chunks, setChunks] = useState<ChunkData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/spaces/${spaceId}/documents/${docId}/chunks`)
      .then((res) => (res.ok ? res.json() : []))
      .then(setChunks)
      .finally(() => setLoading(false));
  }, [spaceId, docId]);

  return (
    <Modal onClose={onClose} className="flex h-[88vh] max-w-4xl flex-col overflow-hidden">
      <ModalHeader
        title={docName}
        subtitle={loading ? "Loading…" : `${chunks.length} chunks: exactly what search and answers can see`}
        onClose={onClose}
      />
        <div className="scroll-thin flex-1 space-y-3 overflow-y-auto bg-slate-50/60 p-4">
          {loading ? (
            [0, 1, 2].map((i) => (
              <div key={i} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="skeleton mb-3 h-4 w-1/3" />
                <div className="skeleton mb-2 h-3 w-full" />
                <div className="skeleton h-3 w-5/6" />
              </div>
            ))
          ) : chunks.length === 0 ? (
            <p className="text-slate-400 text-sm text-center py-8">No chunks found.</p>
          ) : (
            chunks.map((chunk, idx) => (
              <div
                key={chunk.id}
                style={{ animationDelay: `${Math.min(idx, 10) * 30}ms` }}
                className="animate-slide-up rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div className="flex items-center gap-3 mb-2">
                  <span className="rounded-md bg-slate-100 text-slate-500 text-xs font-mono px-2 py-0.5 rounded">
                    #{idx + 1}
                  </span>
                  {chunk.pageNumber && (
                    <span className="bg-indigo-50 text-indigo-700 text-xs px-2 py-0.5 rounded">
                      Page {chunk.pageNumber}
                    </span>
                  )}
                  {chunk.metadata?.kind && chunk.metadata.kind !== "text" && (
                    <span className="bg-purple-50 text-purple-700 text-xs px-2 py-0.5 rounded">
                      {chunk.metadata.kind === "table" ? "Table" : "Text + table"}
                    </span>
                  )}
                  {chunk.heading && (
                    <span className="text-sm font-medium text-slate-900 truncate">
                      {chunk.heading}
                    </span>
                  )}
                </div>

                {chunk.metadata?.kv && chunk.metadata.kv.length > 0 && (
                  <dl className="mb-3 grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1 rounded bg-yellow-50 p-2 text-xs">
                    {chunk.metadata.kv.map((kv, i) => (
                      <div key={`${kv.key}-${i}`} className="contents">
                        <dt className="font-medium text-yellow-800 break-words">{kv.key}</dt>
                        <dd className="text-yellow-900 break-words">{kv.value}</dd>
                      </div>
                    ))}
                  </dl>
                )}

                <pre className="text-sm text-slate-700 whitespace-pre-wrap font-sans leading-relaxed">
                  {chunk.content}
                </pre>
              </div>
            ))
          )}
        </div>
    </Modal>
  );
}
