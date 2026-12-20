# AWS Staging Secrets Setup

## How SST manages secrets

SST v3 stores secrets in AWS SSM Parameter Store under `/sst/vintology/aws-staging/<name>`.
They are injected as environment variables at Lambda runtime — never committed to git.

## Set secrets before first deploy

Run these once (replace `...` with real values):

```bash
npx sst secret set DatabaseUrl "postgresql://..." --stage aws-staging
npx sst secret set FirebaseApiKey "..." --stage aws-staging
npx sst secret set FirebaseAuthDomain "..." --stage aws-staging
npx sst secret set FirebaseProjectId "..." --stage aws-staging
npx sst secret set FirebaseAppId "..." --stage aws-staging
npx sst secret set SafepayApiKey "..." --stage aws-staging
npx sst secret set SafepaySecretKey "..." --stage aws-staging
npx sst secret set SafepayWebhookSecret "..." --stage aws-staging
```

## Get the Neon staging connection string

```bash
npx neonctl connection-string staging --project-id ancient-pond-22925736
```

If the staging branch does not exist yet:
```bash
npx neonctl branches create --name staging --project-id ancient-pond-22925736
DATABASE_URL="$STAGING_URL" npx prisma migrate deploy
```

## Verify no secrets in git

```bash
git log --all --full-history -- .env* "**/*.env"
git grep -r "sk_" --  # should return nothing
```

## Rotate a secret

```bash
npx sst secret set DatabaseUrl "new-connection-string" --stage aws-staging
npx sst deploy --stage aws-staging   # redeploys with new value
```

## SES sandbox note

SES is in sandbox mode. Before email sends work, verify an address:

```bash
aws sesv2 create-email-identity --email-address your@email.com \
  --profile vintology --region ap-southeast-2
```

Then click the verification link in the email AWS sends.
Request production SES access via AWS Console → SES → Account dashboard when ready.

## IAM permissions used by SST bootstrap

SST creates an SST bootstrap stack with minimal IAM. It uses:
- S3: GetObject, PutObject, ListBucket (on the SST state bucket only)
- CloudFormation: Create/Update/Delete stacks
- Lambda: Create/Update functions
- CloudFront: Create/Update distributions
- SSM: GetParameter, PutParameter (under /sst/vintology/ prefix only)
- IAM: PassRole (to Lambda execution role)

No VPC, no NAT Gateway, no RDS, no Elastic IP are created.