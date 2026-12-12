"use client";

import { useEffect, useImperativeHandle, useState, useRef, type Ref } from "react";

interface Citation {
  sourceId: string;
  chunkId: string;
  documentId: string;
  docName: string;
  page: number | null;
  snippet: string;
  /** From chat history: whether the cited version is still the one in use. */
  status?: "current" | "outdated" | "deleted";
  version?: number | null;
  currentVersion?: number | null;
}

interface Message {
  id: string;
  role: string;
  content: string;
  citations?: Citation[];
  /** Some cited sources were replaced by a newer version or deleted since this answer. */
  sourcesChanged?: boolean;
  /** Removed because a document it was based on was deleted. */
  redacted?: boolean;
  createdAt: string;
}

async function fetchMessages(spaceId: string): Promise<Message[] | null> {
  const res = await fetch(`/api/spaces/${spaceId}/chat`);
  if (!res.ok) return null;
  const data: Record<string, unknown>[] = await res.json();
  return data.map((m) => ({ ...m, citations: parseCitations(m.citations) }) as Message);
}

export type OpenSource = (doc: { id: string; name: string; page: number | null }) => void;

/** Lets the documents panel send a suggested question. */
export interface ChatHandle {
  ask: (question: string) => void;
}

export default function ChatPanel({
  spaceId,
  onOpenSource,
  ref,
}: {
  spaceId: string;
  onOpenSource: OpenSource;
  ref?: Ref<ChatHandle>;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let ignore = false;
    fetchMessages(spaceId).then((loaded) => {
      if (!ignore && loaded) setMessages(loaded);
    });
    return () => {
      ignore = true;
    };
  }, [spaceId]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, streamingText]);

  function handleSend(e: React.FormEvent) {
    e.preventDefault();
    void sendMessage(input);
  }

  async function sendMessage(text: string) {
    if (!text.trim() || sending) return;

    const userMessage = text.trim();
    setInput("");
    setSending(true);
    setStreamingText("");

    // Optimistically add user message
    const tempId = `temp-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tempId, role: "user", content: userMessage, createdAt: new Date().toISOString() },
    ]);

    try {
      const res = await fetch(`/api/spaces/${spaceId}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: userMessage }),
      });

      if (!res.ok || !res.body) {
        throw new Error("Stream failed");
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let accumulated = "";
      let sourcesData: Citation[] = [];

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // SSE messages are separated by double newlines
        let boundary: number;
        while ((boundary = buffer.indexOf("\n\n")) !== -1) {
          const block = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);

          let eventType = "";
          let dataStr = "";

          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) eventType = line.slice(7);
            else if (line.startsWith("data: ")) dataStr = line.slice(6);
          }

          if (!eventType || !dataStr) continue;

          const data = JSON.parse(dataStr);

          if (eventType === "token") {
            accumulated += data.text;
            setStreamingText(accumulated);
          } else if (eventType === "sources") {
            sourcesData = data.map((s: Record<string, unknown>) => ({
              sourceId: s.id,
              chunkId: s.chunkId,
              documentId: s.documentId,
              docName: s.docName,
              page: s.page,
              snippet: "",
            }));
          } else if (eventType === "done") {
            const finalCitations = data.citations || sourcesData;
            setMessages((prev) => [
              ...prev,
              {
                id: data.id || `msg-${Date.now()}`,
                role: "assistant",
                content: accumulated,
                citations: finalCitations,
                createdAt: new Date().toISOString(),
              },
            ]);
            setStreamingText("");
          } else if (eventType === "error") {
            setMessages((prev) => [
              ...prev,
              {
                id: `error-${Date.now()}`,
                role: "assistant",
                content: data.message || "Something went wrong.",
                createdAt: new Date().toISOString(),
              },
            ]);
            setStreamingText("");
          }
        }
      }
    } catch {
      setStreamingText("");
      setMessages((prev) => [
        ...prev,
        {
          id: `error-${Date.now()}`,
          role: "assistant",
          content: "Sorry, something went wrong. Please try again.",
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  }

  useImperativeHandle(ref, () => ({ ask: (question: string) => void sendMessage(question) }));

  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 flex flex-col h-full">
      <div className="p-4 border-b border-gray-200">
        <h2 className="font-semibold text-gray-900">Chat</h2>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && !streamingText && (
          <p className="text-gray-400 text-sm text-center py-8">
            Upload documents and start asking questions!
          </p>
        )}
        {messages.map((msg) => (
          <div key={msg.id} className={`flex ${msg.role === "user" ? "justify-end" : "justify-start"}`}>
            <div className="max-w-[80%]">
              <div
                className={`rounded-lg px-4 py-2.5 text-sm whitespace-pre-wrap ${
                  msg.role === "user"
                    ? "bg-blue-600 text-white"
                    : msg.redacted
                      ? "bg-gray-50 text-gray-400 italic border border-dashed border-gray-200"
                      : "bg-gray-100 text-gray-900"
                }`}
              >
                {msg.role === "assistant" ? (
                  <CitedContent
                    text={msg.content}
                    citations={msg.citations ?? []}
                    onOpenSource={onOpenSource}
                  />
                ) : (
                  msg.content
                )}
              </div>
              {msg.role === "assistant" && msg.citations && msg.citations.length > 0 && (
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {msg.citations.map((c) => (
                    <CitationBadge key={c.sourceId} citation={c} onOpenSource={onOpenSource} />
                  ))}
                </div>
              )}
              {msg.role === "assistant" && msg.sourcesChanged && (
                <p className="mt-1 text-xs text-amber-700">
                  Some sources of this answer have since been replaced or deleted. Ask again for an
                  answer from the current documents.
                </p>
              )}
            </div>
          </div>
        ))}
        {streamingText && (
          <div className="flex justify-start">
            <div className="max-w-[80%] bg-gray-100 text-gray-900 rounded-lg px-4 py-2.5 text-sm whitespace-pre-wrap">
              <CitedContent text={streamingText} citations={[]} onOpenSource={onOpenSource} />
              <span className="inline-block w-1.5 h-4 bg-gray-400 animate-pulse ml-0.5 align-text-bottom" />
            </div>
          </div>
        )}
        {sending && !streamingText && (
          <div className="flex justify-start">
            <div className="bg-gray-100 text-gray-500 rounded-lg px-4 py-2.5 text-sm">
              Thinking...
            </div>
          </div>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSend} className="p-4 border-t border-gray-200">
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask a question about your documents..."
            disabled={sending}
            className="flex-1 px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="bg-blue-600 text-white px-4 py-2 rounded-md hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed font-medium text-sm"
          >
            Send
          </button>
        </div>
      </form>
    </div>
  );
}

/** Render text with [S1], [S2] styled as inline citation badges. */
function CitedContent({
  text,
  citations,
  onOpenSource,
}: {
  text: string;
  citations: Citation[];
  onOpenSource: OpenSource;
}) {
  const parts = text.split(/(\[S\d+\])/g);
  return (
    <>
      {parts.map((part, i) => {
        const match = part.match(/^\[S(\d+)\]$/);
        if (match) {
          const c = citations.find((x) => x.sourceId === `S${match[1]}`);
          const openable = c && c.status !== "deleted";
          return (
            <button
              key={i}
              type="button"
              disabled={!openable}
              onClick={() => c && openCitation(c, onOpenSource)}
              title={c ? `${c.docName}${c.page ? ` — Page ${c.page}` : ""}` : undefined}
              className="inline-flex items-center bg-blue-100 text-blue-700 text-[10px] font-semibold px-1 py-0 rounded mx-0.5 align-baseline enabled:hover:bg-blue-200 enabled:cursor-pointer disabled:cursor-default not-italic"
            >
              S{match[1]}
            </button>
          );
        }
        return <span key={i}>{part}</span>;
      })}
    </>
  );
}

function openCitation(c: Citation, onOpenSource: OpenSource) {
  const name =
    c.status === "outdated" && c.version ? `${c.docName} (v${c.version}, replaced)` : c.docName;
  onOpenSource({ id: c.documentId, name, page: c.page });
}

function CitationBadge({
  citation: c,
  onOpenSource,
}: {
  citation: Citation;
  onOpenSource: OpenSource;
}) {
  const location = `${c.docName}${c.page ? ` — Page ${c.page}` : ""}`;

  if (c.status === "deleted") {
    return (
      <span
        className="inline-flex items-center gap-1 bg-gray-100 text-gray-500 text-xs px-2 py-0.5 rounded cursor-default line-through"
        title="This source document has been deleted."
      >
        [{c.sourceId}] {c.docName}
      </span>
    );
  }

  if (c.status === "outdated") {
    const replacedBy = c.currentVersion ? ` by v${c.currentVersion}` : "";
    return (
      <button
        type="button"
        onClick={() => openCitation(c, onOpenSource)}
        className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 text-xs px-2 py-0.5 rounded cursor-pointer hover:bg-amber-100"
        title={`${location}\nFrom version ${c.version ?? "?"}, which has since been replaced${replacedBy}.\n${c.snippet}\n\nClick to open the old version.`}
      >
        [{c.sourceId}] {c.docName}
        {c.page ? ` p.${c.page}` : ""}
        <span className="font-medium">
          · v{c.version ?? "?"} replaced{replacedBy}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openCitation(c, onOpenSource)}
      className="inline-flex items-center gap-1 bg-blue-50 text-blue-700 text-xs px-2 py-0.5 rounded cursor-pointer hover:bg-blue-100"
      title={`${location}\n${c.snippet}\n\nClick to open${c.page ? ` at page ${c.page}` : ""}.`}
    >
      [{c.sourceId}] {c.docName}
      {c.page ? ` p.${c.page}` : ""}
    </button>
  );
}

function parseCitations(raw: unknown): Citation[] {
  if (!raw) return [];
  try {
    const arr = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}
