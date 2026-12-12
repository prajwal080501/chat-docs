"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CreateSpaceModal from "@/components/CreateSpaceModal";
import { Icons, btnPrimary } from "@/components/ui";

interface Space {
  id: string;
  name: string;
  createdAt: string;
  _count: { documents: number; messages: number };
}

async function fetchSpaces(): Promise<Space[] | null> {
  const res = await fetch("/api/spaces");
  return res.ok ? res.json() : null;
}

const ACCENTS = [
  "from-indigo-500 to-violet-500",
  "from-sky-500 to-indigo-500",
  "from-emerald-500 to-teal-500",
  "from-amber-500 to-orange-500",
  "from-rose-500 to-pink-500",
  "from-fuchsia-500 to-purple-500",
];
const accentFor = (id: string) => ACCENTS[[...id].reduce((n, c) => n + c.charCodeAt(0), 0) % ACCENTS.length];

export default function DashboardPage() {
  const [spaces, setSpaces] = useState<Space[]>([]);
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);

  async function loadSpaces() {
    const loaded = await fetchSpaces();
    if (loaded) setSpaces(loaded);
    setLoading(false);
  }

  useEffect(() => {
    let ignore = false;
    fetchSpaces().then((loaded) => {
      if (ignore) return;
      if (loaded) setSpaces(loaded);
      setLoading(false);
    });
    return () => {
      ignore = true;
    };
  }, []);

  async function handleDelete(space: Space) {
    if (!confirm(`Delete "${space.name}" and all its documents and chats?`)) return;
    await fetch(`/api/spaces/${space.id}`, { method: "DELETE" });
    setSpaces((prev) => prev.filter((s) => s.id !== space.id));
  }

  return (
    <div className="animate-fade-in">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Your spaces</h1>
          <p className="mt-1 text-sm text-slate-500">
            A space is a private set of documents with its own chat.
          </p>
        </div>
        <button onClick={() => setShowModal(true)} className={btnPrimary}>
          <Icons.Plus className="h-4 w-4" /> New space
        </button>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="rounded-2xl border border-slate-200/70 bg-white p-5">
              <div className="skeleton mb-4 h-10 w-10 rounded-xl" />
              <div className="skeleton mb-3 h-4 w-2/3" />
              <div className="skeleton h-3 w-1/2" />
            </div>
          ))}
        </div>
      ) : spaces.length === 0 ? (
        <div className="flex animate-slide-up flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-16 text-center">
          <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
            <Icons.Layers className="h-7 w-7" />
          </span>
          <h2 className="font-semibold text-slate-900">No spaces yet</h2>
          <p className="mb-6 mt-1 max-w-sm text-sm text-slate-500">
            Create a space, upload a few PDFs, and ask questions. Every answer links back to the page it came from.
          </p>
          <button onClick={() => setShowModal(true)} className={btnPrimary}>
            <Icons.Plus className="h-4 w-4" /> Create your first space
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {spaces.map((space, i) => (
            <Link
              key={space.id}
              href={`/space/${space.id}`}
              style={{ animationDelay: `${i * 40}ms` }}
              className="group relative animate-slide-up rounded-2xl border border-slate-200/70 bg-white p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-lg hover:shadow-indigo-500/5"
            >
              <span
                className={`mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm ${accentFor(space.id)}`}
              >
                <Icons.Layers className="h-5 w-5" />
              </span>
              <h2 className="truncate pr-8 font-semibold text-slate-900">{space.name}</h2>
              <div className="mt-2 flex items-center gap-3 text-xs text-slate-500">
                <span className="inline-flex items-center gap-1">
                  <Icons.File className="h-3.5 w-3.5" />
                  {space._count.documents} {space._count.documents === 1 ? "document" : "documents"}
                </span>
                <span className="inline-flex items-center gap-1">
                  <Icons.Chat className="h-3.5 w-3.5" />
                  {space._count.messages} messages
                </span>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Created {new Date(space.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}
              </p>
              <button
                onClick={(e) => {
                  e.preventDefault();
                  handleDelete(space);
                }}
                className="absolute right-3 top-3 rounded-lg p-2 text-slate-400 opacity-0 transition hover:bg-red-50 hover:text-red-600 focus:opacity-100 group-hover:opacity-100"
                aria-label={`Delete ${space.name}`}
                title="Delete space"
              >
                <Icons.Trash className="h-4 w-4" />
              </button>
            </Link>
          ))}
        </div>
      )}

      {showModal && (
        <CreateSpaceModal
          onClose={() => setShowModal(false)}
          onCreated={() => {
            setShowModal(false);
            loadSpaces();
          }}
        />
      )}
    </div>
  );
}
