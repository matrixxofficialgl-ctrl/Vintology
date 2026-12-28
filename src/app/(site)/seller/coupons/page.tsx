import type { Metadata } from "next";
import { SellerGate } from "@/components/seller/seller-gate";
import { vendorCoupons } from "@/server/services/vendor";
import { couponCreateAction, couponToggleAction } from "@/app/actions/seller";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Coupons", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/coupons">
      {async (actor, vendor) => {
        const rows = await vendorCoupons(actor, vendor.id);
        return (
          <div className="space-y-6">
            <PageHeader title="Coupons" description="Store coupons apply to your items only; you fund the discount." />
            <Card className="p-6">
              <h2 className="mb-4 text-xl font-semibold">Create a coupon</h2>
              <SimpleForm
                action={couponCreateAction}
                resetOnSuccess
                submit="Create coupon"
                fields={[
                  { name: "code", label: "Code", required: true, placeholder: "EID15", hint: "Letters and numbers, 4–20 characters." },
                  { name: "type", label: "Type", type: "select", options: [{ value: "PERCENT", label: "Percentage off" }, { value: "FIXED", label: "Fixed amount off (Rs)" }], required: true },
                  { name: "value", label: "Value", required: true, placeholder: "15" },
                  { name: "minSubtotal", label: "Minimum spend (Rs)" },
                  { name: "endsAt", label: "Ends on", type: "date" },
                  { name: "usageLimit", label: "Total uses", type: "number" },
                ]}
              />
            </Card>
            {rows.length > 0 && (
              <Table>
                <thead><tr><Th>Code</Th><Th>Discount</Th><Th>Used</Th><Th>Ends</Th><Th>Status</Th><Th /></tr></thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id}>
                      <Td className="font-mono font-semibold">{c.code}</Td>
                      <Td>{c.type === "PERCENT" ? `${Number(c.value)}%` : formatMoney(c.value, c.currency)}{c.minSubtotal ? ` · min ${formatMoney(c.minSubtotal, c.currency)}` : ""}</Td>
                      <Td className="tabular-nums">{c.usedCount}{c.usageLimit ? ` / ${c.usageLimit}` : ""}</Td>
                      <Td>{c.endsAt ? formatDate(c.endsAt) : "—"}</Td>
                      <Td><Badge tone={c.isActive ? "success" : "neutral"}>{c.isActive ? "Active" : "Off"}</Badge></Td>
                      <Td><ActionButton action={couponToggleAction} fields={{ couponId: c.id }} variant="ghost">{c.isActive ? "Turn off" : "Turn on"}</ActionButton></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </div>
        );
      }}
    </SellerGate>
  );
}
