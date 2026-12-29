"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { RichText } from "@/components/chat/rich-text";

type Msg = { role: "user" | "assistant"; content: string };
type Boot = { enabled: boolean; signedIn: boolean; suggestions: string[] };

const MAX_CHARS = 1500;
const MAX_TURNS = 12;
const CATEGORIES = ["Order", "Payment", "Refund or return", "Bargaining", "Selling", "Account", "Safety", "Other"] as const;

/** The AI help without a team behind it. Shown while the live chat is switched off (admin, Live chat, Settings). */
export function AssistantPanel({ onClose }: { onClose: () => void }) {
  const pathname = usePathname() ?? "/";
  const [boot, setBoot] = useState<Boot | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    fetch("/api/assistant", { cache: "no-store" })
      .then((r) => r.json())
      .then(setBoot)
      .catch(() => setBoot({ enabled: false, signedIn: false, suggestions: [] }));
  }, []);

  // Block body on purpose: scrollIntoView() now returns a Promise in Chrome, and an arrow
  // that returns it hands React a non-function "cleanup" that crashes the page (AUD-02).
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, handoff]);
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const send = useCallback(
    async (text: string, previous: Msg[] = msgs) => {
      const content = text.trim().slice(0, MAX_CHARS);
      if (!content || busy) return;
      setError(null);
      setInput("");
      const history: Msg[] = [...previous, { role: "user" as const, content }].slice(-MAX_TURNS);
      setMsgs([...history, { role: "assistant", content: "" }]);
      setBusy(true);
      const ac = new AbortController();
      abortRef.current = ac;
      try {
        const res = await fetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ messages: history, page: pathname }),
          signal: ac.signal,
        });
        if (!res.ok || !res.body) {
          const t = await res.text().catch(() => "");
          setMsgs(history);
          // Plain-text errors come from our API (rate limit, too long…). Anything else — e.g. an
          // HTML error page from the edge — is replaced by a readable message.
          const readable = t && !t.trimStart().startsWith("<") && t.length < 400 && (res.headers.get("content-type") ?? "").startsWith("text/plain");
          setError(readable ? t : "The assistant is busy right now. Please try again in a moment.");
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let acc = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          acc += dec.decode(value, { stream: true });
          setMsgs([...history, { role: "assistant", content: acc }]);
        }
        if (!acc) setMsgs(history);
      } catch (e) {
        if ((e as Error).name !== "AbortError") {
          setError("Connection lost. Please try again.");
        }
        setMsgs((m) => (m.at(-1)?.content ? m : m.slice(0, -1)));
      } finally {
        setBusy(false);
        abortRef.current = null;
      }
    },
    [busy, msgs, pathname],
  );

  const lastUser = [...msgs].reverse().find((m) => m.role === "user");

  return (
    <>
          <header className="flex items-center justify-between gap-3 border-b border-line bg-ink px-4 py-3 text-paper">
            <div>
              <p className="font-display text-base leading-tight">Vintology Assistant</p>
              <p className="text-xs text-paper/70">AI help for buying, bargaining and selling</p>
            </div>
            <div className="flex items-center gap-1">
              {msgs.length > 0 && !busy && (
                <button type="button" onClick={() => (setMsgs([]), setError(null), setHandoff(false))} className="rounded-full px-2 py-1 text-xs text-paper/80 hover:bg-white/10">
                  New chat
                </button>
              )}
              <button type="button" onClick={onClose} aria-label="Close assistant" className="grid h-11 w-11 place-items-center rounded-full hover:bg-white/10">
                ✕
              </button>
            </div>
          </header>

          <div className="flex-1 space-y-3 overflow-y-auto bg-paper px-4 py-4 text-sm" aria-live="polite">
            {!boot && <p className="text-ink-4">Loading…</p>}
            {boot && !boot.enabled && (
              <p className="rounded-xl bg-paper-2 p-3 text-ink-2">
                The assistant is offline right now. Find answers in the <Link className="text-gold-ink underline" href="/help">Help Centre</Link> or <Link className="text-gold-ink underline" href="/contact">contact our team</Link>.
              </p>
            )}
            {boot?.enabled && msgs.length === 0 && (
              <div className="space-y-3">
                <p className="text-ink-2">Hi! I can explain how Vintology works{boot.signedIn ? " and help with your own orders, offers and store" : ""}. What do you need?</p>
                <div className="flex flex-wrap gap-2">
                  {boot.suggestions.map((s) => (
                    <button key={s} type="button" onClick={() => send(s)} className="rounded-full border border-line-2 bg-card px-3 py-1.5 text-left text-xs text-ink-2 hover:border-gold hover:text-ink">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {msgs.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div className={m.role === "user" ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-ink px-3 py-2 text-paper" : "max-w-[90%] whitespace-pre-wrap rounded-2xl rounded-bl-sm border border-line bg-card px-3 py-2 text-ink-2"}>
                  {m.role === "assistant" ? m.content ? <RichText text={m.content} /> : <span className="text-ink-4">Thinking…</span> : m.content}
                </div>
              </div>
            ))}
            {error && (
              <div role="alert" className="rounded-xl bg-danger-wash p-3 text-danger">
                {error}{" "}
                {lastUser && (
                  <button type="button" className="font-medium underline" onClick={() => send(lastUser.content, msgs.slice(0, msgs.lastIndexOf(lastUser)))}>
                    Retry
                  </button>
                )}
              </div>
            )}
            {handoff && <Handoff signedIn={!!boot?.signedIn} transcript={msgs} onDone={() => setHandoff(false)} />}
            <div ref={endRef} />
          </div>

          {boot?.enabled && (
            <form
              className="border-t border-line bg-card p-3"
              onSubmit={(e) => {
                e.preventDefault();
                send(input);
              }}
            >
              <div className="flex items-end gap-2">
                <label htmlFor="vt-assistant-input" className="sr-only">Message</label>
                <textarea
                  ref={inputRef}
                  id="vt-assistant-input"
                  rows={1}
                  value={input}
                  maxLength={MAX_CHARS}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      send(input);
                    }
                  }}
                  placeholder="Ask about products, orders, offers…"
                  className="max-h-28 min-h-10 flex-1 resize-none rounded-xl border border-line-2 bg-paper px-3 py-2 text-sm outline-none focus:border-gold"
                />
                {busy ? (
                  <button type="button" onClick={() => abortRef.current?.abort()} className="h-10 rounded-xl border border-line-2 px-3 text-sm text-ink-2 hover:bg-paper-2">
                    Stop
                  </button>
                ) : (
                  <button type="submit" disabled={!input.trim()} className="h-10 rounded-xl bg-gold px-4 text-sm font-medium text-ink disabled:opacity-40">
                    Send
                  </button>
                )}
              </div>
              <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-ink-4">
                <span>AI answers can be wrong. It can&apos;t take actions for you.</span>
                {!handoff && (
                  <button type="button" onClick={() => setHandoff(true)} className="shrink-0 font-medium text-gold-ink underline underline-offset-2">
                    Talk to a person
                  </button>
                )}
              </div>
            </form>
          )}
    </>
  );
}

function Handoff({ signedIn, transcript, onDone }: { signedIn: boolean; transcript: Msg[]; onDone: () => void }) {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("Order");
  const [summary, setSummary] = useState("");
  const [share, setShare] = useState(false);
  const [state, setState] = useState<{ status: "idle" | "sending" | "done" | "error"; msg?: string }>({ status: "idle" });

  if (!signedIn) {
    return (
      <div className="rounded-xl border border-line bg-card p-3 text-ink-2">
        <p>To reach our team, <Link className="text-gold-ink underline" href="/contact">use the contact page</Link> or <Link className="text-gold-ink underline" href="/login">sign in</Link> to open a support ticket.</p>
        <button type="button" onClick={onDone} className="mt-2 text-xs text-ink-4 underline">Close</button>
      </div>
    );
  }
  if (state.status === "done") {
    return (
      <div className="rounded-xl bg-success-wash p-3 text-success">
        Ticket opened. Our team will reply in <Link className="underline" href="/account/support">your support inbox</Link>.
      </div>
    );
  }
  return (
    <form
      className="space-y-2 rounded-xl border border-gold/50 bg-gold-wash p-3 text-ink-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState({ status: "sending" });
        const r = await fetch("/api/assistant/escalate", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ category, summary, shareTranscript: share, transcript: share ? transcript.filter((m) => m.content).slice(-12) : undefined }),
        }).catch(() => null);
        const j = r ? await r.json().catch(() => ({})) : {};
        if (r?.ok) setState({ status: "done" });
        else setState({ status: "error", msg: j.error ?? "Couldn't open a ticket. Please try the contact page." });
      }}
    >
      <p className="font-medium text-ink">Talk to a person</p>
      <label className="block text-xs">
        Topic
        <select value={category} onChange={(e) => setCategory(e.target.value as (typeof CATEGORIES)[number])} className="mt-1 w-full rounded-lg border border-line-2 bg-card px-2 py-1.5 text-sm">
          {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <label className="block text-xs">
        What do you need help with?
        <textarea value={summary} onChange={(e) => setSummary(e.target.value)} minLength={10} maxLength={1500} required rows={3} className="mt-1 w-full rounded-lg border border-line-2 bg-card px-2 py-1.5 text-sm" />
      </label>
      {transcript.length > 0 && (
        <label className="flex items-start gap-2 text-xs">
          <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} className="mt-0.5 accent-gold" />
          <span>Attach this chat to the ticket so our team has context. It is only shared if you tick this.</span>
        </label>
      )}
      {state.status === "error" && <p role="alert" className="text-xs text-danger">{state.msg}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={state.status === "sending"} className="rounded-lg bg-ink px-3 py-1.5 text-xs font-medium text-paper disabled:opacity-50">
          {state.status === "sending" ? "Sending…" : "Open ticket"}
        </button>
        <button type="button" onClick={onDone} className="rounded-lg px-3 py-1.5 text-xs text-ink-3 hover:bg-white/50">Cancel</button>
      </div>
    </form>
  );
}
