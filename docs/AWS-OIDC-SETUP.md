# AWS OIDC Setup for GitHub Actions

GitHub Actions deploys to AWS using short-lived OIDC tokens — no long-lived
access keys stored in GitHub secrets.

## One-time setup (run once from your terminal)

### Step 1: Create the OIDC identity provider in AWS

```bash
aws iam create-open-id-connect-provider \
  --url https://token.actions.githubusercontent.com \
  --client-id-list sts.amazonaws.com \
  --thumbprint-list 6938fd4d98bab03faadb97b34396831e3780aea1 \
  --profile vintology
```

If it already exists, skip this step (error: EntityAlreadyExists).

### Step 2: Create the deploy IAM role

Replace ACCOUNT_ID and YOUR_GITHUB_USERNAME below, then run:

```bash
ACCOUNT_ID=820457859335
GITHUB_ORG=matrixxofficialgl-ctrl
REPO=Vintology

cat > /tmp/trust.json << EOF
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": {
      "Federated": "arn:aws:iam::${ACCOUNT_ID}:oidc-provider/token.actions.githubusercontent.com"
    },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringLike": {
        "token.actions.githubusercontent.com:sub": "repo:${GITHUB_ORG}/${REPO}:*"
      },
      "StringEquals": {
        "token.actions.githubusercontent.com:aud": "sts.amazonaws.com"
      }
    }
  }]
}
EOF

aws iam create-role \
  --role-name VintologyGitHubDeploy \
  --assume-role-policy-document file:///tmp/trust.json \
  --profile vintology

aws iam attach-role-policy \
  --role-name VintologyGitHubDeploy \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess \
  --profile vintology
```

NOTE: AdministratorAccess is used only for the initial SST bootstrap.
Narrow it to the specific actions SST needs once the first deploy succeeds.

### Step 3: Add the role ARN to GitHub

1. GitHub → Settings → Environments → Create environment "aws-staging"
2. Add secret: AWS_DEPLOY_ROLE_ARN = arn:aws:iam::820457859335:role/VintologyGitHubDeploy

### Step 4: Verify

Push to infra/aws-staging and check the Actions tab.

## Why OIDC and not access keys?

Access keys stored in GitHub secrets are long-lived and can leak in logs.
OIDC tokens are minted per-job, expire in 1 hour, and are scoped to the
exact repo and branch — a compromised token from another repo cannot assume
this role.