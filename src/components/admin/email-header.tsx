import Link from "@/components/ui/link";
import { ActionButton } from "@/components/ui/action-button";
import { emailStopAction } from "@/app/actions/email";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { AUTO_CATEGORIES, EMAIL_CATEGORIES } from "@/domain/email-support";
import type { EmailSettings } from "@/server/services/email-support";
import { cn, timeAgo } from "@/lib/utils";

const PAGES = [["/admin/email", "Emails"], ["/admin/email/reports", "Reports"], ["/admin/email/settings", "Settings"]] as const;

export function EmailHeader({ current }: { current: (typeof PAGES)[number][0] }) {
  return (
    <>
      <PageHeader title="Email support" description="Emails sent to support@vintology.shop." />
      <nav aria-label="Email support sections" className="mb-6 flex flex-wrap gap-2">
        {PAGES.map(([href, label]) => (
          <Link key={href} href={href} aria-current={href === current ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm", href === current ? "bg-ink text-paper" : "border border-line bg-white hover:border-gold")}>{label}</Link>
        ))}
      </nav>
    </>
  );
}

/** What the mailbox is doing right now, and the emergency switch next to it. */
export function EmailStatus({ settings, lastReceivedAt }: { settings: EmailSettings; lastReceivedAt: Date | null }) {
  const automatic = settings.mode === "SAFE_AUTO";
  const topics = AUTO_CATEGORIES.filter((c) => settings.allowed.includes(c)).map((c) => EMAIL_CATEGORIES[c].label.toLowerCase());
  return (
    <Card className="mb-6 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={automatic ? "warning" : "success"}>{automatic ? "Automatic replies are on" : "Every reply needs approval"}</Badge>
        <Badge tone={lastReceivedAt ? "neutral" : "danger"}>{lastReceivedAt ? `Last email ${timeAgo(lastReceivedAt)}` : "No email received yet"}</Badge>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-ink-3">
        {automatic
          ? `${topics.length ? `Simple questions are answered without a person for: ${topics.join(", ")}.` : "No topic is answered without a person."}${settings.acknowledge ? " Other senders get a “we received it” message." : ""} Money, complaints, legal, privacy and seller decisions always wait for you.`
          : "The AI sorts emails and writes suggestions. Nothing is sent until someone approves it."}
        {!lastReceivedAt && " If you expected emails here, the mailbox isn't connected to the website yet."}
      </p>
      {automatic && <div className="mt-3"><ActionButton action={emailStopAction} fields={{}} variant="danger" size="md">Stop automatic replies</ActionButton></div>}
    </Card>
  );
}
