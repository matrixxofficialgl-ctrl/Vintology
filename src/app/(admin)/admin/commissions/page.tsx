import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { commissionsCharged, listCommissionRules } from "@/server/services/admin";
import { commissionAction } from "@/app/actions/admin";
import { categoryOptions } from "@/components/seller/listing-loaders";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Commissions", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/commissions" permission="finance.view">
      {async (actor) => {
        const [rules, charged, cats, vendors] = await Promise.all([
          listCommissionRules(actor),
          commissionsCharged(),
          categoryOptions(),
          db.vendor.findMany({ where: { deletedAt: null, status: "APPROVED" }, select: { id: true, store: { select: { name: true } } }, orderBy: { createdAt: "asc" } }),
        ]);
        const canEdit = actor.permissions.has("commission.configure");
        return (
          <div className="space-y-6">
            <PageHeader title="Commissions" description="Resolution order: vendor rule → deepest category rule → service rule → global. Rates are snapshotted on each order." />
            {!charged && <p className="rounded-2xl border border-gold/30 bg-gold-wash p-4 text-sm text-gold-ink">Commission is switched off, so new orders are not charged and these rules are not used. The switch is in Settings.</p>}
            <Table>
              <thead><tr><Th>Scope</Th><Th>Applies to</Th><Th>Type</Th><Th className="text-right">Rate</Th><Th>Status</Th>{canEdit && <Th />}</tr></thead>
              <tbody>
                {rules.map((r) => (
                  <tr key={r.id}>
                    <Td>{r.scope.toLowerCase()}</Td>
                    <Td>{r.category?.name ?? r.vendor?.store?.name ?? (r.scope === "SERVICE" ? "All services" : "Everything")}</Td>
                    <Td className="text-[13px]">{r.type.toLowerCase().replace(/_/g, " ")}</Td>
                    <Td className="text-right tabular-nums">{r.type !== "FIXED" ? `${Number(r.percent)}%` : ""}{r.type === "PERCENT_PLUS_FIXED" ? " + " : ""}{r.type !== "PERCENT" ? formatMoney(r.fixed) : ""}</Td>
                    <Td><Badge tone={r.isActive ? "success" : "neutral"}>{r.isActive ? "active" : "off"}</Badge></Td>
                    {canEdit && (
                      <Td>
                        <details>
                          <summary className="cursor-pointer text-[13px] text-gold-ink">Edit</summary>
                          <div className="mt-2 w-80">
                            <SimpleForm action={commissionAction} hidden={{ id: r.id, scope: r.scope, categoryId: r.categoryId ?? "", vendorId: r.vendorId ?? "" }} columns={1} fields={[
                              { name: "type", label: "Type", type: "select", defaultValue: r.type, options: [{ value: "PERCENT", label: "Percent" }, { value: "FIXED", label: "Fixed" }, { value: "PERCENT_PLUS_FIXED", label: "Percent + fixed" }] },
                              { name: "percent", label: "Percent", type: "number", defaultValue: Number(r.percent) },
                              { name: "fixed", label: "Fixed fee (Rs)", defaultValue: Number(r.fixed) },
                              { name: "isActive", label: "Active", type: "checkbox", defaultValue: r.isActive },
                            ]} />
                          </div>
                        </details>
                      </Td>
                    )}
                  </tr>
                ))}
              </tbody>
            </Table>
            {canEdit && (
              <Card className="p-6">
                <h2 className="mb-4 text-xl font-semibold">Add a rule</h2>
                <SimpleForm action={commissionAction} resetOnSuccess submit="Add rule" fields={[
                  { name: "scope", label: "Scope", type: "select", required: true, options: [{ value: "CATEGORY", label: "Category" }, { value: "VENDOR", label: "Vendor" }, { value: "SERVICE", label: "Services" }, { value: "GLOBAL", label: "Global" }] },
                  { name: "type", label: "Type", type: "select", required: true, options: [{ value: "PERCENT", label: "Percent" }, { value: "FIXED", label: "Fixed" }, { value: "PERCENT_PLUS_FIXED", label: "Percent + fixed" }] },
                  { name: "categoryId", label: "Category (for category scope)", type: "select", options: [{ value: "", label: "—" }, ...cats.map((c) => ({ value: c.id, label: `${"— ".repeat(c.depth)}${c.name}` }))] },
                  { name: "vendorId", label: "Vendor (for vendor scope)", type: "select", options: [{ value: "", label: "—" }, ...vendors.map((v) => ({ value: v.id, label: v.store?.name ?? v.id }))] },
                  { name: "percent", label: "Percent", type: "number" },
                  { name: "fixed", label: "Fixed fee (Rs)" },
                  { name: "isActive", label: "Active", type: "checkbox", defaultValue: true },
                ]} />
              </Card>
            )}
          </div>
        );
      }}
    </Gate>
  );
}
