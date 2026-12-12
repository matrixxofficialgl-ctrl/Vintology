import type { Metadata } from "next";
import { SellerGate, VendorStatusBanner } from "@/components/seller/seller-gate";
import { ListingForm } from "@/components/seller/listing-form";
import { emptyListing } from "@/components/seller/listing-values";
import { brandOptions, categoryOptions } from "@/components/seller/listing-loaders";
import { CITIES } from "@/domain/cities";
import { PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "New listing", robots: { index: false } };

export default function NewListing() {
  return (
    <SellerGate path="/seller/listings/new">
      {async (_actor, vendor) => {
        const [categories, brands] = await Promise.all([categoryOptions(), brandOptions()]);
        const kind = vendor.type === "SERVICE" ? "SERVICE" : vendor.type === "INDIVIDUAL" ? "CLASSIFIED" : "PRODUCT";
        return (
          <>
            <PageHeader title={kind === "SERVICE" ? "New service" : "New listing"} />
            <VendorStatusBanner vendor={vendor} />
            <ListingForm initial={emptyListing(kind, vendor.store?.city ?? "")} categories={categories} brands={brands} cities={CITIES} />
          </>
        );
      }}
    </SellerGate>
  );
}
