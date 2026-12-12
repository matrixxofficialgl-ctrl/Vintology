import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { profileAction } from "@/app/actions/shop";
import { becomeSellerAction } from "@/app/actions/auth";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { CITIES } from "@/domain/cities";

export const metadata: Metadata = { title: "Profile", robots: { index: false } };

export default function ProfilePage() {
  return (
    <Gate path="/account/profile">
      {async (actor) => {
        const u = await db.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { name: true, email: true, profile: true } });
        return (
          <div className="space-y-6">
            <PageHeader title="Profile" description={`Signed in as ${u.email}`} />
            <Card className="p-6">
              <SimpleForm
                action={profileAction}
                fields={[
                  { name: "name", label: "Display name", defaultValue: u.name, required: true },
                  { name: "city", label: "City", type: "select", options: ["", ...CITIES], defaultValue: u.profile?.city },
                  { name: "bio", label: "About you", type: "textarea", defaultValue: u.profile?.bio, wide: true, maxLength: 500 },
                ]}
              />
            </Card>
            {actor.vendorIds.length === 0 && (
              <Card className="p-6">
                <h2 className="text-2xl font-semibold">Start selling</h2>
                <p className="mb-4 text-sm text-ink-3">Turn on selling for this account. Business and service profiles are reviewed before going live.</p>
                <SimpleForm
                  action={becomeSellerAction}
                  submit="Enable selling"
                  fields={[
                    { name: "intent", label: "How will you sell?", type: "select", required: true, options: [{ value: "seller", label: "Individual seller" }, { value: "vendor", label: "Business vendor" }, { value: "service", label: "Service provider" }] },
                    { name: "storeName", label: "Store / business name" },
                    { name: "city", label: "City", type: "select", options: CITIES },
                  ]}
                />
              </Card>
            )}
          </div>
        );
      }}
    </Gate>
  );
}
