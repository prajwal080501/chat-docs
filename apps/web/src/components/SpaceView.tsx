"use client";

import { use, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Icons, panelClass } from "./ui";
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
  const [spaceName, setSpaceName] = useState<string | null>(null);

  useEffect(() => {
    let ignore = false;
    fetch("/api/spaces")
      .then((r) => (r.ok ? r.json() : []))
      .then((spaces: { id: string; name: string }[]) => {
        if (!ignore) setSpaceName(spaces.find((s) => s.id === spaceId)?.name ?? null);
      });
    return () => {
      ignore = true;
    };
  }, [spaceId]);
  const [viewingChunks, setViewingChunks] = useState<{ id: string; name: string } | null>(null);

  return (
    <div className="flex flex-col gap-4 animate-fade-in lg:h-[calc(100vh-6.5rem)]">
      <SpaceHeader name={spaceName} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
      <div className="flex h-[26rem] flex-col lg:h-auto lg:min-h-0 lg:w-2/5">
        <DocumentPanel
          spaceId={spaceId}
          onViewDoc={setViewingDoc}
          onViewChunks={setViewingChunks}
          onAsk={(q) => chat.current?.ask(q)}
        />
      </div>
      <div className="flex h-[38rem] flex-col lg:h-auto lg:min-h-0 lg:w-3/5">
        <ChatPanel ref={chat} spaceId={spaceId} onOpenSource={setViewingDoc} />
      </div>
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

function SpaceHeader({ name }: { name: string | null }) {
  return (
    <div className="flex shrink-0 items-center gap-3">
      <Link
        href="/dashboard"
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:border-indigo-200 hover:text-indigo-600"
        title="All spaces"
        aria-label="Back to all spaces"
      >
        <Icons.ArrowLeft className="h-4 w-4" />
      </Link>
      {name ? (
        <h1 className="animate-fade-in truncate text-lg font-semibold tracking-tight text-slate-900">{name}</h1>
      ) : (
        <div className="skeleton h-5 w-40" />
      )}
    </div>
  );
}

function PanelSkeleton({ title }: { title: string }) {
  return (
    <div className={panelClass}>
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="font-semibold text-slate-900">{title}</h2>
      </div>
      <div className="flex-1 space-y-3 p-5">
        <div className="skeleton h-4 w-3/4" />
        <div className="skeleton h-4 w-1/2" />
        <div className="skeleton h-4 w-2/3" />
      </div>
    </div>
  );
}

export function SpaceViewSkeleton() {
  return (
    <div className="flex flex-col gap-4 lg:h-[calc(100vh-6.5rem)]">
      <SpaceHeader name={null} />
      <div className="flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <div className="flex flex-col lg:w-2/5">
          <PanelSkeleton title="Documents" />
        </div>
        <div className="flex flex-col lg:w-3/5">
          <PanelSkeleton title="Chat" />
        </div>
      </div>
    </div>
  );
}
