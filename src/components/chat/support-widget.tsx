"use client";

import { Component, Suspense, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { AssistantPanel } from "@/components/assistant/assistant-panel";
import { MESSAGE_ICON } from "@/components/layout/support-icons";
import { buttonClass } from "@/components/ui/primitives";
import { ChatPanel } from "./chat-panel";
import { useCustomerChat } from "./use-customer-chat";

const HIDDEN_ON = [/^\/checkout/, /^\/login/, /^\/signup/, /^\/reset-password/];

/**
 * The widget can never take the page down with it: if it throws, it disappears and the
 * page keeps working (AUD-02 — a widget render error used to replace the whole page with
 * "Something went wrong").
 */
class WidgetBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error("[support] widget error", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** One button for help: the live chat, or the AI assistant alone while the chat is switched off. */
export function SupportWidget() {
  return (
    <WidgetBoundary>
      <Suspense fallback={null}>
        <Widget />
      </Suspense>
    </WidgetBoundary>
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

function Widget() {
  const pathname = usePathname() ?? "/";
  const wanted = useSearchParams().get("chat") === "1"; // links in notifications
  const [open, setOpen] = useState(wanted);
  const [followed, setFollowed] = useState(wanted);
  if (wanted !== followed) {
    setFollowed(wanted);
    if (wanted) setOpen(true);
  }
  const c = useCustomerChat(open, pathname);
  const keyboardStyle = useKeyboardInset(open);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (HIDDEN_ON.some((r) => r.test(pathname))) return null;
  const close = () => setOpen(false);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-controls="vt-support"
        className="fixed right-3 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-40 flex h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-ink px-3 text-sm sm:right-4 sm:px-4 font-medium text-paper shadow-lg ring-1 ring-gold/60 transition hover:bg-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gold lg:bottom-6"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon, no optimisation needed */}
        <img src={MESSAGE_ICON} alt="" aria-hidden width={24} height={24} className="h-6 w-6 rounded-full object-cover ring-1 ring-gold/60" />
        {/* Icon-only on phones so it doesn't sit on top of page content; the label stays for screen readers. */}
        <span className="sr-only sm:not-sr-only">{open ? "Close" : "Ask Vintology"}</span>
        {c.unread > 0 && <span className="absolute -right-1 -top-1 grid h-6 min-w-6 place-items-center rounded-full bg-gold px-1 text-[13px] font-semibold tabular-nums text-ink">{c.unread}<span className="sr-only"> new messages</span></span>}
      </button>
      <p role="status" className="sr-only">{c.unread > 0 ? "New message from Vintology Support" : ""}</p>

      {open && (
        <section
          id="vt-support"
          role="dialog"
          aria-label="Vintology Support"
          style={keyboardStyle}
          className="fixed inset-x-2 bottom-[calc(8.5rem+env(safe-area-inset-bottom))] top-20 z-40 flex flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-2xl sm:inset-x-auto sm:right-4 sm:w-[24rem] lg:bottom-20 lg:top-auto lg:h-[min(36rem,calc(100dvh-7rem))]"
        >
          {c.overview ? (c.overview.enabled || c.chat ? <ChatPanel c={c} onClose={close} /> : <AssistantPanel onClose={close} />) : (
            <div className="flex flex-1 flex-col items-start justify-between gap-3 bg-paper p-4 text-sm text-ink-2">
              {c.failed ? <><p role="alert">Couldn&apos;t open the chat. Check your connection.</p><button type="button" onClick={() => void c.loadOverview()} className={buttonClass("outline", "md", "min-h-11")}>Try again</button></> : <p role="status">Loading…</p>}
            </div>
          )}
        </section>
      )}
    </>
  );
}
