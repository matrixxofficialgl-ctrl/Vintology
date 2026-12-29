"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { post, useLive } from "@/components/chat/use-live";
import { cn } from "@/lib/utils";

type Desk = { available: boolean; waiting: number; token: string | null };

/** The agent's own switch, and the live connection of the Support Centre. Keeps the agent online while a chat page is open. */
export function ChatDesk({ available: initial }: { available: boolean }) {
  const router = useRouter();
  const [available, setAvailable] = useState(initial);
  const [waiting, setWaiting] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const before = useRef<number | null>(null);
  const reload = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const beat = useCallback(async (body: { available?: boolean; connect?: boolean }) => {
    const d = await post<Desk>("/api/support/presence", body);
    setAvailable(d.available);
    setWaiting(d.waiting);
    if (before.current !== null && d.waiting > before.current) toast("A customer is waiting for a person.");
    before.current = d.waiting;
    return d;
  }, []);

  const live = useLive({
    room: "agents",
    getToken: async () => (await beat({ connect: true })).token,
    // Several chats can change at once: reload the page at most every three seconds.
    onChange: () => {
      reload.current ??= setTimeout(() => {
        reload.current = undefined;
        void beat({}).catch(() => {});
        router.refresh();
      }, 3_000);
    },
  });
  useEffect(() => {
    const t = setInterval(() => void beat({}).catch(() => {}), 45_000);
    return () => {
      clearInterval(t);
      clearTimeout(reload.current);
      reload.current = undefined;
    };
  }, [beat]);
  // The number in the browser tab. Reloading the page's data writes the title again, so it is put back.
  useEffect(() => {
    const update = () => {
      const title = document.title.replace(/^\(\d+\) /, "");
      const wanted = waiting ? `(${waiting}) ${title}` : title;
      if (document.title !== wanted) document.title = wanted;
    };
    update();
    const watch = new MutationObserver(update);
    watch.observe(document.head, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [waiting]);

  return (
    <div className="card mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 p-4">
      <p className="text-sm text-ink-2">
        <strong className="font-semibold">{available ? "You're online." : "You're offline."}</strong>{" "}
        {available ? "New chats that need a person can come to you." : "Customers are told that nobody is online unless a colleague is."}{" "}
        <span className="text-ink-3">{live.connected ? "Updates arrive at once." : "Updates arrive every few seconds."}</span>
      </p>
      <button
        type="button"
        role="switch"
        aria-checked={available}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          await beat({ available: !available }).then(() => router.refresh(), (e: Error) => toast.error(e.message));
          setBusy(false);
        }}
        className="inline-flex min-h-11 items-center gap-3 text-sm font-medium disabled:opacity-50"
      >
        Available for chats
        <span aria-hidden className={cn("relative h-7 w-12 rounded-full transition", available ? "bg-success" : "bg-ink-4")}><span className={cn("absolute top-1 h-5 w-5 rounded-full bg-white transition-all", available ? "left-6" : "left-1")} /></span>
      </button>
    </div>
  );
}
