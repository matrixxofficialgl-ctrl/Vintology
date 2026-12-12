import type { Metadata } from "next";
import { SellerGate } from "@/components/seller/seller-gate";
import { db } from "@/server/db";
import { storeSettingsAction } from "@/app/actions/seller";
import { SimpleForm } from "@/components/ui/simple-form";
import { ButtonLink, Card, PageHeader } from "@/components/ui/primitives";
import { CITIES } from "@/domain/cities";

export const metadata: Metadata = { title: "Store settings", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/settings">
      {async (_actor, vendor) => {
        const s = await db.vendorSettings.findUnique({ where: { vendorId: vendor.id } });
        const pm = (s?.payoutMethod ?? {}) as { bankName?: string; accountTitle?: string; last4?: string };
        return (
          <>
            <PageHeader title="Store settings" actions={vendor.store ? <ButtonLink href={`/store/${vendor.store.slug}`} variant="outline" size="sm">View storefront</ButtonLink> : undefined} />
            <Card className="p-6">
              <SimpleForm
                action={storeSettingsAction}
                fields={[
                  { name: "name", label: "Store name", required: true, defaultValue: vendor.store?.name },
                  { name: "tagline", label: "Tagline", defaultValue: vendor.store?.tagline, maxLength: 120 },
                  { name: "city", label: "City", type: "select", options: ["", ...CITIES], defaultValue: vendor.store?.city },
                  { name: "contactPhone", label: "Contact phone (shown to staff only)", type: "tel", defaultValue: vendor.contactPhone },
                  { name: "description", label: "About your store", type: "textarea", defaultValue: vendor.store?.description, wide: true },
                  { name: "shippingPolicy", label: "Shipping policy", type: "textarea", rows: 2, defaultValue: s?.shippingPolicy, wide: true },
                  { name: "returnPolicy", label: "Return policy", type: "textarea", rows: 2, defaultValue: s?.returnPolicy, wide: true },
                  { name: "handlingDays", label: "Handling time (days)", type: "number", defaultValue: s?.handlingDays ?? 2 },
                  { name: "payoutBank", label: "Payout bank", defaultValue: pm.bankName, hint: "Required to request payouts." },
                  { name: "payoutTitle", label: "Account title", defaultValue: pm.accountTitle },
                  { name: "payoutIbanLast4", label: "Last 4 digits of IBAN", defaultValue: pm.last4, maxLength: 4, hint: "We only store the last 4 digits; full details are confirmed by our payments team." },
                ]}
              />
            </Card>
          </>
        );
      }}
    </SellerGate>
  );
}
