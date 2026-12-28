"use client";

import { Component, Suspense, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { MESSAGE_ICON } from "@/components/layout/support-icons";

type Msg = { role: "user" | "assistant"; content: string };
type Boot = { enabled: boolean; signedIn: boolean; suggestions: string[] };

const HIDDEN_ON = [/^\/checkout/, /^\/login/, /^\/signup/, /^\/reset-password/];
const MAX_CHARS = 1500;
const MAX_TURNS = 12;
const CATEGORIES = ["Order", "Payment", "Refund or return", "Bargaining", "Selling", "Account", "Safety", "Other"] as const;

/** Internal /paths become links; everything else stays plain text (React escapes it). */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(\/[a-z0-9][a-z0-9\-/]*)/gi);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 && /^\/[a-z0-9]/i.test(p) && !p.startsWith("//") ? (
          <Link key={i} href={p.replace(/[.,)]+$/, "")} className="font-medium text-gold-ink underline underline-offset-2">
            {p}
          </Link>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/** Minimal, safe Markdown: **bold** and "* " / "- " bullets. No HTML is ever interpreted. */
function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, li, lines) => {
        const bullet = /^\s*[*-]\s+/.test(line);
        const body = bullet ? line.replace(/^\s*[*-]\s+/, "") : line;
        const segs = body.split(/\*\*(.+?)\*\*/g);
        const content = segs.map((s, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold text-ink"><Linked text={s} /></strong> : <Linked key={i} text={s} />));
        return (
          <span key={li}>
            {bullet ? <span className="flex gap-1.5"><span aria-hidden className="text-gold">•</span><span>{content}</span></span> : content}
            {!bullet && li < lines.length - 1 && "\n"}
          </span>
        );
      })}
    </>
  );
}

/**
 * The widget can never take the page down with it: if it throws, it disappears and the
 * page keeps working (AUD-02 — a widget render error used to replace the whole page with
 * "Something went wrong").
 */
class AssistantBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[assistant] widget error", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

export function AssistantWidget() {
  return (
    <AssistantBoundary>
      <Suspense fallback={null}>
        <AssistantWidgetInner />
      </Suspense>
    </AssistantBoundary>
  );
}

/**
 * On phones the on-screen keyboard covers the bottom of the layout viewport, where this
 * fixed panel sits. Track the visual viewport and fit the panel into the part of the screen
 * that is still visible, so the message box stays above the keyboard.
 */
function useKeyboardInset(active: boolean): CSSProperties | undefined {
  const [style, setStyle] = useState<CSSProperties | undefined>();
  useEffect(() => {
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!active || !vv) return;
    const update = () => {
      const covered = window.innerHeight - vv.height - vv.offsetTop;
      // Only phones/tablets with a keyboard up; desktop zoom etc. leaves the layout alone.
      setStyle(covered > 120 && window.innerWidth < 1024 ? { top: vv.offsetTop + 8, bottom: covered + 8, height: "auto" } : undefined);
    };
    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [active]);
  return active ? style : undefined;
}

function AssistantWidgetInner() {
  const pathname = usePathname() ?? "/";
  const [open, setOpen] = useState(false);
  const [boot, setBoot] = useState<Boot | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [handoff, setHandoff] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const keyboardStyle = useKeyboardInset(open);

  useEffect(() => {
    if (!open || boot) return;
    fetch("/api/assistant", { cache: "no-store" })
      .then((r) => r.json())
      .then(setBoot)
      .catch(() => setBoot({ enabled: false, signedIn: false, suggestions: [] }));
  }, [open, boot]);

  // Block body on purpose: scrollIntoView() now returns a Promise in Chrome, and an arrow
  // that returns it hands React a non-function "cleanup" that crashes the page (AUD-02).
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [msgs, busy, handoff]);
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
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

  if (HIDDEN_ON.some((r) => r.test(pathname))) return null;

  const lastUser = [...msgs].reverse().find((m) => m.role === "user");

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="vt-assistant"
        className="fixed right-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-ink px-3 text-sm sm:right-4 sm:px-4 font-medium text-paper shadow-lg ring-1 ring-gold/60 transition hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold lg:bottom-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon, no optimisation needed */}
        <img src={MESSAGE_ICON} alt="" aria-hidden width={24} height={24} className="h-6 w-6 rounded-full object-cover ring-1 ring-gold/60" />
        {/* Icon-only on phones so it doesn't sit on top of page content; the label stays for screen readers. */}
        <span className="sr-only sm:not-sr-only">{open ? "Close" : "Ask Vintology"}</span>
      </button>

      {open && (
        <section
          id="vt-assistant"
          role="dialog"
          aria-label="Vintology Assistant"
          style={keyboardStyle}
          className="fixed inset-x-2 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] top-20 z-40 flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[24rem] lg:bottom-20 lg:top-auto lg:h-[36rem]"
        >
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
              <button type="button" onClick={() => setOpen(false)} aria-label="Close assistant" className="grid h-8 w-8 place-items-center rounded-full hover:bg-white/10">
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
        </section>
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
