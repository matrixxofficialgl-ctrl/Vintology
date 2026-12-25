import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { addressAction } from "@/app/actions/shop";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { CITIES } from "@/domain/cities";

export const metadata: Metadata = { title: "Addresses", robots: { index: false } };

export default function AddressesPage() {
  return (
    <Gate path="/account/addresses">
      {async (actor) => {
        const list = await db.address.findMany({ where: { userId: actor.userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] });
        return (
          <>
            <PageHeader title="Addresses" />
            <div className="mb-8 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {list.map((a) => (
                <Card key={a.id} className="p-4 text-sm">
                  <div className="mb-1 flex items-center gap-2"><b>{a.label}</b>{a.isDefault && <Badge tone="gold">Default</Badge>}</div>
                  <p className="text-ink-3">{a.fullName} · {a.phone}<br />{a.line1}{a.line2 ? `, ${a.line2}` : ""}, {a.city}</p>
                  <div className="mt-3"><ActionButton action={addressAction} fields={{ delete: a.id }} variant="ghost" confirm="Delete this address?">Delete</ActionButton></div>
                </Card>
              ))}
            </div>
            <Card className="p-6">
              <h2 className="mb-4 text-2xl font-semibold">Add an address</h2>
              <SimpleForm
                action={addressAction}
                resetOnSuccess
                submit="Add address"
                fields={[
                  { name: "label", label: "Label", defaultValue: "Home", required: true },
                  { name: "fullName", label: "Full name", required: true },
                  { name: "phone", label: "Phone", type: "tel", required: true },
                  { name: "city", label: "City", type: "select", options: CITIES, required: true },
                  { name: "line1", label: "Address", required: true, wide: true },
                  { name: "line2", label: "Apartment / area", wide: true },
                  { name: "region", label: "Province" },
                  { name: "postalCode", label: "Postal code" },
                ]}
              />
            </Card>
          </>
        );
      }}
    </Gate>
  );
}
