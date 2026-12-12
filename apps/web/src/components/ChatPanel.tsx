"use client";

import { Fragment, useEffect, useImperativeHandle, useState, useRef, type ReactNode, type Ref } from "react";
import { Icons, panelClass } from "./ui";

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
  const inputRef = useRef<HTMLTextAreaElement>(null);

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
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streamingText, sending]);

  // Grow the input with its content, up to a few lines.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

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
    <div className={panelClass}>
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30">
          <Icons.Chat className="h-4 w-4" />
        </span>
        <div>
          <h2 className="font-semibold text-slate-900">Chat</h2>
          <p className="text-xs text-slate-500">Answers come only from your documents, with page citations</p>
        </div>
      </div>

      <div className="scroll-thin flex-1 space-y-5 overflow-y-auto bg-gradient-to-b from-white to-slate-50/50 px-5 py-5">
        {messages.length === 0 && !streamingText && !sending && (
          <div className="flex h-full animate-fade-in flex-col items-center justify-center px-6 text-center">
            <span className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600">
              <Icons.Sparkles className="h-7 w-7" />
            </span>
            <h3 className="font-semibold text-slate-900">Ask anything about your documents</h3>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              Upload a PDF, then ask in plain language or pick a suggested question on the left. Click any
              citation to jump to the page it came from.
            </p>
          </div>
        )}

        {messages.map((msg) =>
          msg.role === "user" ? (
            <div key={msg.id} className="flex animate-slide-up justify-end">
              <div className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-gradient-to-br from-indigo-500 to-indigo-600 px-4 py-2.5 text-sm text-white shadow-sm shadow-indigo-500/20">
                {msg.content}
              </div>
            </div>
          ) : (
            <AssistantRow key={msg.id}>
              <div
                className={`rounded-2xl rounded-tl-md px-4 py-3 text-sm leading-relaxed ${
                  msg.redacted
                    ? "border border-dashed border-slate-200 bg-slate-50 italic text-slate-400"
                    : isRefusal(msg.content)
                      ? "border border-amber-100 bg-amber-50/60 text-amber-900"
                      : "border border-slate-200/70 bg-white text-slate-800 shadow-sm"
                }`}
              >
                <CitedContent text={msg.content} citations={msg.citations ?? []} onOpenSource={onOpenSource} />
              </div>
              {msg.citations && msg.citations.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {groupCitations(msg.citations).map((group) => (
                    <CitationBadge key={group.key} group={group} onOpenSource={onOpenSource} />
                  ))}
                </div>
              )}
              {msg.sourcesChanged && (
                <p className="mt-1.5 text-xs text-amber-700">
                  Some sources of this answer have since been replaced or deleted. Ask again for an answer from
                  the current documents.
                </p>
              )}
            </AssistantRow>
          )
        )}

        {streamingText && (
          <AssistantRow>
            <div className="rounded-2xl rounded-tl-md border border-slate-200/70 bg-white px-4 py-3 text-sm leading-relaxed text-slate-800 shadow-sm">
              <CitedContent text={streamingText} citations={[]} onOpenSource={onOpenSource} />
              <span className="ml-0.5 inline-block h-4 w-0.5 animate-blink bg-indigo-500 align-text-bottom" />
            </div>
          </AssistantRow>
        )}
        {sending && !streamingText && (
          <AssistantRow>
            <div className="inline-flex items-center gap-2 rounded-2xl rounded-tl-md border border-slate-200/70 bg-white px-4 py-3 text-xs text-slate-500 shadow-sm">
              <span className="flex gap-1">
                {[0, 1, 2].map((i) => (
                  <span
                    key={i}
                    className="h-1.5 w-1.5 animate-bounce-dot rounded-full bg-indigo-500"
                    style={{ animationDelay: `${i * 150}ms` }}
                  />
                ))}
              </span>
              Searching your documents…
            </div>
          </AssistantRow>
        )}
        <div ref={messagesEndRef} />
      </div>

      <form onSubmit={handleSend} className="border-t border-slate-100 bg-white p-3">
        <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-slate-50/60 p-1.5 pl-4 transition focus-within:border-indigo-300 focus-within:bg-white focus-within:ring-4 focus-within:ring-indigo-500/10">
          <textarea
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void sendMessage(input);
              }
            }}
            placeholder="Ask a question about your documents…"
            disabled={sending}
            className="max-h-40 flex-1 resize-none bg-transparent py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-b from-indigo-500 to-indigo-600 text-white shadow-sm transition hover:shadow-md active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
            aria-label="Send"
            title="Send (Enter)"
          >
            <Icons.Send className="h-4 w-4" />
          </button>
        </div>
        <p className="mt-1.5 px-2 text-[11px] text-slate-400">Enter to send · Shift + Enter for a new line</p>
      </form>
    </div>
  );
}

function AssistantRow({ children }: { children: ReactNode }) {
  return (
    <div className="flex animate-slide-up items-start gap-2.5">
      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
        <Icons.Sparkles className="h-3.5 w-3.5" />
      </span>
      <div className="min-w-0 max-w-[85%]">{children}</div>
    </div>
  );
}

const isRefusal = (text: string) =>
  /^(I couldn't find this in your documents|Not found in your documents)/.test(text.trim());

/**
 * Light formatting for answers: **bold**, bullet lines, and the [S#] markers as clickable chips.
 * Parser artifacts like <sub> are unwrapped. Everything stays plain React text (no HTML injection).
 */
function CitedContent({
  text,
  citations,
  onOpenSource,
}: {
  text: string;
  citations: Citation[];
  onOpenSource: OpenSource;
}) {
  const lines = text.replace(/<\/?(sub|sup)>/g, "").split("\n");
  return (
    <div className="space-y-1">
      {lines.map((line, li) => {
        if (!line.trim()) return <div key={li} className="h-1" />;
        const bullet = /^(\s*)[*-]\s+(.*)$/.exec(line);
        const body = bullet ? bullet[2] : line;
        const content = renderInline(body, citations, onOpenSource);
        return bullet ? (
          <div key={li} className="flex gap-2" style={{ paddingLeft: `${Math.min(bullet[1].length, 6) * 6}px` }}>
            <span className="mt-[0.6em] h-1 w-1 shrink-0 rounded-full bg-current opacity-50" />
            <div>{content}</div>
          </div>
        ) : (
          <p key={li}>{content}</p>
        );
      })}
    </div>
  );
}

function renderInline(text: string, citations: Citation[], onOpenSource: OpenSource): ReactNode[] {
  return text.split(/(\[S\d+\]|\*\*[^*]+\*\*)/g).map((part, i) => {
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
          title={c ? `${c.docName}${c.page ? `, page ${c.page}` : ""}` : undefined}
          className="mx-0.5 inline-flex -translate-y-px items-center rounded-md bg-indigo-100 px-1 align-baseline text-[10px] font-semibold not-italic text-indigo-700 transition enabled:cursor-pointer enabled:hover:bg-indigo-200 disabled:cursor-default"
        >
          {match[1]}
        </button>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={i} className="font-semibold text-slate-900">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <Fragment key={i}>{part}</Fragment>;
  });
}

interface CitationGroup {
  key: string;
  first: Citation;
  ids: string[];
}

/** One chip per document page, listing every [S#] that points at it. */
function groupCitations(citations: Citation[]): CitationGroup[] {
  const groups = new Map<string, CitationGroup>();
  for (const c of citations) {
    const key = `${c.documentId}:${c.page ?? ""}:${c.status ?? ""}`;
    const g = groups.get(key);
    if (g) g.ids.push(c.sourceId);
    else groups.set(key, { key, first: c, ids: [c.sourceId] });
  }
  return [...groups.values()];
}

function openCitation(c: Citation, onOpenSource: OpenSource) {
  const name =
    c.status === "outdated" && c.version ? `${c.docName} (v${c.version}, replaced)` : c.docName;
  onOpenSource({ id: c.documentId, name, page: c.page });
}

function CitationBadge({ group, onOpenSource }: { group: CitationGroup; onOpenSource: OpenSource }) {
  const c = group.first;
  const ids = group.ids.map((id) => id.replace(/^S/, "")).join(", ");
  const location = `${c.docName}${c.page ? `, page ${c.page}` : ""}`;
  const name = c.docName.replace(/\.pdf$/i, "");
  const base =
    "inline-flex max-w-full items-center gap-1.5 rounded-lg border px-2 py-1 text-xs transition";

  if (c.status === "deleted") {
    return (
      <span className={`${base} cursor-default border-slate-200 bg-slate-50 text-slate-400 line-through`} title="This source document has been deleted.">
        <Icons.File className="h-3.5 w-3.5 shrink-0" />
        <span className="truncate">{name}</span>
      </span>
    );
  }

  const outdated = c.status === "outdated";
  const replacedBy = c.currentVersion ? ` by v${c.currentVersion}` : "";
  return (
    <button
      type="button"
      onClick={() => openCitation(c, onOpenSource)}
      className={`${base} hover:-translate-y-px hover:shadow-sm ${
        outdated
          ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
          : "border-slate-200 bg-white text-slate-600 hover:border-indigo-200 hover:text-indigo-700"
      }`}
      title={
        outdated
          ? `${location}\nFrom version ${c.version ?? "?"}, which has since been replaced${replacedBy}.\n${c.snippet}\n\nClick to open the old version.`
          : `${location}\n${c.snippet}\n\nClick to open${c.page ? ` at page ${c.page}` : ""}.`
      }
    >
      <span className="shrink-0 rounded bg-indigo-100 px-1 text-[10px] font-semibold text-indigo-700">{ids}</span>
      <span className="max-w-[14rem] truncate">{name}</span>
      {c.page ? <span className="shrink-0 text-slate-400">p.{c.page}</span> : null}
      {outdated && (
        <span className="shrink-0 font-medium">
          · v{c.version ?? "?"} replaced{replacedBy}
        </span>
      )}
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
