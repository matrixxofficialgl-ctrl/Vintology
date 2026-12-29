import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { EmailHeader, EmailStatus } from "@/components/admin/email-header";
import { emailInbox } from "@/server/services/email-support";
import { emailSettingsAction } from "@/app/actions/email";
import { SimpleForm, type FieldSpec } from "@/components/ui/simple-form";
import { Card } from "@/components/ui/primitives";
import { AUTO_CATEGORIES, EMAIL_CATEGORIES, EMAIL_CATEGORY_KEYS } from "@/domain/email-support";
import { APPROVED_FACTS } from "@/domain/email-knowledge";

export const metadata: Metadata = { title: "Email support settings", robots: { index: false } };

const names = (policy: string) => EMAIL_CATEGORY_KEYS.filter((c) => EMAIL_CATEGORIES[c].policy === policy).map((c) => EMAIL_CATEGORIES[c].label).join(", ");

export default function Page() {
  return (
    <Gate path="/admin/email/settings" permission="support.handle">
      {async (actor) => {
        const { settings: s, lastReceivedAt, canSetUp } = await emailInbox(actor);
        return (
          <>
            <EmailHeader current="/admin/email/settings" />
            <EmailStatus settings={s} lastReceivedAt={lastReceivedAt} />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="p-5 sm:p-6">
                <h2 className="mb-1 text-xl font-semibold">Automatic replies</h2>
                {canSetUp ? (
                  <SimpleForm key={JSON.stringify(s)} action={emailSettingsAction} submit="Save settings" fields={[
                    { name: "automatic", label: "Send safe replies without approval", type: "checkbox", wide: true, defaultValue: s.mode === "SAFE_AUTO" },
                    ...AUTO_CATEGORIES.map((c): FieldSpec => ({ name: c, label: `Topic: ${EMAIL_CATEGORIES[c].label}`, type: "checkbox", defaultValue: s.allowed.includes(c) })),
                    { name: "acknowledge", label: "Send “we received your message” when a person has to answer", type: "checkbox", wide: true, defaultValue: s.acknowledge },
                    { name: "ackHours", label: "Hours between two such messages", type: "number", required: true, defaultValue: s.ackHours, hint: "In the same conversation." },
                    { name: "hourlyLimit", label: "Automatic replies per hour, at most", type: "number", required: true, defaultValue: s.hourlyLimit },
                    { name: "minConfidence", label: "How sure the AI must be (%)", type: "number", required: true, defaultValue: Math.round(s.minConfidence * 100) },
                    { name: "facts", label: "More facts the AI may tell customers", type: "textarea", rows: 6, maxLength: 4000, wide: true, defaultValue: s.facts, hint: "Only write what you have decided. The AI repeats this to customers. Replies that mention prices, payments or refunds still wait for a person." },
                  ]} />
                ) : <p className="text-sm text-ink-3">Only a Super Admin can change this. Anyone in support can stop automatic replies.</p>}
              </Card>
              <div className="space-y-6">
                <Card className="p-5 sm:p-6">
                  <h2 className="mb-3 text-xl font-semibold">What happens with each topic</h2>
                  <dl className="space-y-3 text-sm">
                    <div><dt className="font-medium">Can be automatic, if you allow it</dt><dd className="text-ink-3">{names("auto")}</dd></div>
                    <div><dt className="font-medium">Always waits for approval</dt><dd className="text-ink-3">{names("draft")}</dd></div>
                    <div><dt className="font-medium">Always escalated to a person</dt><dd className="text-ink-3">{names("escalate")}. Also anything about fraud, threats, legal matters or account security.</dd></div>
                    <div><dt className="font-medium">Never answered</dt><dd className="text-ink-3">{names("never")}, newsletters, no-reply addresses and automatic messages</dd></div>
                  </dl>
                </Card>
                <Card className="p-5 sm:p-6">
                  <h2 className="mb-3 text-xl font-semibold">Facts the AI already knows</h2>
                  <ul className="list-disc space-y-2 pl-5 text-sm text-ink-2">{APPROVED_FACTS.split("\n").map((f) => <li key={f} className="[overflow-wrap:anywhere]">{f.replace(/^- /, "")}</li>)}</ul>
                </Card>
              </div>
            </div>
          </>
        );
      }}
    </Gate>
  );
}
