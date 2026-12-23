# AWS + Cloudflare deploy, Stripe, multi-currency

Architecture: AWS (Lambda + CloudFront via SST, S3, SES, EventBridge jobs)
behind Cloudflare (DNS, proxy, TLS Full (Strict), WAF). Neon Postgres stays.
Budget: $20/month AWS Budget alert (alert only, not a hard cap).

Payments: PKR → Safepay; USD/CAD/GBP → Stripe hosted Checkout (Canadian
account, CAD settlement). One order = one currency, charged as listed.
Display switcher (PKR/USD/CAD/GBP) converts approximately for display only
(`NEXT_PUBLIC_FX_RATES_JSON` overrides static fallback rates).

Official mail: support@vintology.shop (Cloudflare Email Routing → Outlook),
shown on /contact and in the footer.

## Secrets (names only; set per stage with `sst secret set --stage <stage>`)

DatabaseUrl, FirebaseApiKey, FirebaseAuthDomain, FirebaseProjectId,
FirebaseAppId, TurnstileSiteKey, TurnstileSecretKey, CfAnalyticsToken,
SafepayApiKey, SafepaySecretKey, SafepayWebhookSecret,
StripeSecretKey, StripeWebhookSecret. Plus BANK_TRANSFER_DETAILS env if used.

Staging uses Safepay sandbox + Stripe **test** keys; production uses live keys.

## Staging first

1. `npx sst deploy --stage staging` (set VT_APP_URL to the staging URL).
2. Stripe test-mode webhook → `https://<staging>/api/payments/webhook/stripe`
   (events: checkout.session.completed, async_payment_succeeded/failed,
   expired, charge.refunded). Safepay sandbox webhook likewise.
3. QA: PKR listing → Safepay; USD/CAD/GBP listing → Stripe test card;
   mixed-currency cart is blocked; display switcher converts with ≈;
   jobs cron runs (CloudWatch Logs); SES sandbox limits understood.

## Production cutover

1. SES: verify vintology.shop identity + DKIM CNAMEs in Cloudflare DNS,
   request production access early (approval can take ~24h).
2. `VT_CONFIRM_PRODUCTION=1 npx sst deploy --stage production`
   (guard refuses without the explicit flag). Verify SST domain/ACM
   behaviour; add ACM validation records in Cloudflare.
3. Stripe live webhook → `https://vintology.shop/api/payments/webhook/stripe`;
   Safepay live webhook → `https://vintology.shop/api/payments/webhook/safepay`.
4. Cloudflare: point apex/www proxied CNAMEs at the CloudFront domain
   (replace Workers `100::` placeholders), SSL **Full (Strict)**,
   Always Use HTTPS on, WAF managed rules + rate limit on /api/* and auth.
   Do NOT touch MX/SPF/DKIM/DMARC email records.
5. Origin lockdown: Cloudflare Transform Rule injects secret header
   `X-Origin-Verify`; reject requests without it (app middleware or
   CloudFront Function) so the CloudFront domain can't bypass Cloudflare.
   (Not yet implemented in code — do before/at cutover.)
6. Live test purchase + refund in each currency path; smoke test;
   CloudWatch alarms (5xx, Lambda errors). Keep Cloudflare Workers
   deployment ≥7 days for rollback (revert DNS records).

## Known gaps / unverified

- AI assistant used Workers AI; on AWS it falls back to offline.
- next/image optimisation via Cloudflare Images is absent on Lambda.
- SST domain + Cron APIs not yet exercised by a real deploy.
- Stripe `charge.refunded` webhook carries a charge id, not the Checkout
  Session id used as providerRef — refund reconciliation relies on
  fetchPayment; verify in staging.
