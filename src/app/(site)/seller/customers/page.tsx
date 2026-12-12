import type { Metadata } from "next";
import { Users } from "lucide-react";
import { SellerGate } from "@/components/seller/seller-gate";
import { vendorCustomers } from "@/server/services/vendor";
import { EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Customers", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/customers">
      {async (actor, vendor) => {
        const rows = await vendorCustomers(actor, vendor.id);
        return (
          <>
            <PageHeader title="Customers" description="Buyers who ordered from you. Contact details stay private; use order messages." />
            {rows.length === 0 ? <EmptyState icon={<Users className="h-8 w-8" />} title="No customers yet" /> : (
              <Table>
                <thead><tr><Th>Customer</Th><Th className="text-right">Orders</Th><Th className="text-right">Total spent</Th><Th>Last order</Th></tr></thead>
                <tbody>{rows.map((r) => <tr key={r.buyerId}><Td>{r.name}</Td><Td className="text-right tabular-nums">{Number(r.orders)}</Td><Td className="text-right tabular-nums">{formatMoney(r.spent)}</Td><Td>{formatDate(r.last)}</Td></tr>)}</tbody>
              </Table>
            )}
          </>
        );
      }}
    </SellerGate>
  );
}
