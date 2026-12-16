import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { SellerGate } from "@/components/seller/seller-gate";
import { db } from "@/server/db";
import { stockAction } from "@/app/actions/seller";
import { SimpleForm } from "@/components/ui/simple-form";
import { PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inventory", robots: { index: false } };

export default function InventoryPage() {
  return (
    <SellerGate path="/seller/inventory">
      {async (_actor, vendor) => {
        const variants = await db.listingVariant.findMany({
          where: { isActive: true, listing: { vendorId: vendor.id, deletedAt: null, kind: { not: "SERVICE" } } },
          orderBy: [{ stock: "asc" }, { updatedAt: "desc" }],
          take: 300,
          include: { listing: { select: { id: true, title: true, status: true } } },
        });
        return (
          <>
            <PageHeader title="Inventory" description="Lowest stock first. Every change is recorded as an inventory movement." />
            <Table>
              <thead><tr><Th>Item</Th><Th>SKU</Th><Th className="text-right">In stock</Th><Th>Set stock</Th></tr></thead>
              <tbody>
                {variants.map((v) => (
                  <tr key={v.id}>
                    <Td><Link href={`/seller/listings/${v.listing.id}`} className="font-medium hover:text-gold-ink">{v.listing.title}</Link><p className="text-[12px] text-ink-4">{v.name} · {v.listing.status.toLowerCase().replace(/_/g, " ")}</p></Td>
                    <Td className="font-mono text-[12px]">{v.sku}</Td>
                    <Td className={cn("text-right font-semibold tabular-nums", v.stock === 0 ? "text-danger" : v.stock <= v.lowStockAt ? "text-warning" : "")}>{v.stock}</Td>
                    <Td><SimpleForm action={stockAction} hidden={{ variantId: v.id }} columns={1} submit="Update" className="flex items-end gap-2 [&_label]:sr-only" fields={[{ name: "stock", label: "New stock", type: "number", defaultValue: v.stock, required: true }]} /></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        );
      }}
    </SellerGate>
  );
}
