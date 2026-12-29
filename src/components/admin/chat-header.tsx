import Link from "@/components/ui/link";
import { PageHeader } from "@/components/ui/primitives";
import { ChatDesk } from "./chat-desk";
import { myPresence } from "@/server/services/live-chat-staff";
import type { Actor } from "@/server/auth/actor";
import { cn } from "@/lib/utils";

const PAGES = [["/admin/chat", "Chats"], ["/admin/chat/reports", "Reports"], ["/admin/chat/settings", "Settings and Muse"]] as const;

export async function ChatHeader({ actor, current }: { actor: Actor; current: (typeof PAGES)[number][0] }) {
  const available = await myPresence(actor);
  return (
    <>
      <PageHeader title="Live chat" description="Customers on the website, answered by the AI assistant and by your team." />
      <nav aria-label="Live chat sections" className="mb-6 flex flex-wrap gap-2">
        {PAGES.map(([href, label]) => (
          <Link key={href} href={href} aria-current={href === current ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm", href === current ? "bg-ink text-paper" : "border border-line bg-white hover:border-gold")}>{label}</Link>
        ))}
      </nav>
      <ChatDesk available={available} />
    </>
  );
}
