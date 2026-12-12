import type { Metadata } from "next";
import Link from "next/link";
import { SellerGate, VendorStatusBanner } from "@/components/seller/seller-gate";
import { vendorDashboard } from "@/server/services/vendor";
import { BarList, ColumnChart, TrendChart } from "@/components/charts/charts";
import { ButtonLink, Card, PageHeader, StatCard } from "@/components/ui/primitives";
import { formatMoney, fromMinor } from "@/lib/money";

export const metadata: Metadata = { title: "Seller Centre", robots: { index: false } };

const rs = (minor: number) => formatMoney(fromMinor(minor));
const short = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function SellerHome({ searchParams }: { searchParams: Promise<{ welcome?: string }> }) {
  return (
    <SellerGate path="/seller">
      {async (actor, vendor) => {
        const [d, sp] = await Promise.all([vendorDashboard(actor, vendor.id, 30), searchParams]);
        return (
          <div className="space-y-6">
            <PageHeader eyebrow={vendor.store?.name} title={sp.welcome ? "Welcome to Seller Centre" : "Dashboard"} description="Last 30 days" actions={<ButtonLink href="/seller/listings/new" variant="gold">+ New listing</ButtonLink>} />
            <VendorStatusBanner vendor={vendor} />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label="Revenue" value={rs(d.revenueMinor)} />
              <StatCard label="Orders" value={d.orders} hint={`${d.pendingOrders} need action`} tone={d.pendingOrders ? "warning" : undefined} />
              <StatCard label="Available balance" value={rs(d.balances.availableMinor)} hint={`${rs(d.balances.pendingMinor)} pending release`} />
              <StatCard label="Conversion" value={d.conversionRate === null ? "—" : `${(d.conversionRate * 100).toFixed(1)}%`} hint={`${d.visitors.toLocaleString()} listing views`} />
              <Link href="/seller/offers"><StatCard label="Offers awaiting you" value={d.pendingOffers} tone={d.pendingOffers ? "warning" : undefined} /></Link>
              <StatCard label="Accepted bargains" value={d.acceptedBargains} />
              <Link href="/seller/inventory"><StatCard label="Low stock" value={d.lowStock.length} tone={d.lowStock.length ? "danger" : undefined} /></Link>
              <StatCard label="Rating" value={d.rating.count ? `${d.rating.avg.toFixed(1)} ★` : "—"} hint={`${d.rating.count} reviews · ${d.refunds} refunds`} />
            </div>
            <div className="grid gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Revenue per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Order totals, excluding cancelled orders (Rs)</p>
                <TrendChart data={d.series.map((s) => ({ label: short(s.date), value: s.revenueMinor / 100 }))} valueLabel="Revenue (Rs)" format={(n) => `Rs ${Math.round(n).toLocaleString("en-US")}`} ariaLabel="Daily revenue, last 30 days" />
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Orders per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Sub-orders received</p>
                <ColumnChart data={d.series.map((s) => ({ label: short(s.date), value: s.orders }))} valueLabel="Orders" format={(n) => String(n)} ariaLabel="Daily orders, last 30 days" />
              </Card>
            </div>
            <Card className="p-5">
              <h2 className="mb-4 text-lg font-semibold">Top products by revenue</h2>
              <BarList items={d.topProducts.map((t) => ({ label: `${t.title} · ${t.units} sold`, value: t.revenueMinor / 100 }))} format={(n) => `Rs ${n >= 10000 ? `${+(n / 1000).toFixed(1)}K` : Math.round(n).toLocaleString("en-US")}`} />
            </Card>
          </div>
        );
      }}
    </SellerGate>
  );
}
