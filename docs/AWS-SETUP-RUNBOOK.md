# AWS Staging: Complete Setup Runbook

Run these steps once from your own terminal (not inside Kiro) where you have
the `vintology` AWS profile, neonctl, and npx available.

## 1. AWS OIDC (one-time, enables GitHub Actions deploy without stored keys)

```bash
# Create the OIDC identity provider (skip if EntityAlreadyExists)
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1 \
  --profile vintology

# Write the trust policy
cat > /tmp/trust.json << 'EOF'
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::820457859335:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringLike": {
        "token.actions.githubusercontent.com:sub":
          "repo:matrixxofficialgl-ctrl/Vintology:*"
      },
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
      }
    }
  }]
}
EOF

# Create the IAM role
aws iam create-role \
  --role-name VintologyGitHubDeploy \
  --assume-role-policy-document file:///tmp/trust.json \
  --profile vintology

# Attach AdministratorAccess for initial SST bootstrap
# (narrow this after first successful deploy -- see note below)
aws iam attach-role-policy \
  --role-name VintologyGitHubDeploy \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess \
  --profile vintology

# Print the role ARN to copy into GitHub
echo "Role ARN: arn:aws:iam::820457859335:role/VintologyGitHubDeploy"
```

Then in GitHub:
1. Settings > Environments > New environment: `aws-staging`
2. Add secret: `AWS_DEPLOY_ROLE_ARN` = `arn:aws:iam::820457859335:role/VintologyGitHubDeploy`

**After first deploy**: narrow the IAM policy to only the SST-required actions
(CloudFormation, Lambda, CloudFront, S3, SSM, IAM PassRole).

## 2. Neon staging branch

```bash
# Install neonctl if not present
npm install -g neonctl

# Authenticate
npx neonctl auth

# Create the staging branch (skip if it already exists)
npx neonctl branches create \
  --name staging \
  --project-id ancient-pond-22925736

# Get the staging connection string
STAGING_URL=$(npx neonctl connection-string staging \
  --project-id ancient-pond-22925736 \
  --pooled)

echo "Staging URL: $STAGING_URL"

# Apply Prisma migrations to staging ONLY
cd C:\Users\Lenovo\Vintology
DATABASE_URL="$STAGING_URL" npx prisma migrate deploy
```

**Important**: production and staging Neon branches share no data.
Never use the production connection string with staging code.

## 3. SES domain verification

```bash
# Request DKIM verification for vintology.shop
aws sesv2 create-email-identity \
  --email-address vintology.shop \
  --dkim-signing-attributes '{"NextSigningKeyLength":"RSA_2048_BIT"}' \
  --profile vintology \
  --region ap-southeast-1

# Check verification status
aws sesv2 get-email-identity \
  --email-identity vintology.shop \
  --profile vintology \
  --region ap-southeast-1
```

Add the three DKIM CNAME records AWS returns to Cloudflare DNS.
SES remains in sandbox mode until you request production access via:
AWS Console -> SES -> Account dashboard -> Request production access.

For staging, verify one recipient address manually:
```bash
aws sesv2 create-email-identity \
  --email-address your@email.com \
  --profile vintology \
  --region ap-southeast-1
```

## 4. Set all 11 SST secrets

Run from C:\Users\Lenovo\Vintology:

```bash
# Database (Neon staging branch - from step 2 above)
npx sst secret set DatabaseUrl "postgresql://..." --stage aws-staging

# Firebase (public web config from Firebase console)
npx sst secret set FirebaseApiKey "AIza..." --stage aws-staging
npx sst secret set FirebaseAuthDomain "your-project.firebaseapp.com" --stage aws-staging
npx sst secret set FirebaseProjectId "your-project-id" --stage aws-staging
npx sst secret set FirebaseAppId "1:...:web:..." --stage aws-staging

# Cloudflare Turnstile (from Cloudflare dashboard -> Turnstile)
# Use test keys for staging: sitekey=1x00000000000000000000AA
npx sst secret set TurnstileSiteKey "1x00000000000000000000AA" --stage aws-staging
npx sst secret set TurnstileSecretKey "1x0000000000000000000000000000000AA" --stage aws-staging

# Cloudflare Web Analytics (optional - set to empty string to disable)
npx sst secret set CfAnalyticsToken "" --stage aws-staging

# Safepay (use sandbox keys from your Safepay dashboard - never production keys)
npx sst secret set SafepayApiKey "sec_..." --stage aws-staging
npx sst secret set SafepaySecretKey "..." --stage aws-staging
npx sst secret set SafepayWebhookSecret "..." --stage aws-staging
```

## 5. First deploy

```bash
cd C:\Users\Lenovo\Vintology

# Install dependencies
npm install

# Check the SST diff (what will be created)
npx sst diff --stage aws-staging

# Deploy
npx sst deploy --stage aws-staging

# The CloudFront URL is printed at the end. Test it.
```

Expected AWS resources created (all Free Tier / $100 credits):
- 1 S3 bucket (uploads)
- 1 Lambda function (Next.js server)
- 1 CloudFront distribution
- 11 SSM Parameter Store entries (secrets)
- 1 IAM execution role

Estimated monthly cost: $0 (within Free Tier at staging traffic levels).

## 6. Verify production isolation

After deploy, confirm:
- [ ] Lambda env var `DATABASE_URL` points to staging Neon branch, not production
- [ ] `SAFEPAY_ENV=sandbox` in Lambda environment
- [ ] `VT_ENV=staging` in Lambda environment (enables the sandbox test card on staging only)
- [ ] No production Cloudflare Workers were modified
- [ ] vintology.shop DNS unchanged in Cloudflare

## 7. Narrow IAM permissions (after first deploy)

Once SST has bootstrapped, replace AdministratorAccess with a scoped policy.
The minimum SST needs is documented at https://sst.dev/docs/iam-credentials.