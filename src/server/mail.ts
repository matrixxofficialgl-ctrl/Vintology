import "server-only";
import { onCloudflare } from "./db";

/**
 * Outbound email. On Cloudflare this uses Email Service (binding EMAIL,
 * sending domain vintology.shop). On AWS this delegates to SES (see aws/ses-mail.ts).
 * Locally there is no transport: messages stay queued in outbound_messages
 * and show up in /dev/mailbox.
 */
export type Email = {
  to: string;
  subject: string;
  text: string;
  /** Replies from the support mailbox: another sender, thread headers and a plain layout. Cloudflare only. */
  support?: { headers: Record<string, string> };
};

export const MAIL_FROM = { email: "no-reply@vintology.shop", name: "Vintology" };
export const SUPPORT_FROM = { email: "support@vintology.shop", name: "Vintology Support" };

export const mailTransportAvailable = () => onCloudflare || process.env.VT_RUNTIME === "aws";

export async function sendEmail(mail: Email): Promise<string> {
  if (process.env.VT_RUNTIME === "aws") {
    if (mail.support) throw new Error("Support replies are only sent through Cloudflare.");
    // AWS runtime: delegate to SES adapter (dynamic import keeps AWS SDK out of CF bundle)
    const { sendEmailSes } = await import("./aws/ses-mail");
    return sendEmailSes(mail);
  }

  if (onCloudflare) {
    // Cloudflare Workers runtime: use the EMAIL binding
    const { getCloudflareContext } = await import("@opennextjs/cloudflare");
    const { env } = getCloudflareContext();
    const result = await env.EMAIL.send({
      from: mail.support ? SUPPORT_FROM : MAIL_FROM,
      to: mail.to,
      subject: mail.subject,
      text: mail.text,
      html: mail.support ? renderSupportHtml(mail.text) : renderHtml(mail.subject, mail.text),
      ...(mail.support ? { replyTo: SUPPORT_FROM, headers: mail.support.headers } : {}),
    });
    return result.messageId ?? "";
  }

  // No transport in local dev — caller checks mailTransportAvailable() first
  throw new Error("sendEmail called without an available transport (VT_RUNTIME not set to cloudflare or aws)");
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** A support reply looks like an email from a person. dir="auto" sets Urdu right to left. */
export function renderSupportHtml(text: string) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) => `<p dir="auto" style="margin:0 0 16px">${escapeHtml(p).replace(/https?:\/\/[^\s<]+?(?=[.,;:!?؟۔)]*(?:\s|$))/g, (url) => `<a href="${url}" style="color:#7d5f24">${url}</a>`).replace(/\n/g, "<br>")}</p>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;padding:16px;font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#2a2825">${paragraphs}<p style="margin:24px 0 0;padding-top:12px;border-top:1px solid #b8924a;font-size:12px;color:#6b665e">Vintology. Discover. Bargain. Buy. Sell. <a href="https://vintology.shop" style="color:#7d5f24">vintology.shop</a></p></body></html>`;
}

/** Plain-text body -> simple branded HTML. URLs become links; paragraphs are kept. */
export function renderHtml(subject: string, text: string) {
  const paragraphs = text
    .split(/\n{2,}/)
    .map((p) =>
      escapeHtml(p)
        .replace(
          /https?:\/\/[^\s<]+/g,
          (url) => `<a href="${url}" style="color:#7d5f24;word-break:break-all">${url}</a>`,
        )
        .replace(/\n/g, "<br>"),
    )
    .map((p) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#2a2825">${p}</p>`)
    .join("");
  return `<!doctype html><html><body style="margin:0;background:#faf7f2;padding:32px 16px;font-family:'IBM Plex Sans',Arial,sans-serif">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:560px;background:#ffffff;border:1px solid #e7e0d4;border-radius:16px" cellspacing="0" cellpadding="0">
<tr><td style="padding:28px 32px 8px;font-family:Georgia,'Times New Roman',serif;font-size:24px;letter-spacing:.08em;color:#0f0e0c">VINTOLOGY</td></tr>
<tr><td style="padding:0 32px"><div style="height:1px;background:#b8924a;opacity:.6"></div></td></tr>
<tr><td style="padding:24px 32px 8px"><h1 style="margin:0 0 16px;font-family:Georgia,'Times New Roman',serif;font-weight:400;font-size:22px;color:#0f0e0c">${escapeHtml(subject)}</h1>${paragraphs}</td></tr>
<tr><td style="padding:8px 32px 28px;font-size:12px;color:#8a857c">Vintology . Discover. Bargain. Buy. Sell.<br>This is an automated message from vintology.shop.</td></tr>
</table></td></tr></table></body></html>`;
}