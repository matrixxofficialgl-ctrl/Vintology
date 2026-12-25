import type { PermissionKey } from "./permissions";

/**
 * What an admin connector key (/api/mcp, e.g. for Muse) may be allowed to do.
 * A scope only narrows access: the administrator who created the key must also
 * hold `permission` at the moment of every call. Money, payouts, refunds,
 * accounts and settings have no scope on purpose, so no key can reach them.
 */
export const CONNECTOR_SCOPES = {
  "overview:read": { label: "Marketplace overview", detail: "Counts only: orders, stores, listings and open work.", permission: "admin.dashboard", write: false },
  "orders:read": { label: "Look up orders", detail: "Number, status, total and store. No buyer details.", permission: "order.manage_all", write: false },
  "listings:read": { label: "Listings awaiting review", detail: "Title, store, price and screening flags.", permission: "listing.moderate", write: false },
  "support:read": { label: "Read support tickets", detail: "Conversations and staff notes. Customers' first names, no email or phone fields.", permission: "support.handle", write: false },
  "support:write": { label: "Work on support tickets", detail: "Reply to customers, change status or priority, add staff notes.", permission: "support.handle", write: true },
} as const satisfies Record<string, { label: string; detail: string; permission: PermissionKey; write: boolean }>;

export type ConnectorScope = keyof typeof CONNECTOR_SCOPES;
export const CONNECTOR_SCOPE_KEYS = Object.keys(CONNECTOR_SCOPES) as ConnectorScope[];
export const isConnectorScope = (v: unknown): v is ConnectorScope => typeof v === "string" && Object.hasOwn(CONNECTOR_SCOPES, v);

export const CONNECTOR_KEY_DAYS = [30, 90, 180, 365] as const;
