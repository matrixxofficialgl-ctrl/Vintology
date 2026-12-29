"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { AgentState } from "@/server/services/live-chat-staff";
import { mergeMessages, Thread, type Outgoing } from "@/components/chat/thread";
import { post, read, useLatest, useLive } from "@/components/chat/use-live";
import { buttonClass } from "@/components/ui/primitives";
import { CHAT_LIMITS } from "@/domain/chat-limits";

/** The live part of a chat page. When something around it changes, it reloads the page's panels. */
export function ChatConversation({ initial, customer, templates }: { initial: AgentState; customer: string; templates: { label: string; body: string }[] }) {
  const router = useRouter();
  const [chat, setChat] = useState(initial);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [body, setBody] = useState("");
  const [visible, setVisible] = useState(true);
  const version = useRef(initial.version);

  const refresh = useLatest(async () => {
    try {
      const s = await read<AgentState>(await fetch(`/api/support/chat/${chat.id}?since=${encodeURIComponent(chat.now)}&visible=${visible ? 1 : 0}`, { cache: "no-store" }));
      setChat((before) => ({ ...s, messages: mergeMessages(before.messages, s.messages) }));
      if (s.version !== version.current) {
        version.current = s.version;
        router.refresh();
      }
    } catch { /* the next poll tries again */ }
  });
  useEffect(() => {
    const update = () => setVisible(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (visible) void refresh();
  }, [visible, refresh, initial]); // and after "Take over" and the other buttons

  const live = useLive({ room: chat.id, getToken: async () => (await post<{ token: string | null }>(`/api/support/chat/${chat.id}`, { do: "connect" })).token, onChange: () => void refresh(), visible });

  const deliver = async (m: Outgoing) => {
    setOutgoing((o) => [...o.filter((x) => x.clientId !== m.clientId), { ...m, failed: undefined }]);
    try {
      await post(`/api/support/chat/${chat.id}`, { do: "send", body: m.body, clientId: m.clientId });
      await refresh();
      setOutgoing((o) => o.filter((x) => x.clientId !== m.clientId));
    } catch (e) {
      setOutgoing((o) => o.map((x) => (x.clientId === m.clientId ? { ...x, failed: (e as Error).message } : x)));
    }
  };
  const send = () => {
    if (!body.trim()) return;
    void deliver({ clientId: crypto.randomUUID(), body: body.trim() });
    setBody("");
  };
  const over = chat.status === "RESOLVED" || chat.status === "CLOSED";
  const mine = chat.mine && chat.mode === "HUMAN";

  return (
    <section aria-label="Chat" className="card flex h-[min(44rem,calc(100dvh-8rem))] min-h-96 flex-col overflow-hidden">
      <Thread messages={chat.messages} outgoing={outgoing} view="agent" customer={customer} deliveredAt={chat.deliveredAt} readAt={chat.readAt} typing={live.typing ? `${customer} is writing…` : null} onRetry={(m) => void deliver(m)} />
      <div className="border-t border-line bg-card p-3">
        {over ? <p className="text-sm text-ink-3">This chat is {chat.status === "CLOSED" ? "closed" : "resolved"}. Reopen it to write.</p> : !mine ? (
          <p className="text-sm text-ink-3">{chat.mode === "HUMAN" ? `${chat.assignee ?? "A colleague"} is in this chat.` : chat.mode === "AI" ? "The AI is answering. Take over to write yourself." : "The customer is waiting for a person. Take over to write."}</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); send(); }} className="space-y-2">
            <label htmlFor="chat-reply" className="sr-only">Your reply</label>
            <textarea
              id="chat-reply"
              rows={3}
              dir="auto"
              value={body}
              maxLength={CHAT_LIMITS.message}
              onChange={(e) => {
                setBody(e.target.value);
                live.sendTyping();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Write to the customer"
              className="w-full resize-none rounded-xl border border-line-2 bg-paper px-3 py-2 text-base outline-none focus:border-gold sm:text-sm"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="min-w-0 flex-1">
                <span className="sr-only">Standard reply</span>
                <select value="" onChange={(e) => setBody(templates[Number(e.target.value)]!.body)} className="h-11 w-full max-w-60 rounded-xl border border-line-2 bg-card px-3 text-sm">
                  <option value="" disabled>Standard replies</option>
                  {templates.map((t, i) => <option key={t.label} value={i}>{t.label}</option>)}
                </select>
              </label>
              <button type="submit" disabled={!body.trim()} className={buttonClass("primary", "md", "min-h-11")}>Send</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
