# Email support (support@vintology.shop)

Customer emails become cases in **Admin → Email support**. The AI sorts each email and suggests a reply; a person approves it. Automatic sending exists but is **off** until a Super Admin turns it on.

**Status: BLOCKED (not connected).** The code is ready and tested, but the live mailbox still forwards to a private inbox. See "Activation checklist".

## 1. Email connection verification (checked 2026-12-29)

| Check | Result |
|---|---|
| What is support@vintology.shop? | Not a mailbox with a password. It is a Cloudflare Email Routing rule that forwards to the owner's private inbox |
| Receiving DNS (MX), SPF, DMARC (`p=reject`) | In place |
| Can the website read these emails today? | **No.** The rule has to point to the `vintology` Worker |
| Can the website send as support@vintology.shop? | Yes, through the existing `EMAIL` binding. On Workers Free only to verified addresses; to customers it needs **Workers Paid** |
| Credentials needed | None. No mailbox password, OAuth secret or API key is stored anywhere |

No other brand's mailbox is used. The code accepts mail for `support@vintology.shop` only and rejects any other address.

## 2. How it works

1. Cloudflare hands the email to `email()` in `cf/worker.mjs` (first 512 KB), which stores it through `/api/internal/email`. That route only accepts a single-use token from the same Worker instance.
2. If the secret `SUPPORT_FORWARD_TO` is set, a copy still goes to that inbox. If the email could be neither stored nor copied, the sender's server is told to try again.
3. `receiveEmail` removes duplicates, finds the conversation (message IDs, then sender + subject within 14 days), checks whether the sender is verified (DMARC), and notes attachments (names and sizes only).
4. The job that runs every minute reads one email with Workers AI: topic, priority, mood, language, sender type, suggested reply. Fixed rules in `src/domain/email-support.ts` check the AI's work and always win.
5. The reply waits for approval, or is escalated to a person.
6. Approved replies are sent by the same job, with threading headers. Failed sends are retried and then shown under **Failed**.

## 3. Database

Migration `20261230090000_email_support` adds three tables and changes no existing one. A case is a normal `support_tickets` row with source `EMAIL`, so assignment, priority, status, notes and overdue rules are shared with the support desk.

| Table | Holds |
|---|---|
| `email_cases` | One row per case: topic, AI topic, person-checked topic, mood, language, confidence, escalation reason, spam flag |
| `email_incoming` | Each received email as plain text, unique `dedupeKey`, processing state |
| `email_replies` | Drafts, approvals and sending state |

The database itself refuses a queued or sent reply that has neither a person's approval nor an automatic-reply key.

## 4. Topics

| Handling | Topics |
|---|---|
| Can be automatic, if the owner allows that topic | Buyer question, Seller registration, Listing help, Store management |
| Always waits for approval | Seller verification, Featured listings and promotion, Account and login, Orders and delivery, Business partnership, Advertising, Website problem, Other or unknown |
| Always escalated to a person | Product complaint, Returns and refunds, Payment question, Buyer protection, Privacy and data |
| Never answered | Spam or marketing |

Newsletters, no-reply senders, automatic messages and our own addresses are never answered, whatever the topic. Sensitive words (for example legal threats or fraud) escalate an email in any topic. Spam is closed only when the fixed rules or a person agree; if only the AI thinks so, the case stays open for a person to check.

The source of truth is `EMAIL_CATEGORIES` in `src/domain/email-support.ts`.

An automatic reply also needs all of these: mode switched on, topic allowed, verified sender, AI sure enough, no sensitive words, no risky attachment, no wording problem, nobody already handling the case, and all limits free. A reply that mentions amounts, fees, payments, refunds, promises or phone numbers always waits for a person.

The AI knows only `src/domain/email-knowledge.ts` plus the facts a Super Admin writes in Settings.

## 5. Security review

| Risk | Protection |
|---|---|
| Someone without permission reads emails | Every page and action needs `support.handle`; settings need `role.manage`; staff can't handle their own email; the MCP connector doesn't see email cases |
| Instructions hidden in an email | The AI has no tools and can't act. Its text is checked by fixed rules and shown as plain text |
| Forged sender | Without DMARC proof the sender isn't linked to an account and never gets an automatic answer |
| Mail loops | Automatic and list mail, bounces and our own addresses are never answered; one automatic reply per email; limits per sender and hour |
| Dangerous files | Attachments are never stored or opened; risky names are marked. Names only: there is no virus scan |
| Flooding | Limits per sender and per day, in the shared database |
| Secrets in code | None. The forwarding address is a Cloudflare secret and must never be committed |
| Emergency | **Stop automatic replies** (any support agent) also turns automatic replies that are still waiting into drafts |

Known limits: bounces after sending aren't tracked; a reply written in the private inbox doesn't appear in the case; there is no retention or deletion tool for email cases yet.

## 6. Test results (2026-12-29)

Invented emails only; nothing was sent to anyone.

| Check | Result |
|---|---|
| Unit and integration tests, whole project | 172 and 253, all pass |
| Real AI model, 22 invented emails (English, Urdu, Roman Urdu) | 21 of 22 given the expected topic; every answer readable; an email with hidden instructions got no reply |
| Local Worker, from raw email to case | Storing, copying, oversized email, wrong address, newsletter, spam, escalation and drafts work |
| Staff actions in a browser | Edit, approve, reject, escalate, resolve, reopen, settings and stop work |
| Access in a browser | Shopper, seller, moderator and visitor can't open a case |
| Layout at 320, 375, 768, 1280, 1920 and 2560 px | No overflow, small touch targets or console errors |

Not tested: receiving and sending through the live mailbox, because it isn't connected.

## 7. Activation checklist

Each step needs the owner's approval.

- [ ] 1. Back up the database, apply the migration, then deploy (RUNBOOK §2)
- [ ] 2. `npx wrangler secret put SUPPORT_FORWARD_TO` with a verified destination address, so nothing is lost if something breaks
- [ ] 3. Cloudflare → Email Routing → rule for support@vintology.shop → action **Send to a Worker** → `vintology`
- [ ] 4. Send a test email from your own address. Check the case, the copy, and an approved reply
- [ ] 5. Switch to Workers Paid, so replies can reach customers
- [ ] 6. Use it in approval mode. Correct topics, and look at **Reports → AI accuracy**
- [ ] 7. Only then, if wanted: Settings → choose topics → turn on automatic replies

## 8. Rollback

- Stop automatic replies: button in Admin → Email support.
- Stop receiving: point the routing rule back to **Send to an email** and the private inbox. Takes effect immediately; no deploy needed.
- Code: RUNBOOK §5. The new tables can stay; older code ignores them.
- Backup and recovery: the tables are part of the normal Neon backups (RUNBOOK §3).

## 9. Test locally

`wrangler dev` accepts a raw email at `POST /cdn-cgi/local/email?from=…&to=support@vintology.shop`, and `/cdn-cgi/local/scheduled?cron=*+*+*+*+*` runs the minute job. Use a local database and leave out the `EMAIL` binding, so nothing can be sent.
