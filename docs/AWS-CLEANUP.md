# Code cleanup for AWS deployment

Owner-approved 2026-12-21. Goal: clean the code, deploy to AWS staging first,
test there, and only then point the Namecheap-registered domain at AWS.
The domain stays registered at Namecheap; only DNS/nameservers change at
cutover. Nothing here deploys to production by itself.

## Phase 1 — this branch (`clean-aws-deploy`)

- [x] Lockfile regenerated: `package.json` and `package-lock.json` were out of
      sync, so `npm ci` failed. Fresh install now works.
- [x] Lint clean (was 2 errors, 2 warnings); Node `>=22` pinned in `engines`.
- [x] Production Node build fixed: BOM removed from `package.json` (broke
      Turbopack) and `usePathname` components wrapped in Suspense for Cache
      Components prerendering — the AWS (non-Cloudflare) build now passes.
- [x] Turnstile actually wired: widget rendered on login, signup and
      forgot-password; server fails closed in production when the secret is
      missing or a test key; tokens for other hostnames are rejected;
      Cloudflare Worker CSP allows the Turnstile sources.
- [x] Unpaid orders cannot be confirmed/shipped: only COD confirms from
      `PENDING_PAYMENT`. Admins can mark only verified bank transfers as
      paid; hosted gateways confirm via webhook/reconciliation.
- [x] Bank transfer hidden until `BANK_TRANSFER_DETAILS` is configured, and
      the details are shown to the buyer. No more "escrow account" wording.
- [x] Sandbox test card only in local dev / `VT_ENV=staging`, never on the
      live domain. The old `VT_ENABLE_SANDBOX_PAYMENTS` flag is gone.
- [x] AWS staging safety: `sst.config.ts` refuses the `production` stage,
      private documents get their own private S3 bucket (public media bucket
      stays public), region moved to Singapore (`ap-southeast-1`, same as
      Neon), CI/OIDC deploys no longer break on the local AWS profile, and
      the deploy workflow refuses non-staging stages.
- [x] CI runs tests as well as lint/typecheck/build, with least-privilege
      permissions.
- [x] `next/image` allows S3/CloudFront upload URLs on the AWS runtime.

Before the first staging deploy from this branch:

1. Set the SST secrets for the stage (`DatabaseUrl`, Firebase, Turnstile —
   real keys, Safepay sandbox) — see `docs/AWS-SECRETS.md`.
2. Set `VT_APP_URL` to the staging URL (and the `VT_STAGING_APP_URL`
   repository variable for CI deploys).
3. Verify the SES domain identity + DKIM in `ap-southeast-1`; SES stays in
   sandbox (verified recipients only) until production access is granted.
4. Add an EventBridge Scheduler cron for the maintenance jobs on AWS —
   staging currently has no cron, so email outbox / offer expiry /
   auto-completion do not run there yet.

## Phase 2 — before real money on AWS (not in this branch)

- [ ] Unified idempotent refunds: cancellation/dispute refunds must reach the
      buyer through the gateway (or a tracked manual task), with a cumulative
      cap so an order can never refund more than was captured.
- [ ] Partial multi-vendor capture reconciliation (cancelled portions
      refunded/flagged; pre-confirmed orders credited).
- [ ] Platform-coupon refund reversal so sellers cannot withdraw the
      platform-funded discount after a refund.
- [ ] Stock versioning / delta adjustments so edits cannot resurrect sold
      unique items; reactivation gated on approved vendor + moderation.
- [ ] Counsel-approved Terms/Privacy/Returns replacing the template text,
      and trust claims qualified by payment method and seller type.
- [ ] Email-verification gates for selling/messaging/payouts; Google-link
      password/session invalidation.
- [ ] Production AWS config as its own reviewed change: live Safepay keys,
      domain + ACM certificate, Route 53 DNS (domain stays at Namecheap),
      CloudWatch alarms, budget alarm, backup/restore drill.
