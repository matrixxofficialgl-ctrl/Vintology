"use client";

import { useRef, useState } from "react";
import { Paperclip, Star } from "lucide-react";
import Link from "@/components/ui/link";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { buttonClass } from "@/components/ui/primitives";
import { CHAT_LIMITS } from "@/domain/chat-limits";
import { cn } from "@/lib/utils";
import { Thread, type Outgoing } from "./thread";
import type { CustomerChat } from "./use-customer-chat";

const field = "w-full rounded-xl border border-line-2 bg-paper px-3 text-base outline-none focus:border-gold sm:text-sm";
const quiet = "inline-flex min-h-11 items-center px-1 text-[13px] font-medium text-gold-ink underline underline-offset-2 disabled:opacity-50";

export function ChatPanel({ c, onClose }: { c: CustomerChat; onClose: () => void }) {
  const chat = c.chat;
  const status = !chat
    ? c.overview?.online ? "Our team is online" : "AI assistant, day and night"
    : chat.status === "CLOSED" || chat.status === "RESOLVED" ? "Ended"
    : chat.mode === "HUMAN" ? (chat.agent ? `You're talking to ${chat.agent}` : "With our support team")
    : chat.mode === "WAITING" ? "Waiting for our support team"
    : "Vintology AI assistant";
  return (
    <>
      <header className="flex items-center justify-between gap-3 border-b border-line bg-ink py-2 pl-4 pr-2 text-paper">
        <div className="min-w-0">
          <p className="font-display text-base leading-tight">Vintology Support</p>
          <p className="text-[13px] text-paper/80">{status}{chat && <span className="whitespace-nowrap">, {chat.reference}</span>}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close chat" className="grid h-11 w-11 shrink-0 place-items-center rounded-full hover:bg-white/10">✕</button>
      </header>
      {chat ? <Chat key={chat.id} c={c} chat={chat} /> : <Start c={c} />}
    </>
  );
}

function Start({ c }: { c: CustomerChat }) {
  const o = c.overview!;
  const [body, setBody] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [check, setCheck] = useState<string | null>(null);
  const [round, setRound] = useState(0);
  const [state, setState] = useState<{ busy?: boolean; error?: string }>({});
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain bg-paper px-4 py-4 text-sm">
      <div className="space-y-1 text-ink-2">
        <p className="font-display text-lg text-ink">Welcome to Vintology Support!</p>
        <p>How can we help you today?</p>
        <p>Our AI assistant can help immediately. A human support agent can join when necessary.</p>
      </div>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!body.trim() || state.busy) return;
          setState({ busy: true });
          try {
            await c.start(body, { name, email, check });
          } catch (err) {
            setState({ error: (err as Error).message });
            setCheck(null);
            setRound((r) => r + 1); // a security check works once
          }
        }}
      >
        <label className="block space-y-1">
          <span className="font-medium text-ink">Your message</span>
          <textarea value={body} onChange={(e) => setBody(e.target.value)} required rows={3} maxLength={CHAT_LIMITS.message} dir="auto" placeholder="English, اردو or Roman Urdu" className={cn(field, "resize-none py-2")} />
        </label>
        {!o.signedIn && (
          <>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block space-y-1"><span>Name (optional)</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="given-name" className={cn(field, "h-11")} /></label>
              <label className="block space-y-1"><span>Email (optional)</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" className={cn(field, "h-11")} /></label>
            </div>
            <TurnstileWidget key={round} action="chat" onSuccess={setCheck} onExpire={() => setCheck(null)} onError={() => setState({ error: "The security check didn't load. Check your connection and reload the page." })} />
          </>
        )}
        {state.error && <p role="alert" className="rounded-xl bg-danger-wash p-3 text-danger">{state.error}</p>}
        <button type="submit" disabled={state.busy || !body.trim() || (!o.signedIn && !check)} className={buttonClass("primary", "md", "min-h-11 w-full")}>{state.busy ? "Starting…" : !o.signedIn && !check && body.trim() && !state.error ? "Waiting for the security check…" : "Start chat"}</button>
        <p className="text-[13px] text-ink-3">
          Your messages are saved, and read by our AI assistant and support team. Never send passwords, codes, card numbers or CNIC photos.{" "}
          {!o.signedIn && <>This browser keeps your chat for 24 hours. <Link href="/login" className="underline underline-offset-2">Sign in</Link> to keep it in your account.</>}
        </p>
      </form>
      {o.chats.length > 0 && (
        <section aria-label="Previous chats" className="border-t border-line pt-4">
          <h2 className="mb-2 font-medium text-ink">Previous chats</h2>
          <ul className="space-y-2">
            {o.chats.map((x) => (
              <li key={x.id}>
                <button type="button" onClick={() => void c.openChat(x.id)} className="w-full rounded-xl border border-line bg-card px-3 py-2 text-left hover:border-gold">
                  <span dir="auto" className="line-clamp-1 text-ink">{x.subject}</span>
                  <span className="text-[13px] text-ink-3">{x.reference}, {new Date(x.at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}{x.open ? ", open" : ""}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Chat({ c, chat }: { c: CustomerChat; chat: NonNullable<CustomerChat["chat"]> }) {
  const [body, setBody] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const [ending, setEnding] = useState(false);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const closed = chat.status === "CLOSED";
  const over = closed || chat.status === "RESOLVED";

  const act = async (what: object) => {
    setBusy(true);
    setNote(null);
    try {
      await c.act(what);
      setEnding(false);
    } catch (e) {
      setNote((e as Error).message);
    }
    setBusy(false);
  };
  const send = () => {
    if (!body.trim()) return;
    void c.deliver({ clientId: crypto.randomUUID(), body: body.trim() });
    setBody("");
  };
  const attach = (file: File | undefined) => {
    if (!file) return;
    if (file.size > CHAT_LIMITS.file) return setNote(`Files can be up to ${CHAT_LIMITS.file / 1024 / 1024} MB.`);
    setNote(null);
    void c.deliver({ clientId: crypto.randomUUID(), body: "", file });
  };
  const typing = c.answering ? "The AI assistant is writing…" : c.live.typing ? `${chat.agent ?? "Our support team"} is writing…` : null;

  return (
    <>
      <Thread messages={chat.messages} outgoing={c.outgoing} view="customer" readAt={chat.readAt} typing={typing} onRetry={(m: Outgoing) => void c.deliver(m)}>
        {!over && chat.mode === "WAITING" && (
          <p className="rounded-xl bg-gold-wash p-3 text-ink-2">
            {chat.online
              ? chat.ahead ? `Our team is online. ${chat.ahead === 1 ? "1 person is" : `${chat.ahead} people are`} ahead of you.` : "Our team is online. You're next."
              : "Nobody from our team is online right now. Your message is in their queue and the answer will appear here."}
          </p>
        )}
        {!over && chat.offerHuman && chat.mode === "AI" && !c.answering && (
          <button type="button" disabled={busy} onClick={() => void act({ do: "human" })} className={buttonClass("outline", "md", "min-h-11")}>Talk to a person</button>
        )}
        {over && (
          <div className="space-y-3 rounded-xl border border-line bg-card p-3">
            {chat.rating ? <p>You gave {chat.rating} of 5 stars. Thank you!</p> : (
              <fieldset disabled={busy}>
                <legend className="mb-1 font-medium text-ink">How was this chat?</legend>
                <div className="flex">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button key={n} type="button" aria-label={`${n} of 5 stars`} onClick={() => void act({ do: "rate", rating: n })} className="grid h-11 w-11 place-items-center rounded-full text-gold hover:bg-gold-wash"><Star className="h-6 w-6" aria-hidden /></button>
                  ))}
                </div>
              </fieldset>
            )}
            <button type="button" onClick={c.leave} className={buttonClass("outline", "md", "min-h-11")}>Start a new chat</button>
          </div>
        )}
      </Thread>

      <div className="border-t border-line bg-card px-3 pb-1 pt-3">
        {note && <p role="alert" className="mb-2 text-[13px] text-danger">{note}</p>}
        {ending ? (
          <div className="space-y-2 pb-2 text-sm">
            <p className="font-medium text-ink">Is your question answered?</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void act({ do: "end", solved: true })} className={buttonClass("primary", "md", "min-h-11")}>Yes, end chat</button>
              <button type="button" disabled={busy} onClick={() => void act({ do: "end", solved: false })} className={buttonClass("outline", "md", "min-h-11")}>No, end anyway</button>
              <button type="button" onClick={() => setEnding(false)} className={quiet}>Keep chatting</button>
            </div>
          </div>
        ) : closed ? <p className="pb-2 text-[13px] text-ink-3">This chat has ended.</p> : (
          <form onSubmit={(e) => { e.preventDefault(); send(); }}>
            <div className="flex items-end gap-2">
              <input ref={picker} type="file" accept="image/jpeg,image/png,image/webp,image/gif,application/pdf" className="hidden" aria-hidden tabIndex={-1} onChange={(e) => { attach(e.target.files?.[0]); e.target.value = ""; }} />
              <button type="button" onClick={() => picker.current?.click()} aria-label="Add a photo or PDF" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-line-2 text-ink-2 hover:border-gold"><Paperclip className="h-5 w-5" aria-hidden /></button>
              <label htmlFor="vt-chat-input" className="sr-only">Message</label>
              <textarea
                id="vt-chat-input"
                autoFocus
                rows={1}
                dir="auto"
                value={body}
                maxLength={CHAT_LIMITS.message}
                onChange={(e) => {
                  setBody(e.target.value);
                  if (chat.mode !== "AI") c.live.sendTyping();
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    send();
                  }
                }}
                placeholder="Write a message"
                className={cn(field, "max-h-28 min-h-11 min-w-0 flex-1 resize-none py-2.5 field-sizing-content")}
              />
              <button type="submit" disabled={!body.trim()} className="h-11 shrink-0 rounded-xl bg-gold px-4 text-sm font-medium text-ink disabled:opacity-40">Send</button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-x-3 text-[13px] text-ink-3">
              {chat.mode === "AI" ? <button type="button" disabled={busy} onClick={() => void act({ do: "human" })} className={quiet}>Talk to a person</button> : <span />}
              {!over && <button type="button" onClick={() => setEnding(true)} className={quiet}>End chat</button>}
            </div>
            {chat.mode === "AI" && <p className="pb-1 text-[12px] text-ink-3">AI answers can be wrong.</p>}
          </form>
        )}
      </div>
    </>
  );
}
