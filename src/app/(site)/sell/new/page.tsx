import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { primaryVendorFor } from "@/server/services/listings";
import { becomeSellerAction } from "@/app/actions/auth";
import { ListingForm } from "@/components/seller/listing-form";
import { emptyListing } from "@/components/seller/listing-values";
import { brandOptions, categoryOptions } from "@/components/seller/listing-loaders";
import { VendorStatusBanner } from "@/components/seller/seller-gate";
import { SimpleForm } from "@/components/ui/simple-form";
import { CITIES } from "@/domain/cities";
import { Card, PageHeader } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Sell something", robots: { index: false } };

export default function SellNew() {
  return (
    <div className="container-vt max-w-4xl py-8">
      <Gate path="/sell/new">
        {async (actor) => {
          const vendor = await primaryVendorFor(actor);
          if (!vendor)
            return (
              <>
                <PageHeader eyebrow="Sell something" title="Set up selling in one step" description="Individual sellers can list straight away. You can upgrade to a business store later." />
                <Card className="p-6">
                  <SimpleForm
                    action={becomeSellerAction}
                    hidden={{ intent: "seller", next: "/sell/new" }}
                    submit="Continue"
                    fields={[
                      { name: "storeName", label: "Seller name shown to buyers", required: true, defaultValue: `${actor.name.split(" ")[0]}'s finds` },
                      { name: "city", label: "Your city", type: "select", options: CITIES, required: true },
                    ]}
                  />
                </Card>
              </>
            );
          const [categories, brands] = await Promise.all([categoryOptions(), brandOptions()]);
          const kind = vendor.type === "SERVICE" ? "SERVICE" : vendor.type === "INDIVIDUAL" ? "CLASSIFIED" : "PRODUCT";
          return (
            <>
              <PageHeader eyebrow="Sell something" title="Create your listing" description="Four quick steps. You can save a draft at any time." />
              <VendorStatusBanner vendor={vendor} />
              <ListingForm initial={emptyListing(kind, vendor.store?.city ?? "")} categories={categories} brands={brands} cities={CITIES} steps returnTo="/seller/listings" />
            </>
          );
        }}
      </Gate>
    </div>
  );
}
