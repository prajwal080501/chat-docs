"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import CreateSpaceModal from "@/components/CreateSpaceModal";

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

  async function handleDelete(id: string) {
    if (!confirm("Delete this space and all its documents?")) return;
    await fetch(`/api/spaces/${id}`, { method: "DELETE" });
    setSpaces((prev) => prev.filter((s) => s.id !== id));
  }

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Your Spaces</h1>
        <button
          onClick={() => setShowModal(true)}
          className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 font-medium text-sm"
        >
          + New Space
        </button>
      </div>

      {loading ? (
        <p className="text-gray-500">Loading...</p>
      ) : spaces.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-gray-500 mb-4">No spaces yet. Create one to get started!</p>
          <button
            onClick={() => setShowModal(true)}
            className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 font-medium text-sm"
          >
            Create your first space
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {spaces.map((space) => (
            <div key={space.id} className="bg-white rounded-lg shadow-sm border border-gray-200 p-5 hover:shadow-md transition-shadow">
              <Link href={`/space/${space.id}`} className="block">
                <h2 className="text-lg font-semibold text-gray-900 mb-2">{space.name}</h2>
                <div className="flex gap-4 text-sm text-gray-500">
                  <span>{space._count.documents} docs</span>
                  <span>{space._count.messages} messages</span>
                </div>
                <p className="text-xs text-gray-400 mt-2">
                  {new Date(space.createdAt).toLocaleDateString()}
                </p>
              </Link>
              <button
                onClick={(e) => { e.preventDefault(); handleDelete(space.id); }}
                className="mt-3 text-xs text-red-500 hover:text-red-700"
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <CreateSpaceModal
          onClose={() => setShowModal(false)}
          onCreated={() => { setShowModal(false); loadSpaces(); }}
        />
      )}
    </div>
  );
}
