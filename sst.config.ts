/// <reference path="./.sst/platform/config.d.ts" />

/**
 * SST v3 configuration for the Vintology AWS staging environment.
 * Target: ap-southeast-2, Free Tier / $100 credits.
 *
 * Production (vintology.shop) is on Cloudflare and is NEVER touched here.
 * This config is staging-only: stage name "aws-staging".
 *
 * Resources provisioned:
 *   - S3 bucket        (uploads + static assets)   — Free Tier: 5 GB storage, 20k GET, 2k PUT/month
 *   - Lambda@Edge      (Next.js server)             — Free Tier: 1M requests, 400k GB-s/month
 *   - CloudFront       (CDN + routing)              — Free Tier: 1 TB transfer, 10M requests/month
 *   - CloudWatch Logs  (application logs)           — Free Tier: 5 GB ingestion/month
 *   - SSM Parameter    (secrets)                    — Free Tier: standard params free
 *
 * NOT provisioned (cost or unsupported reasons):
 *   - RDS / Aurora     — keep Neon PostgreSQL (zero cost on staging branch)
 *   - NAT Gateway      — $0.045/hour; prohibited
 *   - Elastic IP       — not needed
 *   - Bedrock / AI     — deferred; needs approval
 */

export default $config({
  app(input) {
    return {
      name: "vintology",
      removal: input?.stage === "production" ? "retain" : "remove",
      protect: ["production"].includes(input?.stage),
      home: "aws",
      providers: {
        aws: {
          region: "ap-southeast-2",
          profile: "vintology",
        },
      },
    };
  },
  async run() {
    // ---- S3 bucket for uploads and private documents ----
    const bucket = new sst.aws.Bucket("Uploads", {
      access: "public",
      versioning: false,
      transform: {
        bucket: {
          tags: {
            Project: "vintology",
            Stage: $app.stage,
            ManagedBy: "sst",
          },
        },
      },
    });

    // ---- Next.js application via OpenNext ----
    const site = new sst.aws.Nextjs("Vintology", {
      path: ".",
      buildCommand: "npm run build",
      link: [bucket],
      environment: {
        // Runtime selector — tells db.ts, storage.ts, mail.ts which adapters to use
        VT_RUNTIME: "aws",
        APP_URL: $interpolate`https://${$app.stage}.vintology-staging.example.com`,

        // Database: Neon staging branch (set via SSM — see aws/secrets.md)
        DATABASE_URL: new sst.Secret("DatabaseUrl").value,

        // S3
        UPLOADS_BUCKET: bucket.name,
        UPLOADS_REGION: "ap-southeast-2",

        // SES (sandbox — only sends to verified addresses)
        SES_FROM: "no-reply@vintology.shop",
        SES_REGION: "ap-southeast-2",

        // Firebase (same public vars as production)
        FIREBASE_API_KEY: new sst.Secret("FirebaseApiKey").value,
        FIREBASE_AUTH_DOMAIN: new sst.Secret("FirebaseAuthDomain").value,
        FIREBASE_PROJECT_ID: new sst.Secret("FirebaseProjectId").value,
        FIREBASE_APP_ID: new sst.Secret("FirebaseAppId").value,

        // Cloudflare Turnstile (Phase 6D)
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: new sst.Secret("TurnstileSiteKey").value,
        TURNSTILE_SECRET_KEY: new sst.Secret("TurnstileSecretKey").value,

        // Cloudflare Web Analytics (Phase 6E — public token)
        NEXT_PUBLIC_CF_ANALYTICS_TOKEN: new sst.Secret("CfAnalyticsToken").value,

        // Safepay sandbox
        SAFEPAY_ENV: "sandbox",
        SAFEPAY_API_KEY: new sst.Secret("SafepayApiKey").value,
        SAFEPAY_SECRET_KEY: new sst.Secret("SafepaySecretKey").value,
        SAFEPAY_WEBHOOK_SECRET: new sst.Secret("SafepayWebhookSecret").value,
        VT_ENABLE_SANDBOX_PAYMENTS: "1",
      },
      transform: {
        server: {
          tags: {
            Project: "vintology",
            Stage: $app.stage,
          },
        },
      },
    });

    return {
      url: site.url,
      bucket: bucket.name,
    };
  },
});