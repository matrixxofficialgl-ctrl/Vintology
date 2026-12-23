# Vintology — Test Results (2026-12-23)

## Executed in this audit (evidence, not claims)
| Suite | Command | Result |
|---|---|---|
| Typecheck | `npm run typecheck` | Pass (multiple runs, final clean) |
| Lint | `npm run lint` | Pass, exit 0 (~41–147s; generated Prisma in scope) |
| Unit | `npm run test:unit` (new DB-free config) | **88/88 pass**, 11 files (83 baseline + dispute transitions ×2 + pricing currency ×2 + screening digit phrases ×1) |
| Integration slice | auth, google-sign-in, hardening, audit-payments, firebase-token, turnstile, rate-limit-config vs throwaway Postgres (`TEST_DATABASE_URL`) | **48/48 pass** (audit slice; dispute test green only with order-state fix) |
| Production build | `npm run build` (Node runtime, placeholder DATABASE_URL/APP_URL) | Pass, full route table |
| Prisma | `prisma validate`, `prisma generate` | Pass |
| Links/routes | static enumeration script | 92 pages, 257 hrefs, 0 empty/unmatched (4 conditional `#` fixed) |
| Live crawl (prior, PR #11) | 150/150 URLs 200, zero broken internal links | Live = older build |

## Not executed / why
- Full integration suite locally: embedded Postgres refuses root (`id: 'postgres': no such user`), 0 tests, misleading exit 0. Now runs in CI with Postgres service (this branch). Local workaround: `TEST_DATABASE_URL` to a real Postgres.
- `npm audit`: registry returned 403 policy_denied in sandbox; CI runs it non-blocking. Vulnerability state unverified here.
- E2E/browser: no Playwright/Cypress in repo. `scripts/smoke.mjs` + `scripts/browser-check.mjs` exist, not in CI, need a deployed staging + secrets. Authenticated UI journeys, mobile/tablet rendering, axe/Lighthouse, Core Web Vitals: not executed — staging QA required.
- Live payment e2e (Stripe test / Safepay sandbox), webhook delivery, SES sending: staging secrets pending; payments remain OFF.

## Login/signup 24-case matrix (summary)
Covered+executed 10 (valid signup, duplicate email, verify token, wrong password, lockout, Google create/link/pre-hijack/staff-refusal/token forgery). Partial 8 (seller intents, rate-limit/Turnstile action-level, cookie attrs, timing, forgot equality, reset revocation/expiry). Missing 6 (schema validation, verify expiry/reuse, suspended password login, logout/session lifecycle, change-password, CSRF/open-redirect/race tests). Tests call services directly; rate limits disabled in test env.

## Known failing → fixed
`audit-payments` dispute refund: PAID→DISPUTED rejected by state table. Fixed via dispute-from-PAID…DELIVERED + previousStatus release guard (see REMEDIATION_REPORT #6). No tests weakened or removed; 5 tests added.

## Recommendations
CI test job added this branch. Next: Playwright money-path e2e on staging, coverage floor on `src/server/services` + `src/domain`, multi-currency/platform-coupon/refund-after-payout regression tests before payments-on, browser-check on signed-in routes + axe.
