import { Badge } from "@/components/ui/primitives";
import { cn, formatDate } from "@/lib/utils";

export interface ThreadMessage {
  id: string;
  body: string;
  isStaff: boolean;
  isAutomated: boolean;
  createdAt: Date;
  author: string;
}

/** A support conversation. The viewer's own side sits on the right. */
export function Thread({ messages, viewer }: { messages: ThreadMessage[]; viewer: "customer" | "staff" }) {
  return (
    <ol className="space-y-4">
      {messages.map((m) => {
        const own = m.isStaff === (viewer === "staff");
        return (
          <li key={m.id} className={cn("flex", own && "justify-end")}>
            <div className={cn("min-w-0 max-w-[92%] rounded-2xl border px-4 py-3 sm:max-w-[80%]", m.isStaff ? "border-gold/30 bg-gold-wash" : "border-line bg-white")}>
              <p className="mb-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
                <span className="font-medium text-ink-2">{m.author}</span>
                <time dateTime={m.createdAt.toISOString()}>{formatDate(m.createdAt, true)}</time>
                {m.isAutomated && <Badge tone="info">Automated</Badge>}
              </p>
              <p className="whitespace-pre-line break-words text-[15px] leading-6">{m.body}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
