"use client";

import { use, useRef, useState } from "react";
import DocumentPanel from "./DocumentPanel";
import ChatPanel, { type ChatHandle } from "./ChatPanel";
import PdfViewer from "./PdfViewer";
import ChunkViewer from "./ChunkViewer";

export default function SpaceView({ params }: { params: Promise<{ id: string }> }) {
  const { id: spaceId } = use(params);
  const [viewingDoc, setViewingDoc] = useState<{
    id: string;
    name: string;
    page?: number | null;
  } | null>(null);
  const chat = useRef<ChatHandle>(null);
  const [viewingChunks, setViewingChunks] = useState<{ id: string; name: string } | null>(null);

  return (
    <div className="flex gap-4 h-[calc(100vh-7rem)]">
      <div className="w-2/5 flex flex-col">
        <DocumentPanel
          spaceId={spaceId}
          onViewDoc={setViewingDoc}
          onViewChunks={setViewingChunks}
          onAsk={(q) => chat.current?.ask(q)}
        />
      </div>
      <div className="w-3/5 flex flex-col">
        <ChatPanel ref={chat} spaceId={spaceId} onOpenSource={setViewingDoc} />
      </div>

      {viewingDoc && (
        <PdfViewer
          spaceId={spaceId}
          docId={viewingDoc.id}
          docName={viewingDoc.name}
          page={viewingDoc.page ?? null}
          onClose={() => setViewingDoc(null)}
        />
      )}

      {viewingChunks && (
        <ChunkViewer
          spaceId={spaceId}
          docId={viewingChunks.id}
          docName={viewingChunks.name}
          onClose={() => setViewingChunks(null)}
        />
      )}
    </div>
  );
}

function PanelSkeleton({ title }: { title: string }) {
  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 flex flex-col h-full">
      <div className="p-4 border-b border-gray-200">
        <h2 className="font-semibold text-gray-900">{title}</h2>
      </div>
      <div className="flex-1 p-4 space-y-3 animate-pulse">
        <div className="h-4 bg-gray-100 rounded w-3/4" />
        <div className="h-4 bg-gray-100 rounded w-1/2" />
        <div className="h-4 bg-gray-100 rounded w-2/3" />
      </div>
    </div>
  );
}

export function SpaceViewSkeleton() {
  return (
    <div className="flex gap-4 h-[calc(100vh-7rem)]">
      <div className="w-2/5 flex flex-col">
        <PanelSkeleton title="Documents" />
      </div>
      <div className="w-3/5 flex flex-col">
        <PanelSkeleton title="Chat" />
      </div>
    </div>
  );
}
