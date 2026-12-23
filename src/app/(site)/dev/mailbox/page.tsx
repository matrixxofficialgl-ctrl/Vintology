import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { db } from "@/server/db";
import { EmptyState, PageHeader, TableSkeleton } from "@/components/ui/primitives";

export const metadata = { title: "Dev mailbox", robots: { index: false } };

/** Development only: shows emails/SMS the app would have sent (verification, reset links, notifications). */
export default function MailboxPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return (
    <div className="container-vt max-w-4xl py-8">
      <PageHeader eyebrow="Development only" title="Outbound mailbox" description="Messages queued by the app. In production these go to the email/SMS worker instead." />
      <Suspense fallback={<TableSkeleton />}>
        <Messages />
      </Suspense>
    </div>
  );
}

async function Messages() {
  await connection();
  if (process.env.NODE_ENV === "production") notFound();
  const messages = await db.outboundMessage.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  if (messages.length === 0) return <EmptyState title="No messages yet" description="Register, request a password reset or place an order to see messages here." />;
  return (
    <ul className="space-y-4">
      {messages.map((m) => (
        <li key={m.id} className="card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
            <span className="font-medium">{m.subject ?? m.channel}</span>
            <span className="text-ink-3">to {m.to} · {m.createdAt.toLocaleString("en-GB")}</span>
          </div>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink-2">
            {m.body.split(/(https?:\/\/\S+)/g).map((part, i) =>
              /^https?:\/\//.test(part) ? <a key={i} href={part} className="text-gold-ink underline">{part}</a> : part,
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
