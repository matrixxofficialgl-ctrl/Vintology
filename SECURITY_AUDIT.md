# Vintology — Security Audit (OWASP, 2026-12-23)

Baseline `eb43e1c`, branch `feat/master-audit-hardening`. No critical/high auth-bypass, IDOR, injection, or webhook-forgery found. No secrets printed or found in repo/history (pattern grep: only comments/fake test values/localhost).

## Verified controls
- Passwords: scrypt N=16384,r=8,p=5, dummy-hash timing equalisation, min-10 letter+non-letter.
- Sessions/tokens: 256-bit hashed session/verify/reset tokens, single-use race-guarded consume, 30-min reset / 24h verify, reset revokes all sessions, prior-token invalidation.
- Google login: RS256 pinned, JWKS, aud/iss/exp/iat/auth_time, email_verified, provider check, pre-hijack link protection (unverified password nulled, sessions revoked), staff/2FA refused.
- Turnstile fail-closed in prod, action/hostname binding. Postgres shared rate limiter (hashed keys, atomic upsert).
- AuthZ: 23 admin pages permission-gated + service-layer `requirePermission`; IDOR ownership in-query (non-party = 404); staff-role rules (no self-grant, last-super-admin lock).
- API: zod validation, CSRF origin checks on cookie routes + Next action origin checks, generic errors, `poweredByHeader` off, CSP nonce on Cloudflare (frame/object/base/form locked), HSTS 2y.
- Webhooks: Stripe HMAC raw body, 5-min tolerance, multi-v1 rotation, event idempotency, server re-fetch + amount/currency reconciliation. Safepay HMAC + idempotency.
- Payments: kill-switch fail-closed (unset = OFF in prod), sandbox double-gated (now also live-key gated), cumulative refund caps, KYC at payout request + payment.

## Fixed in this branch
Atomic lockout increment (parallel-guess race); streaming body caps on webhook/assistant/escalate/csp-report + uploads pre-check (chunked-body DoS); malformed Origin 500→403; coupon-guessing rate limit; single-report review suppression → 3-reporter threshold; open redirect in `saveListingAction`; sandbox card disabled with live keys; dispute-release earnings path closed.

## Open findings (severity · item · owner action)
- **Medium · No staff MFA** — phished super-admin = full control; remember-me slides without absolute cap; no `__Host-` cookie prefix; password change doesn't rotate kept session. Fix before payments-on: TOTP/passkey for staff, 90d absolute cap, rotation.
- **Medium · AWS client IP** — CloudFront→Lambda takes edge IP; per-IP buckets become global (self-DoS); AWS staging has no access gate; default staging APP_URL example.com. Fix at AWS cutover: trust cf-connecting-ip only with origin lockdown secret/mTLS.
- **Medium · Unverified email powers** — checkout/offers/messages ungated; seller intent auto-APPROVED vs become-seller gate. Require verified email before checkout/sell.
- **Medium · Enumeration/DoS trade-offs** — LOCKED/SUSPENDED distinct responses, signup "already exists", forgot timing. Documented; generic responses optional.
- **Medium · Refunds in DB transactions** — gateway success + tx rollback = unrecorded refund; Safepay refund non-idempotent. Two-phase refund design needed.
- **Low** — external listing image URLs (any https), EXIF/GPS in uploads, no re-encode; R2 public+private same bucket (verify public access off); admin update actions without zod (tags/labels); VendorMember.role ignored; payout bank change no re-auth/audit; category cycle; Google replay window 10min; tokens in URLs + analytics beacon query check; Node-runtime CSP `unsafe-inline` scripts; SST secrets as Lambda env; dev mailbox NODE_ENV gate.

## Test evidence
Auth/Google/hardening/audit-payments/firebase/turnstile/rate-limit: 48 integration+unit tests executed green by audit slice against throwaway Postgres. 24-case login/signup matrix: 10 covered, 8 partial, 6 missing (session lifecycle, change-password, schema validation, HTTP-layer) — see TEST_RESULTS.md.
