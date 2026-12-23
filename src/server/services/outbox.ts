import "server-only";
import { db } from "../db";
import { mailTransportAvailable, sendEmail } from "../mail";
import { onCloudflare } from "../db";

const MAX_ATTEMPTS = 5;

/**
 * Errors about the account or sending domain, not the message: retrying other
 * messages in the batch is pointless and must not burn their attempts.
 */
const CONFIG_ERRORS = new Set([
  "E_RECIPIENT_PLAN_RESTRICTED",
  "E_SENDER_DOMAIN_NOT_AVAILABLE",
  "E_SENDER_NOT_VERIFIED",
  "E_RATE_LIMIT_EXCEEDED",
]);

type Row = { id: string; to: string; subject: string | null; body: string; attempts: number };

/**
 * Deliver queued EMAIL messages. Rows are locked with FOR UPDATE SKIP LOCKED so
 * concurrent runs never double-send. Returns the count sent.
 * Without a transport (local dev) it does nothing.
 */
export async function deliverOutbox(limit = 20) {
  if (!mailTransportAvailable()) return 0;
  return db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<Row[]>`
        SELECT "id", "to", "subject", "body", "attempts"
        FROM "outbound_messages"
        WHERE "channel" = 'EMAIL' AND "status" = 'QUEUED'
        ORDER BY "createdAt"
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED`;
      let sent = 0;
      for (const row of rows) {
        try {
          await sendEmail({ to: row.to, subject: row.subject ?? "Vintology", text: row.body });
          await tx.outboundMessage.update({
            where: { id: row.id },
            // Redact the body once delivered: reset/verification links must
            // not linger in the database (or the dev mailbox) after sending.
            data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, body: "[redacted after delivery]" },
          });
          sent += 1;
        } catch (e) {
          const code = (e as { code?: string } | null)?.code ?? "";
          if (CONFIG_ERRORS.has(code)) {
            console.error(`[outbox] sending paused: ${code}`, e instanceof Error ? e.message : e);
            break;
          }
          const attempts = row.attempts + 1;
          console.error(
            `[outbox] send failed (${attempts}/${MAX_ATTEMPTS})`,
            row.id,
            e instanceof Error ? `${code} ${e.message}` : e,
          );
          await tx.outboundMessage.update({
            where: { id: row.id },
            data: { attempts, status: attempts >= MAX_ATTEMPTS ? "FAILED" : "QUEUED" },
          });
        }
      }
      return sent;
    },
    { timeout: 60_000 },
  );
}

/**
 * Kick outbox delivery after a request without blocking the response.
 * On Cloudflare Workers: uses ctx.waitUntil so the Worker stays alive after
 * the response is sent.
 * On AWS Lambda / Node: fire-and-forget via setImmediate (Lambda stays warm
 * long enough for a small batch; the cron picks up anything missed).
 */
export function kickOutbox() {
  if (!mailTransportAvailable()) return;

  if (onCloudflare) {
    // Dynamic import keeps the Cloudflare SDK out of the Node/Lambda bundle
    import("@opennextjs/cloudflare").then(({ getCloudflareContext }) => {
      const { ctx } = getCloudflareContext();
      ctx.waitUntil(deliverOutbox(5).catch((e) => console.error("[outbox] delivery failed", e)));
    });
  } else {
    // Node / Lambda: fire-and-forget
    setImmediate(() => {
      deliverOutbox(5).catch((e) => console.error("[outbox] delivery failed", e));
    });
  }
}