# Vintology operations runbook

Releases, backups, rollback and incidents.

The rule throughout: **back up first, change staging before production, and verify with the scripts rather than by eye.**

---

## 1. Environments

| | Production | Staging | Local |
|---|---|---|---|
| URL | https://vintology.shop | https://vintology-staging.matrixxglobalstaging.workers.dev | http://localhost:3000 |
| Worker | `vintology` | `vintology-staging` (`--env staging`) | `next dev` |
| Database | Neon `main` branch (project `ancient-pond-22925736`) | Neon `staging` branch: schema only, **no customer data** | embedded Postgres :5433 |
| DB pool | Hyperdrive `d783d1df…` | Hyperdrive `2d71946b…` | direct |
| Uploads | R2 `vintology-uploads` | R2 `vintology-uploads-staging` | `public/uploads` |
| Email | Cloudflare Email Service | **none** (nothing is ever sent) | `/dev/mailbox` |
| AI assistant | Workers AI | none (assistant shows as unavailable) | Workers AI (remote) |
| Cards | Safepay once its secrets are set | sandbox test card (`VT_ENV=staging`) | sandbox test card |
| Cron | every minute | hourly | `npm run jobs` |
| Indexing | indexable | `X-Robots-Tag: noindex`; optional password (below) | n/a |

**Staging admin.** The account is `staging-admin@vintology.shop`. Its one-time password was saved to `Desktop/vintology-staging-login.txt` on the machine that set staging up. Sign in and change it.

**Lock staging with a password (recommended).** Run this, then reload staging and enter the token as the password (any user name):

```bash
npx wrangler secret put STAGING_ACCESS_TOKEN --env staging
```

Payment webhooks stay reachable. They are authenticated by their own signatures.

### Secrets (names only; values live in Cloudflare, never in git)

| Secret | Where | Purpose |
|---|---|---|
| `SAFEPAY_API_KEY`, `SAFEPAY_SECRET_KEY`, `SAFEPAY_WEBHOOK_SECRET` (+ optional `SAFEPAY_WEBHOOK_SECRET_PREVIOUS`) | production (and staging, with **sandbox** keys only) | hosted card payments |
| `ENQUIRY_KEY_CNC`, `ENQUIRY_KEY_THRIFT` | production | let our other websites send enquiries to the support desk ([ENQUIRIES.md](ENQUIRIES.md)) |
| `SUPPORT_FORWARD_TO` | production, **not set yet** | private inbox that keeps getting a copy of support emails ([EMAIL-SUPPORT.md](EMAIL-SUPPORT.md)) |
| `STAGING_ACCESS_TOKEN` | staging | staging password gate |

Variables (not secret) are in `wrangler.jsonc`:
- `APP_URL`
- `VT_ENV`
- `SAFEPAY_ENV`, which defaults to `sandbox`
- `VT_CSP_NONCE`, the emergency switch (see §5)

### Known platform limits

- **Workers Free plan: about 10 ms of CPU per request.** Rendering a page takes 20–70 ms.
  - Production currently gets away with it. The quiet staging worker does not, and returns intermittent 503s ("Worker exceeded CPU time limit").
  - **Workers Paid ($5/month) removes this.** It also lifts the email recipient restriction.
  - Until then, the check scripts retry 503 responses.
- **Neon point-in-time history is 6 hours** on the current plan. Anything older can only come from a backup branch, which is why every release takes one (§3).

---

### Google sign-in (Firebase)

"Continue with Google" on /login and /register appears only when all four variables are set: FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, FIREBASE_APP_ID. They are public web-app settings, not secrets, so they go in wrangler.jsonc "vars" (production and, separately, staging), never in source code. Setting FIREBASE_AUTH_DOMAIN also adds the Google sign-in sources to the Content Security Policy (cf/worker.mjs).

One-time setup, done by the owner signed in to the Google account that will own the project:
1. Firebase console: create a project, then Authentication > Sign-in method > enable Google.
2. Authentication > Settings > Authorized domains: add vintology.shop and www.vintology.shop (and the staging workers.dev host for staging).
3. Project settings > Your apps > add a Web app; copy apiKey, authDomain, projectId and appId into the four variables.
4. Build, deploy, then sign in with a test Google account at 375 px and 1280 px and confirm a new shopper account is created.

How it behaves: the server verifies each Firebase ID token itself (Google's keys, issuer, audience, expiry, Google provider, verified email, sign-in no older than 10 minutes) and then starts a normal Vintology session; Firebase keeps no session (in-memory only). A new Google user becomes a shopper with no password (they can set one with "Forgot password"). An existing account with the same email is linked. Staff accounts and accounts with two-step sign-in are refused and must use their password. Every link and Google sign-up is written to the audit log.

To switch it off: clear FIREBASE_AUTH_DOMAIN (or any of the four) and redeploy.

### Muse / MCP connector

Administrators with `settings.manage` create keys at **Admin → Connectors**. The agent connects to `https://vintology.shop/api/mcp` with `Authorization: Bearer <key>`.
- A key can cover the overview, orders (read only), listings, stores, reports, reviews and support. Refunds, payouts, commissions, disputes, customer and staff accounts and settings are deliberately out of reach.
- The key is shown once; only its hash is stored. Keys last 30 to 365 days, and at most 10 are active.
- To cut an agent off, revoke its key on the same page. It takes effect at once and needs no deploy.
- Every call is in **Admin → Audit log**. What a key can read, including support conversations, goes to the connected service.
- With `STAGING_ACCESS_TOKEN` set, staging's password gate also uses the `Authorization` header, so the connector cannot be tested there.

### Paid promotions

Off until the owner approves prices and a payment policy. Everything is in Admin → Promotions:

1. Type the prices under Plans and prices. Drafts are visible only there. The three packages also need placements and a number of days.
2. A Super Admin publishes the approved plans.
3. Under Status, write how sellers pay and switch on payments, then open promotions to sellers.

Each request goes: requested, awaiting payment, payment verified (needs finance access), approved, active, expired. The every-minute job starts and ends them. Switching promotions off removes every placement from the site at once and keeps the records; running time isn't paused.

**Commission** is off unless Admin → Settings → "Charge commission on new sales" has been saved as on. Before turning it on, update the wording on the sell, about, seller centre, seller guidelines and terms pages.

**Task 040 release.** Back up, apply `20261229120000_promotions` **before** deploying the code (the new code reads the new columns), deploy, then check that `http://vintology.shop` redirects and that the commission setting is as the owner wants. To roll back, return to the previous Worker version (§5); the migration only adds things, so the old code keeps working and the tables can stay.

### Email support

Customer emails to support@vintology.shop as cases in Admin → Email support, with AI drafts that a person approves. **Not connected yet**: [EMAIL-SUPPORT.md](EMAIL-SUPPORT.md) has the activation checklist and rollback.

**Task 041 release.** Back up, apply `20261230090000_email_support` **before** deploying the code, then deploy. The migration only adds tables, so the previous Worker version keeps working. Deploying alone changes nothing for customers: email keeps going to the private inbox until the routing rule is changed.

### Live chat

Chat with the AI, the team and Muse in Admin → Live chat. **Off and not released yet**: [LIVE-CHAT.md](LIVE-CHAT.md) has the activation checklist.

**Task 044 release takes two deploys.** A Worker can't be rolled back to a version from before its Durable Object class existed, so the class goes out on its own first. Apply `20261231090000_live_chat` before the code. To stop the chat, switch it off under Settings and Muse; that needs no deploy.

## 2. Release checklist

This is the Phase 12 exit gate. Copy it into the PR or release note and tick every line.

**Before deploying**
- [ ] `npm run typecheck` and `npm run lint` are clean.
- [ ] `npm test` passes. It's the full integration suite; it takes about 8–10 minutes, so run it in the background if needed.
- [ ] New migrations are **additive only**: no `DROP`, no `ALTER … DROP`, no type narrowing, no `NOT NULL` without a default. Anything else needs the owner's written approval and its own plan.
- [ ] Backup: `npm run db:backup -- <release-name>`. This creates `backup-<release>-<timestamp>` and verifies it (§3).

**Staging**
- [ ] Apply migrations to staging. Use the staging branch's connection string from `npx neonctl connection-string staging --project-id ancient-pond-22925736`, and keep it out of logs:
  ```bash
  DATABASE_URL="$STAGING_URL" npx prisma migrate deploy
  ```
- [ ] Build once with `npm run cf:build`, then deploy staging: `npx wrangler deploy --env staging`.
  - Set `NEXT_PUBLIC_TURNSTILE_SITE_KEY` in the shell **before building**. It is copied into the browser code at build time; without it the sign-in, sign-up and password forms have no Turnstile widget and production rejects them. Check: `grep -rl "$NEXT_PUBLIC_TURNSTILE_SITE_KEY" .open-next/assets` must list files.
- [ ] Run the checks against staging:
  ```bash
  npm run smoke -- <staging-url> --staging
  npm run check:browser -- <staging-url>
  ```
  The browser check verifies, page by page, that there are:
  - no CSP violations
  - no uncaught errors
  - every page hydrates
  - no accessibility errors
- [ ] **Responsive gate** (release-blocking, see [RESPONSIVE.md](RESPONSIVE.md)): `npm run check:browser -- <staging-url> --viewports`. At 320, 375, 768, 1280, 1920 and 2560 px it checks for:
  - horizontal overflow
  - touch targets under 24 px on mobile

  Also inspect every page this release changed at mobile, tablet and desktop widths, and exercise its workflow.
- [ ] Click through the money paths on staging:
  - sign up
  - add to cart
  - check out with the test card
  - the seller sees the order
  - the admin sees it

**Production**
- [ ] Apply migrations to production. It's the same command with the production URL, retried if Neon is waking up (P1001).
- [ ] Deploy the **same build**: `npx wrangler deploy`. Write down the new version id.
  - If your default Wrangler login is a different Cloudflare account, use a saved profile. `wrangler deploy` hands over to OpenNext, which ignores `--profile`; `OPEN_NEXT_DEPLOY=true` skips that step (nothing is lost, because this project has no incremental cache):
    `OPEN_NEXT_DEPLOY=true CLOUDFLARE_ACCOUNT_ID=<account id> npx wrangler deploy --profile <profile> --env=""`
  - A deploy that ends in `fetch failed` has not released anything. Confirm with `npx wrangler deployments list`, then run it again.
- [ ] Run the checks against production:
  ```bash
  npm run smoke -- https://vintology.shop
  npm run check:browser -- https://vintology.shop
  ```
- [ ] Watch errors for about 5 minutes: `npx wrangler tail vintology --format pretty`.
- [ ] Record in the release note:
  - the version id
  - the backup branch name
  - the migrations applied
  - the check results

---

## 3. Backups

**Take one before every schema change and every release:**

```bash
npm run db:backup -- pre-payments     # -> backup-pre-payments-20261213-0930, then verified
npm run db:backup -- --verify <branch> # re-check any backup branch
```

- A backup is a Neon branch of `main` at that instant. It's copy-on-write and instant, and production is untouched.
- Verification connects to both databases and compares row counts for the key tables: users, vendors, listings, orders, payments, ledger, offers, reviews and audit log.
- **Retention:** keep the last 5 release backups. Deleting older ones is destructive, so the owner approves it explicitly:

  ```bash
  npx neonctl branches list --project-id ancient-pond-22925736
  npx neonctl branches delete <old-backup> --project-id ancient-pond-22925736
  ```

---

## 4. Restoring data

### a) A few rows were damaged (bad admin action or bug)

Production stays online. Read the correct rows from the backup branch and write them back with a reviewed SQL script. Steps:

1. Get the backup's connection string:
   ```bash
   npx neonctl connection-string <backup-branch> --project-id ancient-pond-22925736
   ```
2. Export the affected rows:
   ```bash
   psql "$BACKUP_URL" -c "\copy (SELECT * FROM listings WHERE id IN (...)) TO 'rows.csv' CSV HEADER"
   ```
3. Write and review an `UPDATE`/`INSERT … ON CONFLICT` script.
4. Run it in a transaction on production. Log what was done in the audit log or the incident note.

### b) The whole database must go back (last resort)

This **replaces production data** with the backup, so everything written since the backup is lost. Only the owner can approve it. Steps:

1. **Stop writes.**
   - Fastest: `npx wrangler rollback` to a build that shows a maintenance page, if you have one.
   - Otherwise accept that writes during the restore will be lost.
2. Take a backup of the *current* state first, even though it's broken:
   ```bash
   npm run db:backup -- before-restore
   ```
3. Restore, keeping the old state as a branch:
   ```bash
   npx neonctl branches restore main <backup-branch> --preserve-under-name main-before-restore-<date> --project-id ancient-pond-22925736
   ```
4. Run the smoke test. Hyperdrive needs no change, because the endpoint stays the same.

The Neon console offers the same as "Restore" on the `main` branch, with point-in-time restore within the 6-hour window.

---

## 5. Rolling back a release

### Code (takes seconds)

```bash
npx wrangler deployments list                          # find the last good version id
npx wrangler rollback <version-id> -m "reason"         # production
npx wrangler rollback <version-id> -m "reason" --env staging
```

- **Rollback does not undo migrations.** It doesn't need to: because migrations are additive, the previous code runs fine on the newer schema.
- If a migration itself is the problem, fix it forward with a new migration. Never hand-edit an applied one.
- **Drill, 2026-12-13 (staging):** rolled 6cd15865 back to 13b3b198 and forward again. Each switch took effect in about 10 seconds; verified with a file that exists only in the newer build (`/hero/hero-desktop.webp`: 404 on the old version, 200 on the new). Add `-y` to skip the confirmation prompt when scripting.

### CSP emergency switch

If the nonce CSP ever blocks something critical, redeploy the current build with the old, looser policy, which comes from `next.config.ts`:

```bash
npx wrangler deploy --var VT_CSP_NONCE:off
```

Plain `npx wrangler deploy` turns it back on.

### Drill (do this when the release process changes)

1. Deploy to staging and note the version.
2. Run `wrangler rollback` to the previous version.
3. Check that the smoke test shows the old behaviour.
4. Roll forward, and confirm the smoke test passes again.

The last drill is recorded in `docs/AUDIT.md`.

---

## 6. Incidents

| Symptom | First move |
|---|---|
| Card payments misbehaving | **Admin → Payment gateway** shows the review queue and webhook events. To switch Safepay off at once: `npx wrangler secret delete SAFEPAY_SECRET_KEY`. Checkout then hides it. Webhooks for existing payments keep failing safely until it's restored. |
| Wrong payment amounts or double charges | They are held in **Admin → Payment gateway → Needs review**. Refund in the Safepay dashboard, then mark them handled with the reference. |
| Emails not arriving | Check `npx wrangler tail` for `E_RECIPIENT_PLAN_RESTRICTED` (plan limit; see §1) or `[outbox] sending paused`. Mail stays queued and is retried. |
| AI assistant misbehaving or costly | **Admin → AI assistant → turn off**. It takes effect immediately and needs no deploy. |
| 503s across the site | Run `npx wrangler tail vintology`: "exceeded CPU" means the plan limit (§1); database errors mean checking Neon status / Hyperdrive. Roll back if it started with a release. |
| CSP violations in logs | `npx wrangler tail vintology \| grep "\[csp\]"`. Each line names the page, the blocked resource and the directive. |
