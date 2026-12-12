"use client";

import { useEffect, useState } from "react";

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
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white rounded-lg shadow-lg w-full max-w-4xl h-[85vh] flex flex-col">
        <div className="flex justify-between items-center p-4 border-b border-gray-200">
          <div>
            <h3 className="font-semibold text-gray-900 truncate">{docName}</h3>
            <p className="text-xs text-gray-500">{chunks.length} chunks</p>
          </div>
          <button
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-xl leading-none"
          >
            &times;
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {loading ? (
            <p className="text-gray-400 text-sm text-center py-8">Loading chunks...</p>
          ) : chunks.length === 0 ? (
            <p className="text-gray-400 text-sm text-center py-8">No chunks found.</p>
          ) : (
            chunks.map((chunk, idx) => (
              <div
                key={chunk.id}
                className="border border-gray-200 rounded-lg p-4"
              >
                <div className="flex items-center gap-3 mb-2">
                  <span className="bg-gray-100 text-gray-600 text-xs font-mono px-2 py-0.5 rounded">
                    #{idx + 1}
                  </span>
                  {chunk.pageNumber && (
                    <span className="bg-blue-50 text-blue-700 text-xs px-2 py-0.5 rounded">
                      Page {chunk.pageNumber}
                    </span>
                  )}
                  {chunk.metadata?.kind && chunk.metadata.kind !== "text" && (
                    <span className="bg-purple-50 text-purple-700 text-xs px-2 py-0.5 rounded">
                      {chunk.metadata.kind === "table" ? "Table" : "Text + table"}
                    </span>
                  )}
                  {chunk.heading && (
                    <span className="text-sm font-medium text-gray-900 truncate">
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

                <pre className="text-sm text-gray-700 whitespace-pre-wrap font-sans leading-relaxed">
                  {chunk.content}
                </pre>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
