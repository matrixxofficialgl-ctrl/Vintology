# DNS Cutover Plan: Cloudflare → AWS

## Current state
vintology.shop DNS is managed by Cloudflare.
Application is served by Cloudflare Workers (vintology worker).
This state must be preserved until AWS production passes full QA.

## Cutover strategy: Blue/Green via Cloudflare DNS

### Before cutover
1. Get the CloudFront production domain from SST output:
   ```
   npx sst deploy --stage production
   # output: url: https://xxxxxxxx.cloudfront.net
   ```
2. Create a Cloudflare DNS CNAME record (proxied=OFF initially):
   ```
   Name: vintology-aws.vintology.shop
   Value: xxxxxxxx.cloudfront.net
   ```
3. Test vintology-aws.vintology.shop end-to-end (all 14 workflows).
4. Add ACM certificate for vintology.shop in us-east-1 (CloudFront requires us-east-1):
   ```bash
   aws acm request-certificate \
     --domain-name vintology.shop \
     --subject-alternative-names www.vintology.shop \
     --validation-method DNS \
     --region us-east-1 \
     --profile vintology
   ```
5. Add the ACM DNS validation CNAME records to Cloudflare.
6. Wait for certificate to reach ISSUED status.
7. Add the custom domain to the CloudFront distribution.

### Cutover (< 5 minutes downtime, ideally zero)
1. Take a Neon database backup: `npm run db:backup -- pre-aws-cutover`
2. Update Cloudflare DNS:
   - Change vintology.shop A/CNAME → CloudFront domain (proxied=OFF for now)
   - Change www.vintology.shop CNAME → CloudFront domain
   - Set TTL to 60 seconds (minimum) BEFORE cutover so rollback is fast
3. Verify: `curl -I https://vintology.shop` returns 200 from CloudFront
   (check `x-amz-cf-id` header in the response)
4. Watch CloudWatch logs for 5 minutes for errors.
5. Run smoke test: `npm run smoke -- https://vintology.shop`

### Post-cutover
- Keep Cloudflare Worker deployed for 7 days (do not delete it).
- After 7 days with no issues, the Cloudflare Worker can be deactivated (not deleted).
- If Cloudflare proxy mode is later enabled (Full Strict SSL), set SSL/TLS to Full (strict)
  in the Cloudflare dashboard. Never use Flexible.

### Rollback (< 2 minutes)
1. Cloudflare DNS → revert vintology.shop to the Workers route:
   Set the proxied DNS record back to the original Workers routing.
2. The Cloudflare Worker never stopped — it handles traffic immediately.
3. No database changes needed (single Neon production database).

## DNS records to preserve
These Cloudflare DNS records must NOT be changed during or after cutover:
- MX records (email routing, if any)
- SPF/DKIM/DMARC TXT records
- Cloudflare Email DNS records
- Any CAA records
- FBR verification TXT records (if present)