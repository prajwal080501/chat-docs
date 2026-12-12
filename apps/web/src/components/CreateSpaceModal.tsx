"use client";

import { useState } from "react";
import { Modal, ModalHeader, Spinner, btnGhost, btnPrimary, inputClass } from "./ui";

export default function CreateSpaceModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/spaces", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to create space");
        return;
      }

      onCreated();
    } catch {
      setError("Something went wrong");
    } finally {
      setLoading(false);
    }
  }

  return (
    <Modal onClose={onClose}>
      <ModalHeader title="Create a new space" subtitle="Group related documents together." onClose={onClose} />
      <form onSubmit={handleSubmit} className="p-5">
        {error && (
          <div className="mb-4 animate-slide-up rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
            {error}
          </div>
        )}
        <label htmlFor="spaceName" className="mb-1.5 block text-sm font-medium text-slate-700">
          Space name
        </label>
        <input
          id="spaceName"
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          autoFocus
          className={inputClass}
          placeholder="e.g. Contracts 2026"
        />
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>
            Cancel
          </button>
          <button type="submit" disabled={loading || !name.trim()} className={btnPrimary}>
            {loading ? <Spinner className="h-4 w-4" /> : null}
            {loading ? "Creating…" : "Create space"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
