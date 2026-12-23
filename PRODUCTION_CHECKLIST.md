# Vintology — Production Readiness Checklist (2026-12-23)

## Acceptance criteria
- [x] No known critical vulnerability unresolved (currency critical fixed; payments still OFF)
- [ ] No known high unresolved — remaining highs are launch-gated below (MFA, AWS IP, refund tx design, backup automation)
- [x] Auth/authz work (Google, password, reset, verify; IDOR clean) — staff MFA pending
- [~] Login/signup tested (10/24 covered, 8 partial, 6 missing; staging e2e pending)
- [ ] All critical user journeys pass on staging (secrets/deploy pending)
- [x] No critical broken links (150/150 prior crawl; dead `#` fixed)
- [x] Production build, lint, typecheck pass; unit 88/88; CI now runs tests
- [x] SEO fundamentals (metadata/canonical/robots/sitemap/JSON-LD; OG/sitemap-scale improvements open)
- [~] Mobile/desktop layouts (code-audited; device/axe pass pending; AA contrast/focus fixed)
- [x] Sensitive info protected (no secrets in repo; private docs bucket; NTN blank, nothing invented)
- [x] Business functionality preserved (no mock replacements; additive migrations only)

## GO / NO-GO
- **GO**: merge this branch (CI only, no prod deploy on merge), staging deploy with payments OFF.
- **NO-GO**: production payments until every gate below passes. Live site still older build.

## Gates before PAYMENTS_ENABLED=true
1. Deploy merged main to staging (AWS) + migrations `20261223060000`, `20261223130000`, `20261223160000`, `20261223161000`; smoke + browser-check + e2e order/refund/dispute/support with Stripe test + Safepay sandbox.
2. Multi-currency completion: commission fixed fees, search currency scope, assistant context, payout per-currency, finance/order label sweep; regression tests.
3. Staff MFA (TOTP/passkey) + session absolute cap/rotation.
4. Verified-email gate for checkout/selling; seller approval consistency.
5. AWS client-IP correctness + staging access gate + origin lockdown (Cloudflare-only) + Full (Strict) SSL/WAF/rate limits; narrow deploy IAM role from AdministratorAccess.
6. Two-phase gateway refunds (Safepay idempotency), partial-cancel capture share, refund-after-payout clawback, payout destination full details + owner-only change + cooling-off.
7. NTN/legal identity added by owner; counsel spot-check of policies; Stripe payout bank fixed + profile (public profile updated 2026-12-23; MCC/legal name/bank still open).
8. Backup automation (scheduled + off-Neon export + restore drill); CloudWatch alarms; error tracking; health endpoint monitoring (`/api/health` added).
9. Firebase authorised domains vintology.shop + www + staging; Search Console sitemap submission; SES production access + DKIM verified.
10. Worker CPU: cache public catalogue/anon pages or hash CSP, React `cache()` product fetch, bot-check view writes, split sitemap; verify with Cloudflare CPU-by-route under crawl.

## Rollback
Keep Cloudflare Workers deploy ≥7 days post-cutover; additive migrations only; payments kill-switch `PAYMENTS_ENABLED=false` stops new payments while webhooks/refunds continue; DNS revert to Workers placeholders documented in runbook. DB schema rollback is forward-fix only — backup before every migration.
