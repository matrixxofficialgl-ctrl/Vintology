-- Automated support messages (acknowledgement + AI first answer) are
-- labelled as automated in account/admin support threads.
ALTER TABLE "support_messages" ADD COLUMN "isAutomated" BOOLEAN NOT NULL DEFAULT false;
