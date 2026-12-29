"use client";

import { useEffect, useRef } from "react";
import { Paperclip } from "lucide-react";
import { RichText } from "./rich-text";
import type { ChatMessage } from "@/server/services/live-chat";
import { cn } from "@/lib/utils";

/** A message on its way. `failed` can be sent again with the same id, so it never arrives twice. */
export type Outgoing = { clientId: string; body: string; file?: File; failed?: string };

const time = (iso: string) => {
  const d = new Date(iso);
  const clock = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return d.toDateString() === new Date().toDateString() ? clock : `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}, ${clock}`;
};
const size = (bytes: number) => (bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/** Adds what the server sent to what we have. The server repeats the last seconds, so nothing is missed. */
export function mergeMessages(have: ChatMessage[], got: ChatMessage[]) {
  const all = new Map(have.map((m) => [m.id, m]));
  for (const m of got) all.set(m.id, m);
  return [...all.values()].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

/** The conversation, for the customer and for the agent. */
export function Thread({ messages, outgoing = [], view, customer, deliveredAt, readAt, typing, onRetry, children }: {
  messages: ChatMessage[];
  outgoing?: Outgoing[];
  view: "customer" | "agent";
  customer?: string;
  /** Agent view: the customer's browser has everything up to here. For the customer, saved is delivered. */
  deliveredAt?: string | null;
  readAt: string | null;
  typing?: string | null;
  onRetry?: (m: Outgoing) => void;
  children?: React.ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const end = useRef(true);
  const count = messages.length + outgoing.length;
  // Follow new messages, unless someone scrolled up to read.
  useEffect(() => {
    if (box.current && end.current) box.current.scrollTop = box.current.scrollHeight;
  }, [count, typing, children]);

  const ours = (m: ChatMessage) => (view === "customer" ? m.from === "me" : m.from === "agent" || m.from === "ai");
  const lastOurs = messages.findLast((m) => (view === "customer" ? m.from === "me" : m.from === "agent"));
  const who = (m: ChatMessage) => (m.from === "ai" ? "Vintology AI assistant" : m.from === "agent" ? (view === "customer" ? `${m.name ?? "Agent"}, Vintology Support` : (m.name ?? "Agent")) : view === "agent" ? customer : null);

  return (
    <div
      ref={box}
      onScroll={(e) => {
        const b = e.currentTarget;
        end.current = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
      }}
      tabIndex={0}
      role="log"
      aria-label="Conversation"
      className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-paper px-4 py-4 text-sm focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-gold"
    >
      {messages.map((m, i) => {
        if (m.from === "event") return <p key={m.id} dir="auto" className="px-4 text-center text-[13px] text-ink-3">{m.body}</p>;
        const right = ours(m);
        const before = messages[i - 1];
        const name = who(m);
        const newName = name && (before?.from !== m.from || before.name !== m.name);
        return (
          <div key={m.id} className={cn("flex flex-col", right ? "items-end" : "items-start")}>
            {newName && <p className="mb-1 text-[12px] text-ink-3">{name}</p>}
            <div dir="auto" className={cn("max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-2 [overflow-wrap:anywhere]", right ? (m.from === "ai" ? "rounded-br-sm border border-gold/30 bg-gold-wash text-ink-2" : "rounded-br-sm bg-ink text-paper") : "rounded-bl-sm border border-line bg-card text-ink-2")}>
              {m.file ? (
                <a href={`/api/chat/files/${m.file.id}`} target="_blank" rel="noopener" className="flex min-h-11 items-center gap-2 underline underline-offset-2">
                  <Paperclip className="h-4 w-4 shrink-0" aria-hidden />
                  <span><bdi>{m.file.name}</bdi> <span className="whitespace-nowrap opacity-80">({size(m.file.size)})</span></span>
                </a>
              ) : m.from === "me" ? m.body : m.from === "agent" && right ? m.body : <RichText text={m.body} />}
            </div>
            <p className="mt-0.5 text-[12px] text-ink-3">
              <time dateTime={m.at} suppressHydrationWarning>{time(m.at)}</time>
              {m === lastOurs && `, ${readAt && readAt >= m.at ? "seen" : view === "customer" || (deliveredAt && deliveredAt >= m.at) ? "delivered" : "sent"}`}
            </p>
          </div>
        );
      })}
      {outgoing.map((m) => (
        <div key={m.clientId} className="flex flex-col items-end">
          <div dir="auto" className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-paper [overflow-wrap:anywhere]">{m.file ? m.file.name : m.body}</div>
          {m.failed ? (
            <p role="alert" className="mt-0.5 text-right text-[13px] text-danger">
              Not sent. {m.failed}{" "}
              {onRetry && <button type="button" onClick={() => onRetry(m)} className="inline-flex min-h-6 items-center font-medium underline">Send again</button>}
            </p>
          ) : <p className="mt-0.5 text-[12px] text-ink-3">Sending…</p>}
        </div>
      ))}
      {typing && <p role="status" className="text-[13px] text-ink-3">{typing}</p>}
      {children}
    </div>
  );
}
