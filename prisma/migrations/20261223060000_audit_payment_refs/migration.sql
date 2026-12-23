-- Audit P0/P1: gateway references needed to match refund/dispute webhooks
-- and to prove a refund was executed at the gateway (not just in the ledger).
ALTER TABLE "payments" ADD COLUMN "providerChargeRef" TEXT;
ALTER TABLE "refunds" ADD COLUMN "providerRef" TEXT;

CREATE INDEX "payments_provider_providerChargeRef_idx" ON "payments"("provider", "providerChargeRef");
