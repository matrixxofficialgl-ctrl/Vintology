# Vintology: repository audit and roadmap

Audit date: 2026-12-12. Scope: the whole repository at branch `feature/email-sending` (based on `main` @ 80b6e64), checked against the *Master Production Build & Development Instruction* (parts 1–44). Findings come from the source, the Prisma schema, the migration and the test suite, not from the README.

## 1. Stack (as built)

| Layer | What is actually used |
|---|---|
| Web framework | Next.js 16.5.1 (App Router, server actions, React 19.3) — Cache Components on locally, off in the Cloudflare build |
| Language | TypeScript (strict), Zod 4 for every input |
| Database | PostgreSQL. Local: embedded Postgres 18 on :5433. Production: Neon (Singapore) via Cloudflare Hyperdrive |
| ORM | Prisma 7.10 (`prisma-client` generator, `@prisma/adapter-pg`), one migration `20261211233429_init` |
| Auth | Own session system: scrypt (node:crypto) passwords, random session tokens stored as SHA-256, httpOnly cookies, DB-backed RBAC |
| Hosting | Cloudflare Workers via `@opennextjs/cloudflare` — worker `vintology`, domains vintology.shop + www |
| Bindings | `HYPERDRIVE`, `UPLOADS` (R2 `vintology-uploads`), `IMAGES`, `EMAIL` (Email Service), `AI` (Workers AI), `WORKER_SELF_REFERENCE`, cron `* * * * *` |
| Styling | Tailwind CSS 4, Newsreader / IBM Plex Sans / IBM Plex Mono, ink #0f0e0c · paper #faf7f2 · gold #b8924a |
| Tests | Vitest — 3 files, 40 tests (unit domain + integration against a throw-away Postgres) |
| Package manager | npm (lockfile), `allowScripts` for esbuild/workerd |

Note for Part 32: the database is PostgreSQL, not D1/SQLite, so array columns and `FOR UPDATE SKIP LOCKED` are available. Money is `Decimal(14,2)` in the database and integer paisa in domain code (`src/domain/pricing.ts`); no floating-point money.

## 2. Architecture

```mermaid
flowchart LR
  B[Browser] -->|HTTPS| W[Cloudflare Worker<br/>cf/worker.mjs]
  W --> N[OpenNext / Next.js 16<br/>RSC pages + server actions]
  N --> S[src/server/services/*<br/>business logic + RBAC]
  S --> D[(Neon PostgreSQL<br/>via Hyperdrive)]
  S --> R2[(R2 uploads)]
  S --> O[outbound_messages] --> E[Email Service]
  C[Cron every minute] --> W
  N --> I[Cloudflare Images]
```

Request path: page/action → `getActor()` (session → user, roles, permissions, vendor memberships) → service function, which checks permission **and** ownership → Prisma inside a transaction where state changes. Pages never query the DB directly for protected data; they call services.

### Core data relationships

```mermaid
erDiagram
  User ||--o{ UserRole : has
  Role ||--o{ RolePermission : grants
  User ||--o{ VendorMember : "member of"
  Vendor ||--o{ VendorMember : has
  Vendor ||--|| Store : owns
  Vendor ||--o{ Listing : sells
  Listing ||--o| BargainSettings : "private thresholds"
  Listing ||--o{ ListingVariant : has
  Listing ||--o{ Offer : receives
  Offer ||--o{ OfferEvent : "immutable history"
  User ||--o{ Order : places
  Order ||--o{ VendorOrder : "split per vendor"
  VendorOrder ||--o{ OrderItem : contains
  VendorOrder ||--o{ OrderStatusHistory : timeline
  OrderItem |o--o| Offer : "negotiated price"
  Order ||--o{ Payment : paid_by
  VendorOrder ||--o{ Commission : charges
  Vendor ||--o{ LedgerEntry : balances
  Vendor ||--o{ Payout : withdraws
  Conversation ||--o{ ConversationParticipant : has
  Conversation ||--o{ Message : contains
```

## 3. Module classification

Legend: ✅ Working · 🟡 Partial · 🔴 Missing · 🔒 Security-critical (all listed security-critical modules have tests unless noted).

| Spec part | Module | State | Evidence / gap |
|---|---|---|---|
| 5 | RBAC, granular permissions | ✅🔒 | Defaults in `src/domain/permissions.ts` (30 permissions, 8 built-in roles incl. `support`); runtime permissions read from `role_permissions` (editable at `/admin/staff`, Super Admin always all); enforced in services; admin nav filtered by permission |
| 6 | Register / login / logout / reset / verify / sessions / lockout | ✅🔒 | `services/auth.ts`; scrypt; generic errors; session list & revoke. Reset email now sent (this branch) |
| 6 | 2FA, social login, phone OTP | 🟡 | Schema only (`twoFactorSecret`, `OAuthAccount`, `phoneVerifiedAt`) |
| 6 | Account deletion request | 🔴 | `deletedAt` exists, no flow |
| 7 | Homepage | ✅ | 15 of 20 sections backed by DB; missing: location-based "Local listings", "Recommended" (no signal yet), explicit buyer-protection block on home |
| 7 | Header location selector | 🔴 | City filter exists on search, not in header |
| 8 | Listings (product/classified/service, condition, variants, bargaining config, images) | ✅ | `ListingKind`, `ListingCondition` match spec; video = architecture only |
| 9 | Categories (3 levels, admin CRUD, reorder) / Brands | ✅ / ✅ | `/admin/brands`: create, rename, (de)activate, merge duplicates, delete when unused; listings accept active brands only |
| 10 | Bargaining engine | ✅🔒 | `domain/bargain.ts`, `services/offers.ts`; thresholds never leave the server (tested). Status `CONVERTED` = spec `CONVERTED_TO_ORDER` |
| 11 | Messaging | ✅🔒 | Participant checks, offer/product cards, SSE stream, block/report. SSE bus is in-process (see §5) |
| 12 | Multi-vendor cart / checkout / coupons / guest checkout | ✅🔒 | Server-priced; idempotent; guest checkout not enabled |
| 12 | Payment adapters | ✅🔒 | Safepay hosted checkout (cards and wallets) plus COD, bank transfer and dev sandbox card. Signed, idempotent webhooks; server-side reconciliation; 60-min expiry with restock; review queue. Refund auth unverified until sandbox testing |
| 13 | Buyer dashboard | ✅ | 13 pages; payment-method page architecture only |
| 14 | Vendor dashboard | ✅ | Orders, offers, inventory, coupons, payouts, reviews, customers, verification, charts from DB; visitors per day and 30-day conversion from cookieless aggregate analytics (`analytics_daily`) |
| 15 | Sell-something flow | ✅ | `/sell/new` with moderation |
| 16 | Services + service requests lifecycle | ✅ | Separate `ServiceRequestStatus`; no calendar availability |
| 17 | Storefronts + follow | ✅ | `/store/[slug]` with trust level and badges |
| 18 | Order state machine + history | ✅🔒 | `domain/order-state.ts`, actor + reason stored |
| 19–20 | Commission, ledger, payouts | ✅🔒 | Precedence vendor > category > service > global; double-entry `LedgerEntry`; payout state machine |
| 21 | **Trust & reputation** | ✅🔒 | `src/domain/reputation.ts` (policy v1), `services/reputation.ts`; append-only `reputation_events` (DB trigger), separate USER/VENDOR scopes, 6 badges, cron sync + daily recompute, `/trust`, `/admin/trust`, `components/brand/trust-badge.tsx` |
| 22 | **AI support assistant** | ✅🔒 | `src/domain/assistant.ts`, `services/assistant.ts`, `/api/assistant` (+`/escalate`), `components/assistant/assistant-widget.tsx`, `/admin/assistant`; server-side role resolution, own-records-only context, model allowlist, Postgres rate limits, timeouts + fallbacks, metadata-only `ai_usage_events` (90-day retention), consented hand-off to support |
| 23 | Reviews | ✅ | Verified-purchase, votes, seller reply, moderation |
| 24 | Search | ✅ | `src/server/search` abstraction over Postgres |
| 25 | Wishlist / follow / saved searches | ✅ | Price-drop alerts 🟡 (no job) |
| 26 | Notifications + email | ✅ | In-app + email via outbox (this branch); SMS/push adapters 🔴 |
| 27 | Moderation | ✅ | Listing status `SUSPENDED`, liftable only by a moderator |
| 28 | Admin panel | ✅ | 21 pages incl. Trust & reputation, AI assistant, Brands, Staff & roles (custom staff roles, grant by email, audited) |
| 29 | Seller verification | ✅🔒 | Private R2 documents; audited decisions |
| 30–31 | Reports, fraud flags, disputes | ✅ | |
| 35 | Media | ✅🔒 | Magic-byte sniffing, size limits, random keys, private prefix. Malware scan / thumbnails 🔴 |
| 36 | SEO | ✅ | Metadata, sitemap, robots, product JSON-LD |
| 38 | Tests | ✅ | 245 tests, run in CI since 2026-12-26; scenarios 1–20 covered (11 via a fake Safepay API; live sandbox run still needed) |
| 40 | Deployment docs | ✅ | [RUNBOOK.md](RUNBOOK.md): environments, secrets, release checklist (incl. responsive gate), verified backups, restore, rollback, incidents. Scripts: `smoke`, `check:browser` (`--viewports`), `db:backup` |
| 41 | Responsive & mobile | 🟡 | Standard in [RESPONSIVE.md](RESPONSIVE.md) (2026-12-13), release-blocking. **Verified 2026-12-13** with `check:browser --viewports`: all public pages at 320/375/768/1280/1920/2560 px, admin, seller and account areas at 375/1280 px — no horizontal overflow, no crowded targets under 24 px (fixed: header Register button, logo, listing-card meta row, dashboard grid, table sr-only leak, filter pills, small links). Footer links enlarged to 26 px targets (were 18 px, failed at 768 px on /stores in production check). Header search bar fixed at 768 px (was 22 px too wide). Mobile menu drawer rebuilt: rendered into <body> (the header's backdrop blur used to clip it to the header height), focus trap, Esc closes and returns focus, current page highlighted, every row ≥ 44 px, Login/Register or signed-in account card, Help/Buyer Protection/Trust links that the phone header hides; checked at 320/375/768 px as guest and signed in. Homepage hero has a looping background video (desktop and phone files, still-image fallback for reduced motion / data saver). **Not done yet — phase F:** native 9:16 hero render (phones use a crop for now), assistant button overlapping hero chips on phones, sticky buy bar, keyboard-aware assistant, 14-workflow device testing, measured Core Web Vitals |

## 3a. App audit findings (report of 2026-12-13)

Status: OPEN → IN PROGRESS → FIXED (code done, tested locally) → VERIFIED (tested on the deployed site). Evidence is in the final report.

| ID | Severity | Finding | Root cause (verified) | Status |
|---|---|---|---|---|
| AUD-01 | Critical | Secondary (homepage hero) search bar shows no cursor or text | Hero section is `text-paper`; the input inherited warm-white text and caret on a white field — typing worked but was invisible | VERIFIED on production f7c5842d (2026-12-16): "watch" typed into the hero search shows in ink with a caret and clear button; Location select full height at 12 widths (48/48) |
| AUD-02 | Critical | Ask Vintology gives no answer | Server and Workers AI were fine (HTTP 200, real streamed answer). In the browser an effect returned `scrollIntoView()`'s Promise as its cleanup; React called it on the first streamed chunk and the whole page crashed | VERIFIED on production f7c5842d: real Workers AI answers stream into the widget at 1280 and 390 px; with no matching listings it says so and suggests search instead of inventing items or prices. 1 of 4 live questions showed the readable "Connection lost — Retry" state |
| AUD-03 | Medium | Fashion menu: royal blue, more sub-categories | No Fashion menu existed; Fashion tree had 3 sub-categories | VERIFIED on production f7c5842d: migration applied (20 sub-categories); royal-blue menu opens by Enter, hover and click, Esc returns focus; phone drawer 44 px rows, no overflow; empty collections say so |
| AUD-04 | Critical | Error 1102 after extended browsing | Workers Free CPU limit (`exceededCpu`, 249 requests in 2 days). Three causes: (1) a new PrismaClient per request re-instantiated Prisma's WebAssembly query compiler, 700–1,100 ms CPU per database-backed page; (2) two thirds of Worker invocations were viewport link prefetches (full server renders); (3) the favicon was a ~170 ms CPU Worker route | FIXED on staging (d8a7cb3e) — warm page CPU 105–230 ms (was 700–1,100); soak 40 steps × 2 (1280 px seed 7, 375 px seed 3): 0 failures, was 14 on the old build; 77 invocations all ok, p50 46 ms, p90 96 ms. Not VERIFIED on production. **Not resolved on the Free plan:** pages still need 50–230 ms CPU (React server render) against a 10 ms limit. After the soaks, from 17:22 UTC Cloudflare cut every staging request at exactly 10 ms (121 in one hour, even `/favicon.ico`): staging served only 503s. Production (old code) loses 2–6% of requests per hour the same way. Code changes cannot bring a server-rendered page under 10 ms; the Workers Paid plan (owner billing decision) is required for AUD-04 to be VERIFIED. Production after deploy f7c5842d: median CPU 39 ms (was 75–122 ms); the previous 24 h lost 266 of 3,814 requests (7.0%) to the limit  **Follow-up 2026-12-29:** the shared client also shared query batches and connections between requests, so a visitor leaving could hang someone else's request and jam the isolate (31 of 80 parallel requests answered locally). Fixed in `src/server/db.ts` on `feat/live-chat`, 80 of 80 answered; merged alone as PR #35 and released 2026-12-29 (c9043ac0), **then rolled back to d324e3ee after about ten minutes**: many requests hit the Workers Free CPU limit (exceededCpu, 503). The same checks on d324e3ee gave the same kind of error, so the plan's limit is the main suspect (median request about 40 ms, limit 10 ms), but it isn't proven that the fix adds no CPU. Release it again after moving to Workers Paid. **Production still has the hanging fault**. |

**Release 2026-12-16 (owner-approved):** backup `backup-pre-phase-f-20261216-1611` (row counts verified); migration `20261213120000_fashion_categories` applied to production (20 rows, additive); 114/114 tests; production f7c5842d, then fe518265 (search-field arrow fix); rollback target e9e5091f; smoke all ✓ after each deploy (the first run right after cutover hit 15 CPU-limit 503s, re-run clean); FBR registration and Lahore business address shown in the footer, Contact and About pages. RELEASE STATUS: NOT READY while AUD-04 depends on the Workers Free CPU limit.

**Release 2026-12-19 (owner-requested):** PR #4 (merge fc2324f). FBR registration number moved to the Contact page only; the footer shows the Lahore address and links to Contact (verified on live `/` and `/contact`). Branded loading screen (logo, wordmark, gold bar) for the site and sign-in areas; checked at 320/375/768/1280/1920/2560 with the production stylesheet, no overflow, motion respects reduced-motion. No database changes. Production a6565e37; rollback target fe518265. Smoke: first run after cutover 10 failures, re-run all ✓; production served Error 1102 again during follow-up checks on 2026-12-19. RELEASE STATUS: NOT READY while AUD-04 depends on the Workers Free CPU limit.

**Google sign-in (Firebase), 2026-12-19, owner-requested:** "Continue with Google" on /login and /register, alongside email/password (unchanged). Server-side Firebase ID-token verification (no new server dependency; WebCrypto), existing `oauth_accounts` table (no migration), staff and two-step accounts refused, audit-logged, rate-limited (`googleSignIn`). Ships switched off until the owner creates the Firebase project and sets the four FIREBASE_* variables (docs/RUNBOOK.md). Tests: 135/135 (21 new). /login and /register checked at 320/375/768/1280/1920/2560 with placeholder config: no overflow, a11y clean, button 48 px tall. A real Google sign-in has NOT been tested yet (needs the real Firebase project).

**Code cleanup for AWS, 2026-12-21, owner-approved (branch `clean-aws-deploy`, not deployed):** lockfile resynced so `npm ci` works; Turnstile widget wired into login/signup/forgot-password with fail-closed production verification; unpaid non-COD orders can no longer be confirmed and admins can mark only verified bank transfers paid; bank transfer hidden until receiving details are configured; sandbox card restricted to dev/`VT_ENV=staging`; AWS staging config refuses the production stage, splits private documents into a private S3 bucket and moves staging to Singapore; CI now runs tests. Plan and remaining Phase 2 money/legal items: [AWS-CLEANUP.md](AWS-CLEANUP.md). RELEASE STATUS unchanged: NOT READY for real money until Phase 2 and the AUD-04 hosting decision.

**Marketplace audit, 2026-12-26, owner-requested (branch `feat/marketplace-audit-support`, PR #25; live since 2026-12-26, see the release note below):** customer support desk (`/account/support`, `/admin/support`: threads, queue, assignment, priority, staff-only notes); administrator connector for Muse and other MCP agents (`/admin/connectors`, `/api/mcp`: scoped, expiring, revocable keys; no money, account or settings tools); refund, return, dispute, payout, coupon, stock and category fixes with regression tests in `tests/integration/audit-fixes.test.ts`; unused code removed; 44 px touch targets and phone overflow fixes. Includes the homepage subrequest fix (PR #24) that is already live. Migration `20261226100000_support_desk_connector` is additive (new columns and tables, plus a backfill of the new ticket columns) and must be applied before the code is deployed. No real Muse connection has been tested.

**Release 2026-12-26 (owner-approved):** Cloudflare version `9511a5a4-d0fb-4fe5-8db1-108a27eafab6`, built from `339cd83` (rollback target `010129e3-b81e-4840-8577-892e108ecf4e`). Backup `backup-pre-support-desk-20261226-0033` (row counts verified); migration `20261226100000_support_desk_connector` applied to production. No staging pass: the staging worker does not exist at present, and the owner agreed to go straight to production. Live checks: smoke test 41/41; public pages in a real browser at 320–2560 px; `/api/mcp` answers 401 without a valid key; signed-out visitors to `/admin/support` are sent to sign-in. Not clicked through on the live site: the support desk and connector while signed in (covered by integration tests). Found live: `/login`, `/register` and `/forgot-password` are 4 px too wide at 320 px, because the Turnstile widget needs 300 px. Fixed in the branch (compact widget below 300 px) and checked locally at all six widths; live since the next release.

**Release 2026-12-26, second (owner-approved):** Cloudflare version `8df4888a-1e2d-49ea-bac6-78aeaddf3ae0`, built from `main` at `8a17425` (PR #25 merged); rollback target `9511a5a4-d0fb-4fe5-8db1-108a27eafab6`. No database changes. Smoke test 41/41. The three sign-in pages and `/` fit at all six widths on the live site. The browser check reported `/cart` as not hydrated three times; 12 of 12 direct loads were complete. Signed-out `/cart` redirects to sign-in, so the check probably reads the page mid-redirect (not proven).

**Enquiries from our other websites, 2026-12-26, owner-requested (PR #26; Vintology side live, see the release note below; the CNC and Thrift sites do not send yet):** the CNC site sends a copy of each new enquiry to the support desk; the receiving side is also ready for Vinto Thrift. Contract, keys and rollback limits: [ENQUIRIES.md](ENQUIRIES.md). Migration `20261226140000_external_enquiries` is additive and must be applied before the code is deployed. Tests: 256/256 here, 39/39 in the CNC repository. Run between the two real apps locally: an enquiry from the CNC form arrived in the desk, a reply was recorded, and a queued deletion removed the copy. The delete button in the CNC admin was not clicked, because that admin needs a Cloudflare Access sign-in. `/admin/support`, the ticket page and `/privacy` inspected at 320, 375, 768, 1280, 1920 and 2560 px.

**Release 2026-12-26, third (owner-approved):** Cloudflare version `21d6d179-08ee-48a3-baf8-358c6ba316f8`, built from the PR #26 code (merge `a9342da`); rollback target `8df4888a-1e2d-49ea-bac6-78aeaddf3ae0`. Backup `backup-pre-enquiries-20261226-0158` (row counts verified); the oldest backup, `backup-pre-hardening-20261212`, was deleted with the owner's approval to make room. Migration `20261226140000_external_enquiries` applied to production. Smoke test: 40/41 in the first seconds after the switch (`sitemap.xml`), then 41/41. `/` and `/privacy` pass in a real browser at all six widths. No key is set, so the enquiry endpoint refuses every request (401). The CNC release (PR #1 there) is on hold at the owner's request, so no enquiry has been received on the live site.

Checklist of 2026-12-26. Present: server-side secrets, RBAC, rate limits, parameterised SQL, secure cookies, gateway timeouts, skeletons, empty states, AVIF/WebP and lazy images, outbox plus cron, integration tests in CI. Passwords use scrypt, not Argon2id. Not present: Redis, OpenTelemetry, circuit breakers, p95 monitoring, structured JSON logs, automatic rollbacks, scheduled backups (the backup script is run by hand). Brotli not verified.

**Bug fixes and dead-code cleanup, 2026-12-28, owner-requested (live since 2026-12-29, see the release note below):** forms no longer reset themselves after a save (dropdowns showed the old value, e.g. cart quantity and profile city, and a failed submit wiped typed text, including the checkout address); refunded and partly refunded payments count as already paid, so a late or repeated gateway message can't restart them; an order whose parts are partly refunded gets the right overall status; a coupon that gives no discount is not used up; links in emails are absolute; the fraud flag needs three different reporters; emptied store and profile fields are cleared; seller dashboard figures leave out unpaid orders; sensible offer suggestions; submit buttons stay disabled while sending; assistant Retry no longer sends the question twice; non-PKR orders, listings and offers show their own currency; three accessibility faults (checkout notes label, two small links). Unused exports and the `@neon/env` dependency removed. No database changes. Tests: 268/268 (176 integration, 92 unit). Changed pages checked signed in, in a real browser at 320/375/768/1280/1920/2560. Admin panel checked 2026-12-29: all 25 pages at the six widths (Staff as Super Admin) and 15 actions run in a browser against demo data; fixed a repeated category name failing with a generic error, and a long document name overflowing the vendor page at 320 px. Known and not fixed: §6 items 13–16. RELEASE STATUS unchanged.

**Admin panel given its own layout, 2026-12-29, owner-requested (live, see the release note below):** admin pages moved to the `(admin)` route group (addresses unchanged), without the shop header, footer, bottom bar or chat button. Black sidebar with icons, a "Find a page" box and counts of what is waiting; on phones and tablets the same menu opens from the top bar. The dashboard opens with "Needs your attention". Counts come from one query (`adminWaiting`) and cover only pages the person may open; people who aren't staff still get "not found" with no admin frame. Also fixed: the last amount on sales charts was cut off (Rs 49,450 read as Rs 49,45). No database changes. Tests: 269/269 (177 integration, 92 unit), build, types and lint clean. All 25 admin pages checked at the six widths (150/150) on a production build; menu search, keyboard use, drawer, count refresh after an action, moderator view and log out exercised in a browser. RELEASE STATUS unchanged.

**Production release, 2026-12-29, owner-approved:** version `577586f3-429b-4d85-b890-c85ccad355fb` (roll back to `a107d199-9821-4f25-a20e-65319534cf71`). Contains the two items above; no migrations. Backup `backup-pre-admin-layout-20261228-2147`, verified; `backup-pre-ai-20261212` deleted with the owner's approval to make room (Neon allows 10 branches). No staging step: the staging worker does not exist. Smoke and browser checks on vintology.shop passed; 5 minutes of logs: 62 events, no failed requests, one repeated message that email sending is paused (`E_RECIPIENT_PLAN_RESTRICTED`: the Cloudflare plan only sends to verified addresses). The admin pages were not opened signed in on production. Deployed from the working tree, committed right after on `fix/forms-payments-currency`.

**Google Analytics with consent, 2026-12-29, owner-requested (live, see the release note below):** the tag added in #28 loaded for everyone, was blocked by the live content security policy and contradicted the Cookie Policy. It now loads only after a visitor chooses "Allow" in a small notice; "No thanks" (or a browser's Global Privacy Control signal) keeps it off, and the choice can be changed on the Cookie Policy page. Only `https://vintology.shop` reports. Account, order, message, cart, checkout, sign-in, seller and admin pages are never reported, and search words are removed from addresses. Google's automatic events copy the raw address, so its `ga-disable` switch stays on except while one cleaned `page_view` is handed over (`src/components/layout/analytics.tsx`). The policy in `cf/worker.mjs` and `next.config.ts` allows Google's script and collection hosts; the Cookie and Privacy Policies are updated. Checked in Chrome with Google's requests intercepted: one view per page, no search words, nothing after "No thanks".

**More admin tools for the Muse connector, 2026-12-29, owner-requested (live, see the release note below):** a key can now also review listings, approve or suspend stores, handle reports and moderate reviews (16 tools). Admin → Connectors has "Everything below" and "Only look, not change". Each call still needs the key creator's own permission and is written to the audit log. Refunds, payouts, commissions, disputes, customer and staff accounts and settings stay out of reach on purpose: an agent reads text written by strangers, which could try to steer it. No migration. Checked with a real key over MCP on a local copy, not with Muse itself. 273 tests pass (178 integration, 95 unit).

**Production release 2, 2026-12-29, owner-approved:** version `257d791a-42a0-4f00-a96a-4ee2fe8078a2`, PR #30, `434fb3a` (roll back to `577586f3-429b-4d85-b890-c85ccad355fb`). Contains the two items above; no migrations. A new `backup-pre-analytics-muse-…` was made and verified; `backup-pre-staff-brands-20261212` was deleted with the owner's approval. Smoke and browser checks pass, the consent flow was checked on the live site, and five minutes of logs show no 5xx, only the known email plan restriction. During the first moments after the deploy some requests got the old page while its script files were already gone, so that page did not work until reloaded; it had cleared when rechecked a few minutes later.

**Sister brands on the landing page, 2026-12-29, owner-requested (live, see the release note below):** a "More from Vintology" section under the categories shows Vintology CNC (cncvintology.shop) and Vintology Thrift (vintologythrift.store) in their own colours and marks, and the footer links to both (`src/components/brand/sister-brands.tsx`, images in `public/brand/family`, taken from the two sites). It also shows if the catalogue fails to load. Checked on a production build at six widths, 320 to 2560 px. A crawl of all links as guest, shopper, seller and Super Admin found one dead link: the Android app download, which was never uploaded. `/download` now leads with the home screen shortcut and says the app file is not available yet.

**Production release 3, 2026-12-29, owner-approved:** version `a181145b-0c48-4a78-b1c7-ea54f571ccf1`, PR #31, `d332803` (roll back to `257d791a-42a0-4f00-a96a-4ee2fe8078a2`). Page design only, no migrations; the owner agreed to rely on `backup-pre-analytics-muse-20261228-2302`. Smoke and browser checks pass, the section was checked live at six widths, and five minutes of logs show no 5xx.

**Home screen icon, 2026-12-29, owner-requested (live, see release 4 below):** the shortcut used the 1254 px, 1.3 MB logo with white corners while declaring it as 192 and 512 px. It now uses the crown and V on solid black in real sizes, with separate maskable files for round Android icons and a 180 px one for iPhone. The name was already "Vintology" for both. `tests/unit/app-icons.test.ts` keeps declared and real sizes the same.

**Homepage hero and on-page SEO, 2026-12-29, owner-requested (live, see release 4 below):** the hero has a plain headline, "Shop the marketplace" and "Sell an item" buttons, category links and an example negotiation; the second search box is gone because the header's is always in view. Every public page now takes its title, description, canonical address and share picture from `pageMetadata` / `categoryMetadata` in `src/domain/seo.ts` (content pages: `src/content/seo.ts`). The default share picture is `public/brand/share.jpg`, 1200 × 630. `tests/unit/seo.test.ts` holds titles and descriptions to search-result lengths and keeps them unique. The loading logo is a 7 KB file instead of 1.3 MB. Core Web Vitals were not measured for this change.

**Task 040, website and promotion system, 2026-12-29, owner-requested (live, see release 4 below):**

- *Audit.* Most of the brief already existed: seller approval, listing moderation, verification, offers, orders, disputes, support, roles, audit log, sitemap and structured data. No Task 038 or 039 document is in this repository. Gaps found and fixed: no promotion workflow (only unused columns and settings that nothing read); the "Charge commissions" setting was never read, so 8% (services 10% + Rs 100) was always charged although the confirmed model has no commission; `http://vintology.shop` answered without redirecting to https; wording claimed "thousands of items", "limited-time" deals and a commission.
- *Promotions.* Migration `20261229120000_promotions` (additive: five tables, `featuredUntil` on listings and stores, 15 draft plans without prices). Service `src/server/services/promotions.ts`, rules `src/domain/promotions.ts`, pages `/seller/promotions` and `/admin/promotions`. Two switches, both off by default and Super Admin only. The database refuses a scheduled promotion without a verified payment, a published plan without a price, and changes to the history. Placements are labelled "Featured" with "Paid placements by our sellers".
- *Homepage.* Search in the hero from 640 px (phones have the header's directly above), featured products with an empty state, best bargains, classifieds, popular or featured stores, how it works, safety and support.
- *Speed.* Lab, production build on this computer, phone profile (375 px, 4x slower processor, 1.6 Mbit/s, 150 ms), median of 3. Homepage LCP 4.5 s before and 2.0 s after starting the hero video only once the page has loaded. Still over the 2.5 s target: category 3.3 s, search 2.9 s, stores 3.1 to 3.9 s. CLS 0.000 to 0.002. Opening the menu 88 to 216 ms. Not field data.
- *Not done.* No staging site exists (its address answers 404), so checks ran on a local production build. Technical errors are not stored in the database, only in Cloudflare logs, so the dashboard has no figure for them. Prices, package contents and the payment method wait for the owner.

**Production release 4, 2026-12-29, owner-approved:** version `d324e3ee-b4af-4816-955f-aea312efdc92`, PR #32, `4f4adcf` (roll back to `a181145b-0c48-4a78-b1c7-ea54f571ccf1`; the new tables can stay). Contains the three items above. `backup-pre-promotions-20261229-0254` was made and verified, and `backup-pre-payments-20261212` was deleted with the owner's approval. Migration `20261229120000_promotions` was applied before the code. No promotion or commission setting is saved in production, so both are off. Smoke, browser and six-width checks pass, and http and www redirect to https. Five minutes of logs show no failed requests.

*Open, not caused by this release:* the daily 03:00 UTC job run recalculates all reputation first and uses up the Workers Free limit of 50 subrequests, so the jobs after it fail in that run (seen 2026-12-29). The next run, a minute later, was clean. As sellers and users grow, the recalculation itself will stop finishing; it needs splitting into batches, or Workers Paid.

## 4. Acceptance scenarios (Part 38) today

| # | Scenario | Status |
|---|---|---|
| 1–3 | Vendor/buyer/message isolation | ✅ tested |
| 4–6 | Exact negotiated amount, immutable, no post-purchase increase | ✅ tested |
| 7–8 | Server commission, refunds update ledger | ✅ tested |
| 9–10 | Suspended sellers / moderation bypass | ✅ tested |
| 11 | Duplicate payment webhooks | ✅ tested (`tests/integration/payments.test.ts`, 16 tests) |
| 12–15 | Reputation idempotency, scope separation, VERIFIED, FAST_RESPONDER | ✅ tested (`tests/integration/reputation.test.ts`) |
| 16 | Thresholds never exposed | ✅ tested |
| 17–18, 20 | AI isolation, admin-only guidance, AI failure | ✅ tested (`tests/integration/assistant.test.ts`) |
| 19 | Rate limits across instances | ✅ tested (Postgres-backed store) |

## 5. Security findings

| Severity | Finding | Fix |
|---|---|---|
| ~~High~~ fixed | Rate limiting was per Worker isolate | Shared `rate_limits` table (atomic upsert, hashed keys), swept by cron |
| ~~High~~ fixed | `clientIp()` trusted the first `X-Forwarded-For` value, which the client controls, so per-IP limits could be bypassed by sending a new value each time | Use `cf-connecting-ip` on Cloudflare; right-most XFF entry self-hosted (`src/server/auth/client-ip.ts`) |
| ~~Medium~~ fixed | With auto-approval on, a seller could re-publish a moderator-suspended listing by editing it (or escape via a draft save) | `SUSPENDED` status; edits only return it to review |
| Medium | Live messaging bus is in-process; on Workers, SSE pings only reach users on the same isolate (messages still persist; UI falls back to refresh) | Durable Object per conversation |
| ~~Medium~~ fixed | No SUPPORT role | `support` role with `support.handle` only; moderators no longer handle tickets |
| Low | Demo accounts share a published password — only seeded in development (seed refuses production) | Keep; documented |
| ~~Low~~ fixed | No CSP header | Per-request nonce CSP set by the Worker (`cf/worker.mjs`), `script-src 'self' 'nonce-…'`, `frame-ancestors 'none'`, violations reported to `/api/csp-report`. Emergency switch `VT_CSP_NONCE=off` (RUNBOOK §5) |
| ~~Medium~~ fixed 2026-12-13 | The assistant widget and the message thread crashed the whole page in current Chrome: an effect returned `scrollIntoView()`'s Promise, which React then called as a cleanup function (AUD-02) | Block-bodied effects, an error boundary around the widget, unit test `tests/unit/react-effects.test.ts` that rejects expression-bodied effects |
| Info | `npm audit --omit=dev` (2026-12-13): 7 advisories (3 high, 4 moderate), all in build/CLI tooling — terser via `@opennextjs/cloudflare`, `effect` via the Prisma CLI config loader. Neither runs in the deployed Worker's request path | Track upstream releases. `npm audit fix --force` would make breaking changes to OpenNext and Prisma, so it was not applied |

No secrets are committed (`.env`, `.data`, `.dev.vars*` ignored). Verification documents are never public.

## 6. Technical debt register

1. Cache Components disabled on Workers (OpenNext limitation) — pages render per request.
2. Prisma workerd client is patched at build time (`scripts/cf-build.mjs`) — re-check on Prisma upgrades.
3. `OfferStatus.CONVERTED` naming differs from spec `CONVERTED_TO_ORDER` — leave the enum (renaming is a breaking migration); map in API docs.
4. `pg` "client already executing a query" deprecation warning from the Prisma adapter.
5. **No staging environment again** (address answered 404 on 2026-12-29; the configuration is still in `wrangler.jsonc`). It was: `vintology-staging` Worker + Neon `staging` branch (schema-only, no customer data). Staging runs on Workers Free, whose 10 ms CPU limit causes intermittent 503s there; production currently fits but has little headroom (24–68 ms observed CPU per page is tolerated today). Workers Paid recommended.
6. ~~Analytics had no event source~~ — cookieless, aggregate-only counters (daily salted visitor hashes, deleted by cron). Bot filtering is user-agent based, so counts are approximate.
7. Test suite: on a heavily loaded machine an integration test occasionally hits the 120 s hook timeout (seen once in `resetDb`, not reproducible; 89/89 on rerun). Revisit if it recurs: per-test pool timeouts, or TRUNCATE with `lock_timeout`. Recurred 2026-12-13 as a 5 s interactive-transaction timeout in `marketplace.test.ts` under load (passes 18/18 alone).
8. Default RBAC grants for built-in roles live in code (`ROLES`) and in the DB; `seedRbac` is additive, so changes to defaults ship as migrations.
9. `decideRefund` and `resolveDispute` call the payment gateway inside a DB transaction (30 s limit). If the transaction rolls back after the gateway succeeds, the refund exists at the gateway but not here; Safepay has no idempotency key. Move to a record-first, call-after design before real card volume.
10. Non-PKR earnings cannot be paid out yet; a refund on a disputed, never-collected cash-on-delivery order is recorded although no money was captured.
11. Search uses `ILIKE '%…%'` (no trigram or full-text index), so it scans; fine at today's catalogue size.
12. Changing a payout bank account is audited and emailed, but does not ask for the password again.
13. Seller and admin totals (dashboards, customers, balances, ledger, payouts) add different currencies together and label them Rs.
14. Price filter and price sort use the list price, not the sale price.
15. Coupons and accepted offers are not given back when an unpaid order expires.
16. Cart: changing an option can leave two lines for the same option; adding more than 20 is capped without a message.

## 7. Roadmap (next phases)

Phases 1–7, 10 and 11 of Part 41 are substantially done (see §3). Remaining work, in order:

| Order | Phase | Scope | Exit check |
|---|---|---|---|
| A ✅ | Hardening (from 1) | SUPPORT role; shared rate limiting; `SUSPENDED` listing status; client-IP spoofing fix — migration `20261212133508`, 8 tests | Done 2026-12-12 |
| B ✅ | **8 — Trust & Reputation** | `reputation_events` (append-only, idempotency key, policy version), scoped scores (account / buyer / vendor / provider), `trust_levels` config, `badge_assignments`, deterministic recompute in cron, admin pages, `components/brand/TrustBadge` on cards, product, store, offers, messages | Done 2026-12-12 — migrations `20261212135226`, `20261212135657`; 10 tests |
| C ✅ | **9 — AI Support** | `AI` binding, configurable model, `/api/assistant` with server-side role resolution, ownership-checked tools (own orders/offers only), streaming, limits, `ai_usage_events`, escalation → support ticket, floating widget | Done 2026-12-12 — migration `20261212143726`; 19 tests |
| D1 ✅ | 10 gaps | Admin Brands; Staff & Roles editor (DB-backed permissions) | Done 2026-12-12 — migrations `20261212154350`, `20261212154423`; 12 tests |
| D2 ✅ | 11 | Live payment gateway + authenticated idempotent webhooks | Done 2026-12-12 — Safepay; migration `20261212173447`; 16 tests. Needs merchant secrets to go live |
| E | 12 — Production hardening ✅ | Staging worker + Neon branch, backup/rollback runbook, CSP, a11y pass, analytics events | Release checklist **passed 2026-12-13**: backup `backup-pre-hardening-20261212-2037` (counts verified); 110/110 tests; staging deployed + rollback drill (≈10 s each way); analytics migration applied to production (additive, user/vendor counts unchanged); production e9e5091f (previous good: f18d6755); production smoke all ✓; viewport check 320–2560 px all ✓ (17 pages × 6 widths); hero video plays with zero CSP violations; log tail 846 requests, 0 × 5xx — 2 abandoned RSC prefetches right after cutover (one at 353 ms CPU: see tech debt 5) and the known email plan restriction |
| F | Task 041 — AI email support | Support emails become cases, AI drafts, approval, escalation, reports ([EMAIL-SUPPORT.md](EMAIL-SUPPORT.md)) — migration `20261230090000_email_support` | Built and tested 2026-12-29: 172 unit and 253 integration tests. **Not released, mailbox not connected**: needs the owner's approval |
| G | Task 044 — Live chat | Chat with the AI, agents and Muse, Support Centre, Durable Objects ([LIVE-CHAT.md](LIVE-CHAT.md)) — migration `20261231090000_live_chat` | Built and tested 2026-12-29: 199 unit and 304 integration tests. **Not released, off by default**: needs the owner's approval |

All schema changes are additive migrations, applied to a Neon branch first, then production after review.
