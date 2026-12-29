import type { PermissionKey } from "./permissions";

/**
 * What an admin connector key (/api/mcp, e.g. for Muse) may be allowed to do.
 * A scope only narrows access: the administrator who created the key must also
 * hold `permission` at the moment of every call. Money, payouts, refunds,
 * customer and staff accounts and settings have no scope on purpose: agents read
 * text written by strangers, so a hidden instruction must not reach them.
 */
export const CONNECTOR_SCOPES = {
  "overview:read": { label: "Marketplace overview", detail: "Counts only: orders, stores, listings and open work.", permission: "admin.dashboard", write: false },
  "orders:read": { label: "Look up orders", detail: "Number, status, total and store. No buyer details.", permission: "order.manage_all", write: false },
  "listings:read": { label: "Listings awaiting review", detail: "Title, description, store, price and screening flags.", permission: "listing.moderate", write: false },
  "listings:write": { label: "Approve and reject listings", detail: "Approve, reject or suspend a listing. The seller is told, with the reason.", permission: "listing.moderate", write: true },
  "stores:read": { label: "Look up stores", detail: "Name, status, verification and number of listings and orders. No owner contact details.", permission: "vendor.approve", write: false },
  "stores:write": { label: "Approve and suspend stores", detail: "Approve, reject or suspend a store. Suspending takes its listings offline. The seller is told.", permission: "vendor.approve", write: true },
  "reports:read": { label: "Read reports", detail: "What was reported and why. No reporter names.", permission: "report.handle", write: false },
  "reports:write": { label: "Close reports", detail: "Mark a report resolved or dismissed.", permission: "report.handle", write: true },
  "reviews:read": { label: "Read reviews", detail: "Rating, text and what it is about. Reviewers' first names only.", permission: "review.moderate", write: false },
  "reviews:write": { label: "Hide and restore reviews", detail: "Store and listing ratings are recalculated.", permission: "review.moderate", write: true },
  "support:read": { label: "Read support tickets", detail: "Conversations and staff notes. Customers' first names, no email or phone fields.", permission: "support.handle", write: false },
  "support:write": { label: "Work on support tickets", detail: "Reply to customers, change status or priority, add staff notes.", permission: "support.handle", write: true },
} as const satisfies Record<string, { label: string; detail: string; permission: PermissionKey; write: boolean }>;

export type ConnectorScope = keyof typeof CONNECTOR_SCOPES;
export const CONNECTOR_SCOPE_KEYS = Object.keys(CONNECTOR_SCOPES) as ConnectorScope[];
export const isConnectorScope = (v: unknown): v is ConnectorScope => typeof v === "string" && Object.hasOwn(CONNECTOR_SCOPES, v);

export const CONNECTOR_KEY_DAYS = [30, 90, 180, 365] as const;

/** What the Muse support identity may do: live chats only. Nothing here reaches accounts, money, sellers, documents or settings. */
export const MUSE_SCOPES = {
  "support.conversations.read": "List chats: topic, priority, status and who has them",
  "support.messages.read": "Read chats. Contact details are hidden",
  "support.messages.draft": "Prepare a reply for a person to approve",
  "support.messages.send.approved": "Send a reply a person approved, word for word",
  "support.conversations.assign": "Give a chat nobody has to an agent",
  "support.conversations.reassign": "Move a chat to another agent",
  "support.conversations.escalate": "Call in a supervisor",
  "support.conversations.tag": "Set topic and tags, and raise the priority",
  "support.analytics.read": "Read the numbers of the chat",
  "support.reports.generate": "Make a report about open and unanswered chats",
  "support.agent_status.read": "See which agents are online",
  "support.knowledge.read": "Read what the AI may tell customers",
  "support.knowledge.propose_update": "Suggest a change to it. Only a Super Admin can accept one",
} as const;
export type MuseScope = keyof typeof MUSE_SCOPES;
export const MUSE_SCOPE_KEYS = Object.keys(MUSE_SCOPES) as MuseScope[];
export const isMuseScope = (v: unknown): v is MuseScope => typeof v === "string" && Object.hasOwn(MUSE_SCOPES, v);
export const MUSE_KEY_DAYS = [7, 30, 90] as const;
export const MUSE_KIND = "MUSE_SUPPORT_ADMIN";
