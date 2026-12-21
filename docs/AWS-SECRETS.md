# AWS Staging Secrets Setup

## How SST manages secrets

SST v3 stores secrets in AWS SSM Parameter Store under `/sst/vintology/aws-staging/<name>`.
They are injected as environment variables at Lambda runtime -- never committed to git.

## Set all 11 secrets before first deploy

See docs/AWS-SETUP-RUNBOOK.md for the full sequence including OIDC and Neon setup.

Quick reference -- run these once from C:\Users\Lenovo\Vintology:

```bash
npx sst secret set DatabaseUrl      "postgresql://..."  --stage aws-staging
npx sst secret set FirebaseApiKey   "AIza..."           --stage aws-staging
npx sst secret set FirebaseAuthDomain "x.firebaseapp.com" --stage aws-staging
npx sst secret set FirebaseProjectId "your-project-id" --stage aws-staging
npx sst secret set FirebaseAppId    "1:...:web:..."     --stage aws-staging
npx sst secret set TurnstileSiteKey "1x000...AA"        --stage aws-staging
npx sst secret set TurnstileSecretKey "1x000...AA"      --stage aws-staging
npx sst secret set CfAnalyticsToken ""                  --stage aws-staging
npx sst secret set SafepayApiKey    "sec_..."           --stage aws-staging
npx sst secret set SafepaySecretKey "..."               --stage aws-staging
npx sst secret set SafepayWebhookSecret "..."           --stage aws-staging
```

Use Cloudflare Turnstile test keys for staging:
- sitekey:  1x00000000000000000000AA
- secret:   1x0000000000000000000000000000000AA

Use Safepay sandbox keys -- never production merchant keys on staging.

## Get the Neon staging connection string

```bash
npx neonctl connection-string staging --project-id ancient-pond-22925736 --pooled
```

If the staging branch does not exist yet:
```bash
npx neonctl branches create --name staging --project-id ancient-pond-22925736
```

Apply migrations to staging (never to production):
```bash
DATABASE_URL="$STAGING_URL" npx prisma migrate deploy
```

## SES sandbox

SES is in sandbox mode. Verify at least one recipient address before testing email:

```bash
aws sesv2 create-email-identity \
  --email-address your@email.com \
  --profile vintology --region ap-southeast-2
```

Verify vintology.shop as a sending identity and add the CNAME DKIM records to Cloudflare DNS.

## Verify no secrets in git

```bash
git log --all --full-history -- .env*
# Should show nothing -- .env files are git-ignored
```