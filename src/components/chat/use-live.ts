"use client";

import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

/** POSTs JSON to our own API. Throws an Error with a readable message. */
export async function post<T = unknown>(url: string, body: unknown): Promise<T> {
  const r = await fetch(url, body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  if (!r) throw new Error("No connection. Check your internet and try again.");
  return read<T>(r);
}
export async function read<T>(r: Response): Promise<T> {
  const j = (await r.json().catch(() => null)) as (T & { error?: string }) | null;
  if (r.ok && j) return j;
  throw Object.assign(new Error(j?.error ?? "Something went wrong. Please try again."), { status: r.status });
}

const PING_MS = 30_000;

/**
 * Keeps a screen up to date: a WebSocket that only says "something changed", and
 * polling whenever that connection isn't there. `onChange` then reads the data itself.
 */
export function useLive({ room, getToken, onChange, visible = true }: { room: string | null; getToken: () => Promise<string | null>; onChange: () => void; visible?: boolean }) {
  const [connected, setConnected] = useState(false);
  const [typing, setTyping] = useState(false);
  const socket = useRef<WebSocket | null>(null);
  const typedAt = useRef(0);
  const wrote = useRef(0);
  const token = useEffectEvent(getToken);
  const changed = useEffectEvent(() => {
    setTyping(false);
    onChange();
  });

  useEffect(() => {
    if (!room) return;
    let stopped = false;
    let tries = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const again = () => {
      if (stopped) return;
      retry = setTimeout(open, Math.min(60_000, 1_500 * 2 ** tries++) * (0.75 + Math.random() / 2));
    };
    async function open() {
      const t = await token().catch(() => null);
      if (stopped) return;
      if (!t) return again(); // no live connection here: polling does the work
      const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/chat?room=${encodeURIComponent(room!)}`, ["vintology-chat", t]);
      socket.current = ws;
      ws.onopen = () => {
        tries = 0;
        setConnected(true);
        if (Date.now() - wrote.current < 3_000) ws.send("typing"); // written while still connecting
        changed(); // whatever happened while we were away
      };
      ws.onmessage = (e) => {
        if (e.data === "pong") return;
        if (String(e.data).includes('"typing"')) {
          setTyping(true);
          clearTimeout(quiet);
          quiet = setTimeout(() => setTyping(false), 4_000);
        } else changed();
      };
      ws.onclose = () => {
        if (socket.current === ws) socket.current = null;
        if (stopped) return;
        setConnected(false);
        again();
      };
    }
    void open();
    const ping = setInterval(() => {
      if (socket.current?.readyState === WebSocket.OPEN) socket.current.send("ping");
    }, PING_MS);
    return () => {
      stopped = true;
      clearTimeout(retry);
      clearTimeout(quiet);
      clearInterval(ping);
      socket.current?.close();
      socket.current = null;
      setConnected(false);
      setTyping(false);
    };
  }, [room]);

  // With a connection this is only a safety net.
  useEffect(() => {
    if (!room) return;
    const poll = setInterval(() => changed(), connected ? 60_000 : visible ? 5_000 : 30_000);
    return () => clearInterval(poll);
  }, [room, connected, visible]);

  const sendTyping = useCallback(() => {
    wrote.current = Date.now();
    if (socket.current?.readyState !== WebSocket.OPEN || Date.now() - typedAt.current < 2_000) return;
    typedAt.current = Date.now();
    socket.current.send("typing");
  }, []);
  return { connected, typing, sendTyping };
}

/** One request at a time; a change during a request leads to exactly one more. */
export function useLatest(load: () => Promise<void>) {
  const latest = useRef(load);
  useEffect(() => {
    latest.current = load;
  });
  const run = useRef({ busy: false, again: false });
  return useCallback(async () => {
    const r = run.current;
    r.again = true;
    if (r.busy) return;
    r.busy = true;
    try {
      while (r.again) {
        r.again = false;
        await latest.current();
      }
    } finally {
      r.busy = false;
    }
  }, []);
}
