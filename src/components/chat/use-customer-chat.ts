"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";
import type { ChatState } from "@/server/services/live-chat";
import { mergeMessages, type Outgoing } from "./thread";
import { post, read, useLatest, useLive } from "./use-live";

export type Overview = { enabled: boolean; signedIn: boolean; online: boolean; chats: { id: string; reference: string; subject: string; open: boolean; ended: boolean; at: string }[] };

/** Remembers only that a chat is going on, so that pages without one ask the server nothing. */
const ACTIVE = "vt-chat-active";
const remember = (on: boolean) => {
  try {
    if (on) localStorage.setItem(ACTIVE, String(Date.now()));
    else localStorage.removeItem(ACTIVE);
  } catch { /* storage switched off */ }
};
const remembered = () => {
  try {
    return Date.now() - Number(localStorage.getItem(ACTIVE) ?? 0) < 24 * 3_600_000;
  } catch {
    return false;
  }
};

/** The customer's side of the live chat. It keeps running while the panel is closed. */
export function useCustomerChat(open: boolean, page: string) {
  const [overview, setOverview] = useState<Overview | null>(null);
  const [failed, setFailed] = useState(false);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [outgoing, setOutgoing] = useState<Outgoing[]>([]);
  const [answering, setAnswering] = useState(false);
  const [seenAt, setSeenAt] = useState("");
  const [onScreen, setOnScreen] = useState(true);
  const current = useRef<string | null>(null);
  const asked = useRef<string | null>(null);
  const id = chat?.id ?? null;
  const visible = open && onScreen;

  const show = useCallback((s: ChatState) => {
    if (current.current !== s.id) return; // another chat was opened meanwhile
    setChat((before) => (before?.id === s.id ? { ...s, messages: mergeMessages(before.messages, s.messages) } : s));
    const arrived = new Set(s.messages.map((m) => m.clientId));
    setOutgoing((o) => (o.some((m) => arrived.has(m.clientId)) ? o.filter((m) => !arrived.has(m.clientId)) : o));
    remember(s.status === "OPEN" || s.status === "PENDING");
  }, []);

  const loadOverview = useCallback(async () => {
    try {
      const o = await read<Overview>(await fetch("/api/chat", { cache: "no-store" }));
      setFailed(false);
      setOverview(o);
      return o;
    } catch {
      setFailed(true);
      return null;
    }
  }, []);

  const refresh = useLatest(async () => {
    const chatId = current.current;
    if (!chatId) return;
    const since = chat?.id === chatId ? `since=${encodeURIComponent(chat.now)}&` : "";
    try {
      show(await read<ChatState>(await fetch(`/api/chat/${chatId}?${since}visible=${visible ? 1 : 0}`, { cache: "no-store" })));
    } catch (e) {
      // The guest session ended, or the person signed out. Other errors: the next poll tries again.
      if ((e as { status?: number }).status === 404) leave();
    }
  });

  const openChat = useCallback(async (chatId: string) => {
    current.current = chatId;
    asked.current = null;
    await refresh();
  }, [refresh]);

  function leave() {
    current.current = null;
    setChat(null);
    setOutgoing([]);
    remember(false);
    void loadOverview();
  }

  // First opening, or a chat from an earlier page that is still going on.
  const boot = useEffectEvent(async () => {
    const o = await loadOverview();
    const going = o?.enabled && o.chats.find((c) => c.open);
    if (going) await openChat(going.id);
    else remember(false);
  });
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !(open || remembered())) return;
    started.current = true;
    void boot();
  }, [open]);

  useEffect(() => {
    const update = () => setOnScreen(document.visibilityState === "visible");
    update();
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (visible && id) void refresh(); // tells the agent that it was seen
  }, [visible, id, refresh]);

  const going = chat && chat.status !== "CLOSED" ? chat.id : null;
  const live = useLive({ room: going, getToken: async () => (await post<{ token: string | null }>(`/api/chat/${going}`, { do: "connect" })).token, onChange: () => void refresh(), visible });

  // The AI's answer is fetched by the browser of the person who asked. If this fails, a person takes over after two minutes.
  const askAi = useEffectEvent(async (chatId: string) => {
    setAnswering(true);
    try {
      await post(`/api/chat/${chatId}`, { do: "answer", page });
    } catch { /* see above */ }
    setAnswering(false);
    await refresh();
  });
  const dueFor = chat?.aiDue ? (chat.messages.findLast((m) => m.from === "me")?.id ?? null) : null;
  useEffect(() => {
    if (!id || !dueFor || asked.current === dueFor) return;
    asked.current = dueFor;
    void askAi(id);
  }, [id, dueFor]);

  const newest = chat?.messages.findLast((m) => m.from !== "me")?.at ?? "";
  if (visible && newest > seenAt) setSeenAt(newest);
  const unread = visible || !seenAt ? 0 : (chat?.messages.filter((m) => (m.from === "ai" || m.from === "agent") && m.at > seenAt).length ?? 0);

  const deliver = async (m: Outgoing) => {
    const chatId = current.current;
    if (!chatId) return;
    setOutgoing((o) => [...o.filter((x) => x.clientId !== m.clientId), { ...m, failed: undefined }]);
    try {
      if (m.file) {
        const f = new FormData();
        f.set("file", m.file);
        f.set("clientId", m.clientId);
        await post(`/api/chat/${chatId}/files`, f);
      } else await post(`/api/chat/${chatId}`, { do: "send", body: m.body, clientId: m.clientId });
      await refresh();
    } catch (e) {
      setOutgoing((o) => o.map((x) => (x.clientId === m.clientId ? { ...x, failed: (e as Error).message } : x)));
    }
  };

  const act = async (body: object) => {
    if (!id) return;
    await post(`/api/chat/${id}`, body);
    await refresh();
  };

  return {
    overview, failed, chat, outgoing, answering, unread, live, loadOverview, openChat, leave, deliver, act,
    start: async (body: string, guest: { name: string; email: string; check: string | null }) => {
      const r = await post<{ id: string }>("/api/chat", { body, clientId: crypto.randomUUID(), name: guest.name || undefined, email: guest.email || undefined, check: guest.check ?? undefined });
      remember(true);
      await openChat(r.id);
    },
  };
}
export type CustomerChat = ReturnType<typeof useCustomerChat>;
