import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { db } from "../db";
import { mailTransportAvailable, sendEmail } from "../mail";

const MAX_ATTEMPTS = 5;

/**
 * Errors about the account or sending domain, not the message: retrying other
 * messages in the batch is pointless and must not burn their attempts. The
 * messages stay QUEUED and go out once the configuration is fixed.
 */
const CONFIG_ERRORS = new Set(["E_RECIPIENT_PLAN_RESTRICTED", "E_SENDER_DOMAIN_NOT_AVAILABLE", "E_SENDER_NOT_VERIFIED", "E_RATE_LIMIT_EXCEEDED"]);

type Row = { id: string; to: string; subject: string | null; body: string; attempts: number };

/**
 * Deliver queued EMAIL messages. Rows are locked with FOR UPDATE SKIP LOCKED for
 * the whole batch, so concurrent runs (request kick + cron) never send twice.
 * Returns the number sent. Without a transport (local dev) it does nothing.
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
          await tx.outboundMessage.update({ where: { id: row.id }, data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 } } });
          sent += 1;
        } catch (e) {
          const code = (e as { code?: string } | null)?.code ?? "";
          if (CONFIG_ERRORS.has(code)) {
            console.error(`[outbox] sending paused: ${code}`, e instanceof Error ? e.message : e);
            break;
          }
          const attempts = row.attempts + 1;
          console.error(`[outbox] send failed (${attempts}/${MAX_ATTEMPTS})`, row.id, e instanceof Error ? `${code} ${e.message}` : e);
          await tx.outboundMessage.update({ where: { id: row.id }, data: { attempts, status: attempts >= MAX_ATTEMPTS ? "FAILED" : "QUEUED" } });
        }
      }
      return sent;
    },
    { timeout: 60_000 },
  );
}

/**
 * Send freshly queued mail right after the request, without delaying the
 * response (Workers waitUntil). The per-minute cron picks up anything missed.
 */
export function kickOutbox() {
  if (!mailTransportAvailable()) return;
  const { ctx } = getCloudflareContext();
  ctx.waitUntil(deliverOutbox(5).catch((e) => console.error("[outbox] delivery failed", e)));
}
