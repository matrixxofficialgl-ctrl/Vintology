import type { Metadata } from "next";
import { Suspense } from "react";
import { MessagesSquare } from "lucide-react";
import { requirePageActor } from "@/server/auth/session";
import { Inbox } from "@/components/messaging/inbox";
import { PageSkeleton } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Messages", robots: { index: false } };

type Props = { searchParams: Promise<{ q?: string }> };

export default function MessagesPage(props: Props) {
  return (
    <div className="container-vt py-6">
      <h1 className="mb-4 text-4xl font-semibold">Messages</h1>
      <Suspense fallback={<PageSkeleton />}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}

async function Content({ searchParams }: Props) {
  const actor = await requirePageActor("/messages");
  const { q } = await searchParams;
  return (
    <div className="card grid grid-cols-1 h-[70vh] overflow-hidden md:grid-cols-[340px_minmax(0,1fr)]">
      <div className="border-line md:border-r">
        <Inbox actor={actor} q={q?.slice(0, 80)} />
      </div>
      <div className="hidden flex-col items-center justify-center gap-2 text-ink-4 md:flex">
        <MessagesSquare className="h-10 w-10" strokeWidth={1.25} />
        <p className="text-sm">Select a conversation</p>
      </div>
    </div>
  );
}
