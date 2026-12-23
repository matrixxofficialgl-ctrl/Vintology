import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { getSettings } from "@/server/services/admin";
import { settingAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Settings", robots: { index: false } };

const LABELS: Record<string, string> = {
  "moderation.autoApproveVerified": "Auto-approve listings from verified sellers",
  "moderation.keywordScreening": "Keyword screening sends flagged listings to review",
  "checkout.guestEnabled": "Allow guest checkout (architecture flag)",
  "bargain.checkoutWindowHours": "Hours a buyer has to check out an accepted offer",
  "orders.autoCompleteDays": "Days after delivery before orders auto-complete",
  "monetisation.commissions": "Charge commissions on sales",
  "monetisation.subscriptions": "Vendor subscription plans",
  "monetisation.sponsoredListings": "Sponsored listings",
  "monetisation.featuredListings": "Featured listings",
  "monetisation.promotedStores": "Promoted stores",
  "monetisation.advertising": "Display advertising",
};

export default function Page() {
  return (
    <Gate path="/admin/settings" permission="settings.manage">
      {async (actor) => {
        const s = await getSettings(actor);
        return (
          <>
            <PageHeader title="Platform settings" description="Business-model switches and operational limits. Every change is audited." />
            <Card className="divide-y divide-line">
              {Object.entries(s).map(([key, value]) => {
                const kind = typeof value === "boolean" ? "boolean" : "number";
                return (
                  <div key={key} className="p-4">
                    <SimpleForm
                      action={settingAction}
                      hidden={{ key, kind }}
                      columns={1}
                      submit="Save"
                      className="flex flex-wrap items-end justify-between gap-3 [&>div:last-child]:w-auto"
                      fields={[kind === "boolean" ? { name: "value", label: LABELS[key] ?? key, type: "checkbox", defaultValue: value as boolean } : { name: "value", label: LABELS[key] ?? key, type: "number", defaultValue: value as number, required: true }]}
                    />
                  </div>
                );
              })}
            </Card>
          </>
        );
      }}
    </Gate>
  );
}
