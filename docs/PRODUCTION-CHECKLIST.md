# Production Migration Checklist

## Status: NOT READY — AWS staging must pass full QA first

The live site is https://vintology.shop on Cloudflare. Do not change DNS until every
item below is ticked, the cutover plan is reviewed, and the owner explicitly approves.

---

## Pre-cutover checklist

### AWS infrastructure
- [ ] AWS staging URL loads and returns HTTP 200
- [ ] All 14 application workflows pass on staging (see docs/QA-REPORT.md)
- [ ] Core Web Vitals measured on staging (LCP ≤2.5s, INP ≤200ms, CLS ≤0.1)
- [ ] CloudWatch alarms configured (5xx rate, Lambda duration, error rate)
- [ ] S3 lifecycle policy applied (delete incomplete uploads > 7 days)
- [ ] SST production stage configured (stage=production, separate secrets)
- [ ] AWS budget alert set at $15/month (warn before $20 ceiling)

### Database
- [ ] Neon production branch confirmed (not staging, not main test branch)
- [ ] Production DATABASE_URL set in SST secrets (stage=production)
- [ ] `npx prisma migrate deploy` run against production — in a maintenance window
- [ ] Backup taken immediately before migration (Neon branch backup)

### Email (SES)
- [ ] SES production access granted (request via AWS Console → SES → Account dashboard)
- [ ] vintology.shop domain verified in SES (DKIM DNS records added)
- [ ] SPF record confirmed: `v=spf1 include:amazonses.com ~all` added to Cloudflare DNS
- [ ] DMARC record confirmed: `v=DMARC1; p=quarantine; rua=...` present
- [ ] Test email sent and received from no-reply@vintology.shop

### Authentication
- [ ] Firebase authorized domains include the production AWS CloudFront URL
- [ ] Firebase authorized domains include vintology.shop (already set)
- [ ] Google sign-in tested end-to-end on production AWS URL

### Payments
- [ ] Safepay PRODUCTION merchant keys set (never staging keys on production)
- [ ] Safepay webhook URL updated to production AWS URL
- [ ] SAFEPAY_ENV=production in production SST secrets
- [ ] Live payment test completed with a real card (and immediately refunded)

### Cloudflare
- [ ] Turnstile site key/secret created for production domain (not staging test keys)
- [ ] CF Web Analytics token created for production site
- [ ] Cloudflare WAF free managed ruleset reviewed and enabled
- [ ] DDoS protection confirmed active (always on with Free plan)

### DNS cutover plan
See docs/DNS-CUTOVER.md

---

## Rollback procedure

If anything fails after DNS cutover:
1. Revert Cloudflare DNS A/CNAME records to Cloudflare Workers (< 2 minutes TTL)
2. The Cloudflare Worker and production database are unchanged — traffic restores immediately
3. Run `npx wrangler deployments list` and roll back to the last known-good CF Worker version
4. Notify team, investigate, re-test on AWS staging before retrying

---

## Go / No-Go decision

The owner must explicitly approve each of these before DNS cutover:
- [ ] All QA tests passed (actual evidence, not assumptions)
- [ ] AWS cost confirmed under $20/month
- [ ] SES production access granted
- [ ] Rollback has been drilled on staging
- [ ] This checklist is 100% complete