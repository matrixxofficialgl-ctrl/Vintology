// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- SST requires this reference for its platform types
/// <reference path="./.sst/platform/config.d.ts" />

/**
 * SST v3 configuration for the Vintology AWS staging environment.
 * Region: ap-southeast-1 (Singapore) — same region as the Neon database and
 * closest to Pakistani users. Note: this differs from the earlier Sydney
 * (ap-southeast-2) staging stack; deploying creates fresh staging resources
 * in Singapore and does not migrate the old ones.
 *
 * Stages: any non-production stage is staging (sandbox payments, sandbox
 * card). The "production" stage is the reviewed live config: it requires
 * the explicit stage name AND VT_CONFIRM_PRODUCTION=1, uses live payment
 * secrets, the vintology.shop domain, and no sandbox anything.
 * Deploy order: staging first, QA, then production (docs/DEPLOY-AWS-STRIPE.md).
 *
 * Resources provisioned:
 *   - S3 bucket (public)  listing/media uploads, served by public URL
 *   - S3 bucket (private) seller verification documents, presigned URLs only
 *   - Lambda + CloudFront Next.js server (OpenNext) and CDN
 *   - CloudWatch Logs     application logs
 *   - SSM Parameters      secrets (sst.Secret)
 *
 * NOT provisioned (cost or unsupported reasons):
 *   - RDS / Aurora     — keep Neon PostgreSQL (staging branch)
 *   - NAT Gateway      — hourly cost; prohibited
 *   - Elastic IP       — not needed
 *
 * Before deploying, set VT_APP_URL to the staging URL
 * (e.g. https://staging.vintology.shop) so emails, payment return URLs and
 * Turnstile hostname checks use the real staging host.
 */

const REGION = "ap-southeast-1";

export default $config({
  app() {
    return {
      name: "vintology",
      // Production resources (buckets incl. private docs) must survive an
      // accidental `sst remove`; staging stacks stay disposable.
      removal: process.env.SST_STAGE === "production" || process.argv.includes("production") ? "retain" : "remove",
      home: "aws",
      providers: {
        aws: {
          region: REGION,
          // Local deploys use the named profile; CI uses OIDC credentials
          // from the environment, where a named profile does not exist.
          profile: process.env.AWS_PROFILE ?? (process.env.CI ? undefined : "vintology"),
        },
      },
    };
  },
  async run() {
    const isProduction = $app.stage === "production";
    if (isProduction && process.env.VT_CONFIRM_PRODUCTION !== "1") {
      throw new Error(
        "Refusing production deploy: set VT_CONFIRM_PRODUCTION=1 explicitly " +
          "(and deploy staging + QA first). See docs/DEPLOY-AWS-STRIPE.md.",
      );
    }

    // ---- S3 buckets: public media and private documents stay separate ----
    const uploads = new sst.aws.Bucket("Uploads", {
      access: "public",
      versioning: true,
      transform: {
        bucket: {
          tags: { Project: "vintology", Stage: $app.stage, ManagedBy: "sst" },
        },
      },
    });
    const privateUploads = new sst.aws.Bucket("PrivateUploads", {
      access: "private",
      versioning: true,
      transform: {
        bucket: {
          tags: { Project: "vintology", Stage: $app.stage, ManagedBy: "sst" },
        },
      },
    });

    // ---- Next.js application via OpenNext ----
    const site = new sst.aws.Nextjs("Vintology", {
      path: ".",
      // Production domain + www redirect. DNS stays on Cloudflare (proxied
      // CNAME to the CloudFront domain, Full (Strict)); ACM validation
      // records are added in Cloudflare — see docs/DEPLOY-AWS-STRIPE.md.
      // NOTE: verify SST domain/dns behaviour on first production deploy.
      ...(isProduction
        ? { domain: { name: "vintology.shop", redirects: ["www.vintology.shop"] } }
        : {}),
      buildCommand: "npm run build",
      link: [uploads, privateUploads],
      environment: {
        // Runtime selectors — tell db.ts, storage.ts, mail.ts which adapters
        // to use, and mark this deploy as staging (enables sandbox card).
        VT_RUNTIME: "aws",
        // Shared rate-limit counters across Lambda instances.
        VT_RATE_LIMIT_STORE: "postgres",
        // Payment kill-switch passthrough: production takes no payments until
        // PAYMENTS_ENABLED=true is set in the deploy environment after P0
        // sign-off (unset = off in production, on in staging). Setting it to
        // "false" is the incident kill-switch.
        ...(process.env.PAYMENTS_ENABLED ? { PAYMENTS_ENABLED: process.env.PAYMENTS_ENABLED } : {}),
        // Staging marker enables the sandbox card; production must never set it.
        ...(isProduction ? {} : { VT_ENV: "staging" }),
        APP_URL: isProduction
          ? "https://vintology.shop"
          : (process.env.VT_APP_URL ?? $interpolate`https://${$app.stage}.vintology-staging.example.com`),

        // Database: Neon staging branch (set via sst secret)
        DATABASE_URL: new sst.Secret("DatabaseUrl").value,

        // S3
        UPLOADS_BUCKET: uploads.name,
        PRIVATE_UPLOADS_BUCKET: privateUploads.name,
        UPLOADS_REGION: REGION,

        // SES (sandbox until production access is granted — verified
        // addresses only). Verify the domain + DKIM in this region.
        SES_FROM: "no-reply@vintology.shop",
        SES_REGION: REGION,

        // Firebase (public web-app settings)
        FIREBASE_API_KEY: new sst.Secret("FirebaseApiKey").value,
        FIREBASE_AUTH_DOMAIN: new sst.Secret("FirebaseAuthDomain").value,
        FIREBASE_PROJECT_ID: new sst.Secret("FirebaseProjectId").value,
        FIREBASE_APP_ID: new sst.Secret("FirebaseAppId").value,

        // Cloudflare Turnstile — real keys are required: the server fails
        // closed in production when the secret is missing or a test key.
        NEXT_PUBLIC_TURNSTILE_SITE_KEY: new sst.Secret("TurnstileSiteKey").value,
        TURNSTILE_SECRET_KEY: new sst.Secret("TurnstileSecretKey").value,

        // Cloudflare Web Analytics (public token)
        NEXT_PUBLIC_CF_ANALYTICS_TOKEN: new sst.Secret("CfAnalyticsToken").value,

        // Safepay: sandbox on staging, live in production (PKR orders)
        SAFEPAY_ENV: isProduction ? "production" : "sandbox",
        SAFEPAY_API_KEY: new sst.Secret("SafepayApiKey").value,
        SAFEPAY_SECRET_KEY: new sst.Secret("SafepaySecretKey").value,
        SAFEPAY_WEBHOOK_SECRET: new sst.Secret("SafepayWebhookSecret").value,

        // Stripe hosted checkout (USD/CAD/GBP; test keys on staging).
        // Webhook: https://vintology.shop/api/payments/webhook/stripe
        STRIPE_SECRET_KEY: new sst.Secret("StripeSecretKey").value,
        STRIPE_WEBHOOK_SECRET: new sst.Secret("StripeWebhookSecret").value,

        // Bank transfer stays hidden until receiving details are configured.
        BANK_TRANSFER_DETAILS: process.env.BANK_TRANSFER_DETAILS ?? "",
      },
      transform: {
        server: {
          tags: { Project: "vintology", Stage: $app.stage },
        },
      },
    });

    // Scheduled maintenance (offer expiry, order auto-complete, payment
    // reconciliation, unpaid-order release) — replaces the Cloudflare cron.
    new sst.aws.Cron("Jobs", {
      schedule: "rate(5 minutes)",
      job: {
        handler: "src/server/jobs-handler.handler",
        link: [uploads, privateUploads],
        environment: {
          VT_RUNTIME: "aws",
          DATABASE_URL: new sst.Secret("DatabaseUrl").value,
          UPLOADS_BUCKET: uploads.name,
          PRIVATE_UPLOADS_BUCKET: privateUploads.name,
          UPLOADS_REGION: REGION,
          SES_FROM: "no-reply@vintology.shop",
          SES_REGION: REGION,
          SAFEPAY_ENV: isProduction ? "production" : "sandbox",
          SAFEPAY_API_KEY: new sst.Secret("SafepayApiKey").value,
          SAFEPAY_SECRET_KEY: new sst.Secret("SafepaySecretKey").value,
          SAFEPAY_WEBHOOK_SECRET: new sst.Secret("SafepayWebhookSecret").value,
          STRIPE_SECRET_KEY: new sst.Secret("StripeSecretKey").value,
          STRIPE_WEBHOOK_SECRET: new sst.Secret("StripeWebhookSecret").value,
        },
      },
    });

    return {
      url: site.url,
      uploadsBucket: uploads.name,
      privateUploadsBucket: privateUploads.name,
    };
  },
});
