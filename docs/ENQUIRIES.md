# Enquiries from our other websites

Other Vintology websites send a copy of each enquiry to the support desk (**Admin → Support**). The website keeps the original; this is a copy for the support team.

| Website | Source | Secret on the `vintology` Worker | State |
|---|---|---|---|
| Vintology CNC (`vintologycnc` repository) | `CNC` | `ENQUIRY_KEY_CNC` | built, `src/support.js` there |
| Vinto Thrift (`Vinto-Thrift` repository) | `THRIFT` | `ENQUIRY_KEY_THRIFT` | receiving side ready; that site still has to send |

Until a website's secret is set, its requests are refused.

## What staff see

- Enquiries sit in the normal queue, labelled with the website. The **Website** filter separates them.
- The sender has no Vintology account. **Write an email** and **Open WhatsApp** start the reply; staff then record what they sent. Recording sends nothing.
- Design files stay on the website that received them. CNC tickets link to its admin.
- Everyone with the `support.handle` permission can see them. The Muse/MCP connector can't.

## Connecting a website

Send from the server, never from the browser: the key must stay secret.

```
POST https://vintology.shop/api/support/enquiries
Authorization: Bearer <key>
Content-Type: application/json

{
  "reference": "VT-261226-ABC1234",
  "name": "Customer name",
  "email": "customer@example.com",
  "phone": "+92 300 1234567",
  "subject": "Wholesale enquiry",
  "message": "Up to 10,000 characters of plain text"
}
```

- `reference`: 4 to 60 letters, digits, dots, dashes or underscores, unique on that website.
- `name` and `subject`: up to 120 characters. Give `email`, `phone` or both; leave out an empty one. Other fields are refused.
- **201** stored, **200** already stored (repeating is safe), **422** bad input, **401** wrong key, **413** over 64 KB, **429** slow down, **5xx** try again later.

When the enquiry is deleted on the website, delete the copy: `DELETE` to the same address with `{ "reference": "…" }`. It answers 200 whether or not the copy existed.

Rules for the sending website:

1. Save the enquiry first and answer the customer. Send the copy afterwards, so a fault here never loses an enquiry.
2. Keep a "sent" state on the row and retry from a scheduled job with growing gaps.
3. Queue deletions too, and retry until they succeed.
4. Say in that website's privacy policy that a copy goes to the Vintology support desk, whose database is hosted by Neon.

`src/support.js` and `migrations/0002_support_desk.sql` in the CNC repository are a working example.

## Keys

Make a new random key for each website (at least 32 characters) and store the same value on both sides:

```bash
node -e 'console.log(require("node:crypto").randomBytes(32).toString("base64url"))'
npx wrangler secret put ENQUIRY_KEY_CNC   # on the vintology Worker
npx wrangler secret put SUPPORT_KEY       # on the CNC Worker
```

To replace a key, set the new value on both. Enquiries sent in between are retried.

## Rolling back

Versions from before 26 December 2026 expect every ticket to have an account, so their support desk page fails while outside enquiries exist. Before rolling back that far, delete the website secrets and expect the desk to be unavailable until you roll forward. The rest of the site is not affected.
