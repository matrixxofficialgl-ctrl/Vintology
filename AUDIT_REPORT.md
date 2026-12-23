# Vintology — Complete Website Audit Report

Date: 2026-12-23 · Baseline: `main` @ `eb43e1c` (PR #9/#10/#11/#20) · Branch: `feat/master-audit-hardening`
Method: 4 parallel read-only audit slices (codebase/DB/deploy, OWASP auth/API, UI/SEO/links, functional/performance/tests) + coordinator verification and fixes. Live site runs an older build; findings are against code unless stated. No production deploy, DNS, data deletion, or credential rotation was performed. Payments kill-switch remains OFF in production until deliberately enabled. NTN remains blank per owner instruction.

## Inventory
- 329 tracked files, ~24.8k LOC non-generated, 92 pages (79 static, 13 dynamic), 9 API/route handlers (+1 health added), 81 Prisma models, 20 test files.
- Stack: Next.js 16.5 / React 19 / TypeScript strict / Prisma 7 + Postgres (Neon) / Tailwind 4 / Firebase Auth (Google) / Cloudflare Workers (prod) + SST/AWS Lambda (staging path) / Stripe (USD/CAD/GBP) + Safepay (PKR).
- Links: 257 href occurrences, 0 empty, 0 unmatched static internal paths (4 conditional dead `#` links found and fixed).
- Metadata: all 92 pages export metadata; all 65 private/auth pages noindex; 21 indexable static pages self-canonical.

## Findings by severity

### Critical (fixed)
| # | Finding | File | Root cause | Fix | Verification |
|---|---|---|---|---|---|
| C1 | Multi-currency amounts treated as PKR: USD cart charged $250 delivery, free shipping at $10,000, Rs500 coupon = $500, ledger balances merged across currencies | `domain/pricing.ts`, `services/cart.ts`, `services/ledger.ts`, checkout/cart UI | Minor units carried no currency; single PKR constants | Currency-keyed delivery fees/thresholds (PKR 250/600, USD 5/12, CAD 7/16, GBP 4/10; free-ship 10,000/50/70/40), coupon `currency` column + enforcement, balances grouped by currency (payout view PKR-scoped), currency threaded through cart/checkout labels | `tests/unit/pricing-currency.test.ts`; typecheck/build |

### High (fixed)
| # | Finding | File | Fix |
|---|---|---|---|
| H1 | CI never ran tests; `feat/**` branches got no push CI; audit non-blocking | `.github/workflows/ci.yml` | Test job (unit + integration w/ Postgres service), `feat/**`, permissions/concurrency/timeouts |
| H2 | Three job runners drifted; AWS/local missed outbox/reputation/analytics; no per-job isolation | `jobs-handler.ts`, `scripts/jobs.ts`, cron route | Single shared `src/server/jobs.ts` `runJobs()` with per-job try/catch |
| H3 | Sandbox card could register with live keys if VT_ENV mis-set | `payments/index.ts` | Sandbox disabled when live Stripe/Safepay keys present + loud log |
| H4 | SST `removal:"remove"` + uploads versioning off | `sst.config.ts` | Retain on production stage, versioning on |
| H5 | Dispute test failing: PAID→DISPUTED rejected; naive fix would release earnings for unshipped orders | `domain/order-state.ts`, `services/orders.ts` | Dispute allowed PAID…DELIVERED; `disputes.previousStatus` recorded; release returns to pre-dispute status; sales-count double-increment guard |
| H6 | Platform-coupon refund leaked discount to seller | `services/ledger.ts` | Proportional PLATFORM_PROMOTIONS reversal leg |
| H7 | Stripe hosted session not idempotent, ~24h expiry vs 60-min stock window | `payments/stripe.ts` | Idempotency-Key per attempt, `expires_at` +60min |
| H8 | Muted text 3.43:1, focus ring 2.71:1, invisible radio-card focus (WCAG AA fail) | `globals.css`, checkout/listing forms | ink-4/warning darkened to AA, gold-ink focus outline, focus-within rings, scroll-padding |

### Medium (fixed)
Atomic login lockout increment; streaming body caps (webhook/assistant/escalate/csp) + malformed-Origin 403; coupon guessing rate limit (20/hr); review hidden only after 3 distinct reporters; open redirect `returnTo` via `safeNext`; single `appUrl()` helper (no localhost canonicalisation in prod, no `//` URLs); `/api/health`; dead `#` links removed; image-link accessible names; trust chips no longer stray tab stops; user-menu label/Esc/focus-return; header counts announced; screening digit phrases (`7A quality`, `18+ content`) now match; unit tests runnable without DB (`npm run test:unit`).

### Medium/High (documented, not fixed here — see PRODUCTION_CHECKLIST)
Staff MFA absent; AWS client-IP behind CloudFront (shared rate-limit buckets) + AWS staging gate; unverified-email account powers + seller auto-approval inconsistency; gateway refunds inside DB transactions (Safepay refund non-idempotent); partial-vendor cancellation capture share; refund-after-payout negative balance/clawback; payout destination stores IBAN last-4 only; backup automation/RPO; Worker CPU 1102 (uncached SSR + per-query connection churn + write-on-read views + dynamic 45k sitemap); sitemap splitting/thin category URLs; OG/Twitter completeness; form error association outside auth; touch targets <44px pervasive.

### Verified good
scrypt + dummy-hash timing, hashed single-use tokens, reset revokes sessions, Turnstile fail-closed, Postgres rate limiter, IDOR ownership in-query, admin permission gates, Prisma parameterisation, webhook HMAC + reconciliation + idempotency, cumulative refund caps, KYC payout gates, kill-switch fail-closed, no secrets in repo/history (pattern grep), money Decimal(14,2), 63 transactions, conditional stock decrement.

## Files removed / modified / added
- Removed: `src/components/listing/sticky-buy-bar.tsx` (dead code, never imported).
- Added: `src/lib/app-url.ts`, `src/server/body.ts`, `src/server/jobs.ts`, `src/app/api/health/route.ts`, `vitest.unit.config.ts`, `tests/unit/order-state.test.ts`, `tests/unit/pricing-currency.test.ts`, migrations `20261223160000_dispute_previous_status`, `20261223161000_coupon_currency`, 5 report files.
- Modified: 44 files (see git diff). Dependencies: none added/removed; `test:unit` script added.
