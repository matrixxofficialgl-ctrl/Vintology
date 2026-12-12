/** Service-specific lifecycle: request → quote → accept → in progress → delivered → completed. */
export const SR_FLOW: Record<string, { to: string; by: "BUYER" | "SELLER"; label: string }[]> = {
  REQUESTED: [{ to: "QUOTED", by: "SELLER", label: "Send quote" }, { to: "DECLINED", by: "SELLER", label: "Decline" }, { to: "CANCELLED", by: "BUYER", label: "Cancel request" }],
  QUOTED: [{ to: "ACCEPTED", by: "BUYER", label: "Accept quote" }, { to: "CANCELLED", by: "BUYER", label: "Cancel" }, { to: "DECLINED", by: "SELLER", label: "Withdraw" }],
  ACCEPTED: [{ to: "IN_PROGRESS", by: "SELLER", label: "Start work" }, { to: "CANCELLED", by: "BUYER", label: "Cancel" }],
  IN_PROGRESS: [{ to: "DELIVERED", by: "SELLER", label: "Mark delivered" }],
  DELIVERED: [{ to: "COMPLETED", by: "BUYER", label: "Confirm completed" }],
};
