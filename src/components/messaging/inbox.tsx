import Image from "next/image";
import Link from "@/components/ui/link";
import { MessageCircle } from "lucide-react";
import type { Actor } from "@/server/auth/actor";
import { listConversations } from "@/server/services/messaging";
import { cn, timeAgo } from "@/lib/utils";

export async function Inbox({ actor, activeId, q }: { actor: Actor; activeId?: string; q?: string }) {
  const convos = await listConversations(actor, q);
  return (
    <div className="flex h-full flex-col">
      <form className="border-b border-line p-3">
        <input name="q" defaultValue={q} placeholder="Search messages" aria-label="Search messages" className="h-10 w-full rounded-full border border-line bg-white px-4 text-sm" />
      </form>
      {convos.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-ink-3">
          <MessageCircle className="h-8 w-8 text-ink-4" />
          No conversations yet. Message a seller from any listing.
        </div>
      ) : (
        <ul className="flex-1 divide-y divide-line overflow-y-auto">
          {convos.map((c) => (
            <li key={c.id}>
              <Link href={`/messages/${c.id}`} className={cn("flex gap-3 p-3 transition hover:bg-paper-2", c.id === activeId && "bg-gold-wash")}>
                <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                  {c.listing?.images[0] && <Image src={c.listing.images[0].url} alt="" fill sizes="48px" className="object-cover" />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className={cn("truncate text-sm", c.unread ? "font-semibold" : "font-medium")}>{c.others.map((o) => o.name ?? "User").join(", ")}</p>
                    <span className="shrink-0 text-[11px] text-ink-4">{timeAgo(c.lastMessageAt)}</span>
                  </div>
                  <p className="truncate text-[12px] text-ink-4">{c.subject ?? c.listing?.title}</p>
                  <p className={cn("truncate text-[13px]", c.unread ? "text-ink" : "text-ink-3")}>{c.last?.body}</p>
                </div>
                {c.unread && <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-gold" aria-label="Unread" />}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
