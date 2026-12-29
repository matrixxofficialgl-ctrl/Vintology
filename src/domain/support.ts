/** Support desk vocabulary and rules, shared by the forms and the services. */

/** Topics a customer can choose. "Assistant" tickets are opened by the chat handoff only. */
export const TICKET_TOPICS = ["Order", "Payment", "Bargaining", "Account", "Selling", "Other"] as const;
/** "Enquiry" is for requests from our other websites. */
export const TICKET_CATEGORIES = [...TICKET_TOPICS, "Assistant", "Enquiry"] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

/** Our other websites that send their enquiries to this desk. */
export const ENQUIRY_SOURCES = {
  CNC: { label: "Vintology CNC", adminUrl: (ref: string) => `https://cncvintology.shop/admin/#${encodeURIComponent(ref)}` },
  THRIFT: { label: "Vinto Thrift", adminUrl: null },
} as const satisfies Record<string, { label: string; adminUrl: ((ref: string) => string) | null }>;
export type EnquirySource = keyof typeof ENQUIRY_SOURCES;
/** `source` of a conversation in the support mailbox. Read and answered in /admin/email, not on the ticket page. */
export const EMAIL_SOURCE = "EMAIL";
/** `source` of a live chat. Read and answered in /admin/chat, and by the customer in the chat widget. */
export const CHAT_SOURCE = "CHAT";
/** Where staff open a ticket. */
export const staffTicketPath = (t: { id: string; source: string | null }) => `/admin/${t.source === EMAIL_SOURCE ? "email" : t.source === CHAT_SOURCE ? "chat" : "support"}/${t.id}`;
/** Who a ticket is from: a Vintology account, or the contact an outside enquiry gave. */
export const ticketCustomer = (t: { user: { name: string } | null; contactName: string | null }) => t.user?.name ?? t.contactName ?? "Customer";

export const isEnquirySource = (v: unknown): v is EnquirySource => typeof v === "string" && Object.hasOwn(ENQUIRY_SOURCES, v);

export const TICKET_STATUSES = ["OPEN", "PENDING", "RESOLVED", "CLOSED"] as const;
export type TicketStatusKey = (typeof TICKET_STATUSES)[number];

/** Highest first. */
export const TICKET_PRIORITIES = ["URGENT", "HIGH", "NORMAL", "LOW"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const STAFF_STATUS_LABEL: Record<TicketStatusKey, string> = {
  OPEN: "Needs reply",
  PENDING: "Waiting on customer",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

/** The same states, from the customer's side. */
export const CUSTOMER_STATUS_LABEL: Record<TicketStatusKey, string> = {
  OPEN: "With our team",
  PENDING: "Waiting for your reply",
  RESOLVED: "Resolved",
  CLOSED: "Closed",
};

export const STATUS_TONE = { OPEN: "warning", PENDING: "info", RESOLVED: "success", CLOSED: "neutral" } as const satisfies Record<TicketStatusKey, string>;
export const PRIORITY_LABEL: Record<TicketPriority, string> = { URGENT: "Urgent", HIGH: "High", NORMAL: "Normal", LOW: "Low" };

export const isTicketStatus = (v: unknown): v is TicketStatusKey => TICKET_STATUSES.includes(v as TicketStatusKey);
export const isTicketPriority = (v: unknown): v is TicketPriority => TICKET_PRIORITIES.includes(v as TicketPriority);
export const isTicketCategory = (v: unknown): v is TicketCategory => TICKET_CATEGORIES.includes(v as TicketCategory);

/** Customers are promised a reply within one business day. */
export const REPLY_TARGET_MS = 24 * 60 * 60_000;

/** True when a customer has waited longer than promised. Saturday and Sunday (UTC) don't count. */
export function isOverdue(t: { status: string; waitingSince: Date | null }, now = new Date()) {
  if (t.status !== "OPEN" || !t.waitingSince) return false;
  return businessMs(t.waitingSince, now) > REPLY_TARGET_MS;
}

function businessMs(from: Date, to: Date) {
  let total = 0;
  let cur = from.getTime();
  const end = to.getTime();
  while (cur < end) {
    const d = new Date(cur);
    const nextDay = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
    const stop = Math.min(nextDay, end);
    if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) total += stop - cur;
    if (total > REPLY_TARGET_MS) return total; // enough to decide; keeps very old tickets cheap
    cur = stop;
  }
  return total;
}
