# Safepay Payment Integration: Activation Guide

## Current state

Safepay hosted checkout is FULLY IMPLEMENTED. Cards and wallets work in the
sandbox today. The integration is hidden at checkout until three secrets are set.

The following has NOT been tested against a live Safepay merchant account:
- Refund API authentication (admin refunds).
- Webhook HMAC signature algorithm (SHA-512 vs SHA-256 accepted by Vintology;
  verify which Safepay uses for your account).

Both must be verified in sandbox before going live.

## What you need

Apply for a Safepay merchant account at https://getsafepay.com.

Safepay will give you:
- An API key (merchant identifier).
- A secret key (server-to-server calls).
- A webhook shared secret (HMAC verification).

## Step 1 — Set secrets in Cloudflare (production)

Run these once from your terminal (requires `npx wrangler login` first):

```bash
npx wrangler secret put SAFEPAY_API_KEY
npx wrangler secret put SAFEPAY_SECRET_KEY
npx wrangler secret put SAFEPAY_WEBHOOK_SECRET
```

Enter the value when prompted. These are stored encrypted in Cloudflare and are
never visible after entry.

## Step 2 — Set SAFEPAY_ENV to production

In wrangler.jsonc, the top-level vars already have:
  "SAFEPAY_ENV": "sandbox"  (the default)

Change this to "production" once you have live keys and have passed sandbox testing:
```jsonc
"SAFEPAY_ENV": "production"
```

Do NOT set this before testing with sandbox keys.

## Step 3 — Configure the webhook in Safepay dashboard

In your Safepay merchant dashboard, set the webhook URL to:
  https://vintology.shop/api/payments/webhook/safepay

Events: at minimum, payment.captured, payment.failed.

## Step 4 — Sandbox testing checklist

Before switching to production keys:
- [ ] Place an order and complete checkout with the Safepay sandbox test card.
- [ ] Confirm the seller sees the order as PAID.
- [ ] Confirm the admin ledger shows the sale and commission.
- [ ] Issue a refund from Admin → Payment gateway and confirm it appears in the
      Safepay sandbox dashboard.
  NOTE: If the refund API authentication fails, the admin will see
  "provider rejected". Finance must refund from the Safepay dashboard manually
  until this is verified.
- [ ] Trigger a webhook from the Safepay sandbox and confirm it is accepted (200)
      and idempotent (a second delivery changes nothing).
- [ ] Test the 60-minute expiry: leave an order unpaid and confirm it is
      cancelled and stock is restocked after the cron runs.

## Step 5 — Staging keys (optional but recommended)

For the staging environment, set sandbox keys separately:
```bash
npx wrangler secret put SAFEPAY_API_KEY --env staging
npx wrangler secret put SAFEPAY_SECRET_KEY --env staging
npx wrangler secret put SAFEPAY_WEBHOOK_SECRET --env staging
```

The staging wrangler.jsonc already has VT_ENABLE_SANDBOX_PAYMENTS=1 set, which
makes the dev sandbox card available even without Safepay keys.

## Status

BLOCKED — waiting for owner to obtain Safepay merchant credentials.
Sandbox tests must pass before SAFEPAY_ENV is set to "production".