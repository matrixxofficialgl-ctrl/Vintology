import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Bell } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listNotifications } from "@/server/services/notifications";
import { ActionButton } from "@/components/ui/action-button";
import { markNotificationsReadAction } from "@/app/actions/shop";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Notifications", robots: { index: false } };

export default function NotificationsPage() {
  return (
    <Gate path="/account/notifications">
      {async (actor) => {
        const items = await listNotifications(actor, 100);
        const unread = items.filter((n) => !n.readAt).length;
        return (
          <>
            <PageHeader title="Notifications" actions={unread > 0 ? <ActionButton action={markNotificationsReadAction} fields={{}} successToast={false}>Mark all as read</ActionButton> : undefined} />
            {items.length === 0 ? (
              <EmptyState icon={<Bell className="h-8 w-8" />} title="You're all caught up" />
            ) : (
              <ul className="card divide-y divide-line">
                {items.map((n) => {
                  const body = (
                    <div className={cn("flex gap-3 p-4", !n.readAt && "bg-gold-wash/50")}>
                      <span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", n.readAt ? "bg-transparent" : "bg-gold")} />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold">{n.title}</p>
                        <p className="text-sm text-ink-3">{n.body}</p>
                        <p className="mt-0.5 text-[12px] text-ink-4">{n.category.toLowerCase()} · {timeAgo(n.createdAt)}</p>
                      </div>
                    </div>
                  );
                  return <li key={n.id}>{n.link?.startsWith("/") ? <Link href={n.link} className="block hover:bg-paper-2">{body}</Link> : body}</li>;
                })}
              </ul>
            )}
          </>
        );
      }}
    </Gate>
  );
}
