# Live chat, AI support, agents and Muse

Task 044. Built and tested on the branch `feat/live-chat`. **Not released, and off by default**: until a Super Admin
switches it on, visitors keep the AI assistant they have today. Checked 2026-12-29 with artificial data only.

## 1. What was there before (audit)

| Part | Found | Decision |
|---|---|---|
| `support_tickets`, `support_messages`, `support_notes`, `support_replies` | Tickets, email cases (Task 041), staff notes, standard replies | Reused. A chat **is** a support ticket with `source = CHAT` |
| AI assistant (`/api/assistant`, `ai_usage_events`) | Workers AI `@cf/google/gemma-4-26b-a4b-it`, daily limits | Same model, settings, limits and usage log |
| Email rules (`domain/email-*.ts`) | Approved facts, sensitive-matter rules, forbidden promises | Same rules, plus a few for chat |
| Muse connector (`/api/mcp`, `connector_keys`) | Admin keys with narrow scopes, audit log | Same endpoint; Muse support got its own identity and keys |
| Buyer and seller messages (`conversations`) | A separate feature between customers | Untouched |
| R2 bucket `UPLOADS`, Neon through Hyperdrive, Turnstile, roles, audit log, notifications | Working | Reused |
| WebSockets, Durable Objects | None | Added: one small class |

No second support system, database or admin panel was made.

**Cloudflare, from the configuration in this repository:** Worker `vintology` with Hyperdrive, R2, Images, Workers AI and
email bindings, and a cron every minute. The account's live settings could not be re-read during this task because the
Cloudflare sign-in on the development computer has expired. There is currently no staging site.

## 2. How it works

```
Browser ── HTTPS /api/chat/* ──▶ Next.js on the Worker ──▶ Neon (all chats, the only record)
   │                                  │      ├──▶ Workers AI (answers, summary)
   │                                  │      └──▶ private R2 (files)
   │                                  ▼ "something changed"
   └── WebSocket /ws/chat ──▶ Durable Object ChatRoom (one per chat, plus "agents")
```

- The Durable Object only passes on "changed" and "typing". It never sees or stores message text. Browsers then read the
  chat through the API, where access is checked every time.
- Without a WebSocket, the browser asks every 5 seconds instead. Nothing else changes.
- Code: `src/domain/live-chat.ts` (rules and texts), `src/server/services/live-chat.ts` (customer and AI),
  `live-chat-staff.ts` (agents), `muse-support.ts` (Muse), `cf/chat-room.mjs`, `src/components/chat/`, `src/components/admin/chat-*.tsx`.

### Customers
Bottom-right on every page. Guests need only pass Turnstile; name and email are optional. A guest's chat lasts 24 hours after
the last message, in a cookie that scripts can't read. A signed-in customer's chats belong to the account. There are
files (JPG, PNG, WebP, GIF, PDF, 5 MB, 10 per chat), typing, sent/delivered/seen, an unread badge, earlier chats, a rating and a
reference such as `VC-7K2M9Q`. The language (English, Urdu, Roman Urdu) follows the customer.

### The AI
It answers from the approved facts, live listings and the customer's own account facts, never balances. Before the AI is even
asked, rules send these to a person: requests for a person, payment, refunds, delivery problems, listing or seller decisions,
fraud, safety, legal, privacy, account access, and files. After the AI answers, a check stops promises, invented amounts and
requests for private data. If it isn't sure it says so and offers a person; the second time it hands over by itself.

### Handover
The customer is told, the online agent with the fewest chats gets it, a summary is written, and the AI is silent until an
agent gives the chat back. If nobody is online the customer is told exactly that, the team gets an email, and no waiting time
is ever promised. After 10 minutes without an answer the team is reminded once.

### Support Centre: Admin → Live chat
Live, Unassigned, Mine, Waiting for a person, With the AI, With a person, Escalated, Unread, Resolved, Reopened. Agents can
take over, reply, transfer, escalate, set priority, topic and tags, write staff notes, use standard replies, resolve, close
and reopen. An agent is "online" only with the switch on **and** a page open in the last 2 minutes. Nobody can work on their
own chat.

**Reports** count a chat as resolved only when the customer or an agent said so. An AI answer alone never counts, and chats
that go quiet for 24 hours are "ended unresolved".

## 3. Muse

Identity `MUSE_SUPPORT_ADMIN`: its own service account with no role, no password and no login. Its keys work only for the 13
scopes below; admin connector keys can't use these tools, and Muse's keys can't use the admin ones.

| Scope | Allows | Limit |
|---|---|---|
| `support.conversations.read` | List chats | Live chats only, no contact details |
| `support.messages.read` | Read a chat | Email addresses and phone numbers hidden |
| `support.messages.draft` | Prepare a reply | Not sent |
| `support.messages.send.approved` | Send a reply | Only the exact text a person approved, and only if the customer hasn't written since |
| `support.conversations.assign` | Give an unassigned chat to an agent | |
| `support.conversations.reassign` | Move a chat to another agent | |
| `support.conversations.escalate` | Call in a supervisor | |
| `support.conversations.tag` | Topic, tags, priority | Can raise the priority, not lower it |
| `support.analytics.read` | The numbers of the chat | |
| `support.reports.generate` | Open and unanswered chats | |
| `support.agent_status.read` | Who is online | |
| `support.knowledge.read` | What the AI may say | |
| `support.knowledge.propose_update` | Suggest a change | Only a Super Admin can accept |

There is no tool for admins, passwords, bank details, payments, payouts, refunds, commission, policies, seller decisions,
CNIC documents, cards, DNS, database structure, deleting, or its own permissions.

- **Keys**: only a Super Admin creates one, under Settings and Muse. Shown once, stored as a hash, lasts 7, 30 or 90 days, at most 2 active.
- **Stop it**: "Suspend" on the same page works on the next call. Every call is in the audit log under Muse's own name.
- **Standard answers** (off): the owner can let Muse send four fixed texts without approval, never in a chat that needs a person.
- Connection: the existing MCP endpoint `https://vintology.shop/api/mcp` with a Bearer key. Whether Muse's own product can
  connect this way has not been tested with a real Muse account, and no Muse endpoint was assumed.

## 4. Database

Migration `20261231090000_live_chat`, additions only: tables `live_chats`, `live_chat_events`, `live_chat_drafts`,
`support_attachments`, `support_presence`, `knowledge_proposals`; columns `support_messages.kind` and `clientId`,
`connector_keys.kind`. No existing row changes. Applied only to local test databases.

## 5. Security and privacy

| Risk | Protection |
|---|---|
| Reading someone else's chat | Ownership is checked on every read, write, file and connection; others get "not found" |
| Live connection | Code valid for 60 seconds and once, own origin only, ends after 2 hours, limited per chat |
| Bots | Turnstile checked on the server for guests; 10 new chats an hour, 20 messages a minute, 20 files an hour |
| Script in messages | Text is never treated as HTML; only links to Vintology are clickable |
| Card, CNIC, password, code | Replaced **before** the message is stored |
| Files | Type checked from the content, private R2, opened only through the ownership check |
| Tricking the AI | It has no tools and can't act; customer text is passed as data; answers are checked |
| Staff | `support.handle` needed, privileged steps in the audit log, notes never sent to customers |

**Limits to know about**
- No virus scan of files. Agents should open files with care; a scanning service would be a separate decision.
- Agents can't send files. Transcripts by email are not built, because outgoing mail isn't approved yet.
- There is no automatic deletion of old chats. The owner has to decide how long to keep them (a lawyer should confirm).
- A stranger can make the Worker refuse many connections, which still count as requests. A Cloudflare rate limiting rule for `/ws/chat` would help.
- **Cloudflare Access** for `/admin` is recommended as a second lock. It must leave out `/api/mcp`, which Muse needs.

## 6. A fault in the database connection, found by these tests

Two requests handled at the same moment could end up waiting for each other. When the first visitor left the page, the other
request never got an answer, and that copy of the Worker stayed stuck. Prisma's query batches and the connection pool were
shared between requests since AUD-04. **The live site runs the same code**; chat would have made it much more visible.

| Local load test (parallel requests, some cut off) | Before | After |
|---|---|---|
| Requests that got an answer | 31 of 80 | 80 of 80, then 186 of 186 |

Fixed in `src/server/db.ts`: every request has its own batches and connections, while the expensive part stays shared.
`tests/unit/db-per-request.test.ts` fails if a Prisma upgrade changes the private part this relies on.

## 7. Cost (Cloudflare prices, December 2026)

| Part | Free plan | Paid plan ($5 a month) |
|---|---|---|
| Durable Objects | 100,000 requests and 13,000 GB-s a day; then chat falls back to polling until 00:00 UTC | 1 million requests and 400,000 GB-s a month, then $0.15 per million and $12.50 per million GB-s |
| Workers AI, this model | 10,000 neurons a day, then the AI stops and chats go to a person | The same amount free, then $0.011 per 1,000 |
| Worker CPU | About 10 ms per request | 30 s |

An estimate: in the local tests a question to the AI was about 4,500 characters, so roughly 1,200 tokens, plus up to 200
for the answer. That is about 16 neurons, and perhaps 35 in a long chat. The free amount is then about 300 to 600 answers a
day, shared with the AI assistant and email drafts. Quiet connections cost nothing,
because they hibernate. Workers Paid is advisable before switching the chat on: the free CPU limit is already a known risk,
and emails to customers need it anyway. Muse's own price is set by its provider and is not known here.

## 8. Tests (2026-12-29)

| Check | Result |
|---|---|
| Integration, all | 304 of 304, of which 51 live chat covering the 20 scenarios of the brief |
| Unit, all | 199 of 199 |
| Real local Worker with real Durable Objects | 20 of 20: tokens, origins, other customers, files, typing |
| Two browsers, guest and agent | 16 of 16 steps, 3 times in a row |
| Six widths, 320 to 2560 px | Widget, list, chat, reports, settings: no sideways scrolling or console errors |
| Chat switched off | The AI assistant appears as today |

**Not tested**: real AI answers (the tests use a stand-in because of the expired Cloudflare sign-in), a real Muse account, the production
network, and speed on real phones.

## 9. Release (needs the owner's approval)

A Worker can't be rolled back to a version from before a Durable Object class existed. So release in two steps:

1. Sign in to Cloudflare again (`npx wrangler login --profile vintology`).
2. Back up: `npm run db:backup -- pre-live-chat`. Apply the migrations of Tasks 041 and 044, if not applied yet.
3. **Step A**: deploy the code that is live now plus only `cf/chat-room.mjs`, its export, the binding and the `chat-1` migration. Check the site. This version is the rollback point.
4. **Step B**: deploy this branch. The chat is still off. Check the site and the logs.
5. Test with the owner's own account on the live site, then switch on "Live chat on the website".

**Rollback**: first switch the chat off in Settings and Muse (works at once, nothing is lost). If needed,
`npx wrangler rollback <step A version>`. The migration can stay.

### Activation checklist (owner)
- [ ] Approve the migration and the two-step release
- [ ] Renew the Cloudflare sign-in
- [ ] Decide on Workers Paid
- [ ] Say who answers chats, and give them the Support role
- [ ] Read the approved facts the AI uses (Admin → Email support → Settings)
- [ ] Decide how long chats are kept, and have the privacy page mention the chat, the AI and Muse
- [ ] Switch the chat on
- [ ] Only if wanted: create a key for Muse and connect it

## 10. Test locally

`npm run test:unit` and `npm test`. The chat needs the Worker for live updates; with `npm run dev` it polls.
Switch it on under Admin → Live chat → Settings and Muse.
