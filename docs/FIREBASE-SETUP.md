# Firebase Google Sign-In: Configuration Guide

## What you need to do

Google sign-in is fully implemented in the codebase. It stays hidden on /login and
/register until you set four environment variables. No code changes are required.

## Step 1 — Create a Firebase project

1. Go to https://console.firebase.google.com and sign in with the Google account that
   will own the Vintology Firebase project.
2. Click "Add project". Name it "Vintology" (or any name you prefer).
3. Disable Google Analytics when prompted (not needed).

## Step 2 — Enable Google sign-in

1. In Firebase Console: Authentication → Sign-in method → Google → Enable.
2. Set a support email address (your email is fine).
3. Save.

## Step 3 — Add authorised domains

1. Authentication → Settings → Authorised domains.
2. Add: `vintology.shop`
3. Add: `www.vintology.shop`
4. Add the staging domain: `vintology-staging.matrixxglobalstaging.workers.dev`
5. Save.

## Step 4 — Get your app credentials

1. Project settings (gear icon) → Your apps → Add app → Web.
2. Register the app with any nickname (e.g. "Vintology Web").
3. Copy the four values from the config object shown:

   ```js
   const firebaseConfig = {
     apiKey: "...",          // → FIREBASE_API_KEY
     authDomain: "...",      // → FIREBASE_AUTH_DOMAIN
     projectId: "...",       // → FIREBASE_PROJECT_ID
     appId: "..."            // → FIREBASE_APP_ID
   };
   ```

## Step 5 — Set the variables in Cloudflare

These are PUBLIC web-app settings (not secrets), so they go in wrangler.jsonc "vars",
not in Cloudflare Secrets. Add them under the top-level "vars" object:

```jsonc
"vars": {
  "APP_URL": "https://vintology.shop",
  "VT_RUNTIME": "cloudflare",
  "FIREBASE_API_KEY": "your-api-key",
  "FIREBASE_AUTH_DOMAIN": "your-project.firebaseapp.com",
  "FIREBASE_PROJECT_ID": "your-project-id",
  "FIREBASE_APP_ID": "1:123456:web:abc123"
}
```

Also add them to the staging env block in wrangler.jsonc (use the same values, or a
separate Firebase app that lists the staging domain).

## Step 6 — Deploy and test

1. Run `npm run cf:build && npx wrangler deploy`.
2. Visit /login on production — the "Continue with Google" button appears.
3. Sign in with a test Google account.
4. Confirm a new shopper account is created at /admin/users.
5. Test at 375 px and 1280 px.

## How it works (security summary)

- The Firebase popup runs client-side. It produces a short-lived ID token (10-minute
  window, server-verified expiry).
- The server verifies the token against Google's public keys directly, using WebCrypto.
  No Firebase Admin SDK or server dependency is added.
- Staff accounts and accounts with two-step sign-in refuse Google sign-in and must use
  a password.
- Every link and new Google sign-up is written to the audit log.
- To disable: clear FIREBASE_AUTH_DOMAIN from wrangler.jsonc vars and redeploy.

## Status

BLOCKED — waiting for owner to create the Firebase project and set the four variables.