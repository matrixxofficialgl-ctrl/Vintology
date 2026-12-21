import "server-only";
import { SESv2Client, SendEmailCommand } from "@aws-sdk/client-sesv2";
import { renderHtml, type Email } from "../mail";

const ses = new SESv2Client({ region: process.env.SES_REGION ?? "ap-southeast-1" });
const FROM_EMAIL = process.env.SES_FROM ?? "no-reply@vintology.shop";

/**
 * Send a transactional email via Amazon SES v2.
 * NOTE: Account is in SES sandbox — only sends to verified email addresses
 * until production access is granted. Submit a request via AWS console
 * (SES → Account dashboard → Request production access) when ready.
 */
export async function sendEmailSes(mail: Email): Promise<string> {
  const result = await ses.send(
    new SendEmailCommand({
      FromEmailAddress: `Vintology <${FROM_EMAIL}>`,
      Destination: { ToAddresses: [mail.to] },
      Content: {
        Simple: {
          Subject: { Data: mail.subject, Charset: "UTF-8" },
          Body: {
            Text: { Data: mail.text, Charset: "UTF-8" },
            Html: { Data: renderHtml(mail.subject, mail.text), Charset: "UTF-8" },
          },
        },
      },
    }),
  );
  return result.MessageId ?? "";
}