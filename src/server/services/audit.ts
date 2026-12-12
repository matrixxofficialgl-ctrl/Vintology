import "server-only";
import type { DbOrTx } from "@/server/db";
import type { Prisma } from "@/generated/prisma/client";

/** Append-only audit trail for sensitive administrative and financial events. */
export async function audit(
  tx: DbOrTx,
  e: {
    actorId: string | null;
    action: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    ip?: string | null;
  },
) {
  await tx.auditLog.create({
    data: {
      actorId: e.actorId,
      action: e.action,
      entityType: e.entityType,
      entityId: e.entityId,
      before: (e.before ?? undefined) as Prisma.InputJsonValue | undefined,
      after: (e.after ?? undefined) as Prisma.InputJsonValue | undefined,
      ip: e.ip ?? null,
    },
  });
}
