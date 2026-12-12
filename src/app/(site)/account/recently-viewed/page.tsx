import type { Metadata } from "next";
import { History } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { getRecentlyViewed } from "@/server/services/catalog";
import { ListingGrid } from "@/components/listing/listing-card";
import { EmptyState, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Recently viewed", robots: { index: false } };

export default function RecentPage() {
  return (
    <Gate path="/account/recently-viewed">
      {async (actor) => {
        const items = await getRecentlyViewed(actor.userId, 40);
        return (
          <>
            <PageHeader title="Recently viewed" />
            {items.length === 0 ? <EmptyState icon={<History className="h-8 w-8" />} title="Nothing viewed yet" /> : <ListingGrid items={items} />}
          </>
        );
      }}
    </Gate>
  );
}
