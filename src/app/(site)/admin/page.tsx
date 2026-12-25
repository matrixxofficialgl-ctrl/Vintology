import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { adminDashboard } from "@/server/services/admin";
import { platformAnalytics } from "@/server/services/analytics";
import { BarList, ColumnChart, TrendChart } from "@/components/charts/charts";
import { Card, PageHeader, StatCard } from "@/components/ui/primitives";
import { formatMoney, fromMinor } from "@/lib/money";

export const metadata: Metadata = { title: "Admin", robots: { index: false } };

const rs = (m: number) => formatMoney(fromMinor(m));
const short = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function AdminHome() {
  return (
    <Gate path="/admin" permission="admin.dashboard">
      {async (actor) => {
        const [d, traffic] = await Promise.all([adminDashboard(actor, 30), platformAnalytics(actor, 30)]);
        const f = traffic.funnel;
        return (
          <div className="space-y-6">
            <PageHeader title="Marketplace overview" description="All-time totals; charts show the last 30 days." />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label="Gross merchandise value" value={rs(d.gmvMinor)} />
              <StatCard label="Commission earned" value={d.commissionMinor === null ? "—" : rs(d.commissionMinor)} hint={d.promotionsMinor ? `${rs(d.promotionsMinor)} platform-funded discounts` : undefined} />
              <StatCard label="Orders" value={d.orders.toLocaleString()} />
              <StatCard label="Customers" value={d.customers.toLocaleString()} />
              <StatCard label="Visitors (30 days)" value={traffic.totals.visitors.toLocaleString()} hint={traffic.conversion === null ? "No traffic recorded yet" : `${traffic.conversion}% placed an order`} />
              <StatCard label="Active vendors" value={d.activeVendors} />
              <StatCard label="Live listings" value={d.products.toLocaleString()} />
              <Link href="/admin/offers"><StatCard label="Live negotiations" value={d.activeBargains} /></Link>
              <Link href="/admin/payouts"><StatCard label="Pending payouts" value={rs(d.pendingPayoutsMinor)} hint={`${d.pendingPayoutsCount} requests`} tone={d.pendingPayoutsCount ? "warning" : undefined} /></Link>
            </div>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Link href="/admin/vendors?status=PENDING"><StatCard label="Vendors awaiting approval" value={d.pendingVendors} tone={d.pendingVendors ? "warning" : undefined} /></Link>
              <Link href="/admin/listings"><StatCard label="Listings to review" value={d.pendingListings} tone={d.pendingListings ? "warning" : undefined} /></Link>
              <Link href="/admin/finance"><StatCard label="Refund requests" value={d.refunds} tone={d.refunds ? "warning" : undefined} /></Link>
              <Link href="/admin/disputes"><StatCard label="Open disputes" value={d.disputes} tone={d.disputes ? "danger" : undefined} /></Link>
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">GMV per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Order totals excluding cancellations (Rs)</p>
                <TrendChart data={d.series.map((s) => ({ label: short(s.date), value: s.gmvMinor / 100 }))} valueLabel="GMV (Rs)" valueFormat="rs" ariaLabel="Daily gross merchandise value, last 30 days" />
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Orders per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Customer orders placed</p>
                <ColumnChart data={d.series.map((s) => ({ label: short(s.date), value: s.orders }))} valueLabel="Orders" valueFormat="count" ariaLabel="Daily orders, last 30 days" />
              </Card>
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Visitors per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Unique visitors, counted without cookies (bots and prefetches excluded)</p>
                <ColumnChart data={traffic.series.map((s) => ({ label: short(s.day), value: s.visitors }))} valueLabel="Visitors" valueFormat="count" ariaLabel="Daily unique visitors, last 30 days" />
              </Card>
              <Card className="p-5">
                <h2 className="mb-1 text-lg font-semibold">Shopping funnel</h2>
                <p className="mb-4 text-[13px] text-ink-4">Last 30 days. Visitors are unique per day; the other steps count events.</p>
                <BarList
                  valueFormat="count"
                  items={[
                    { label: "Visitors", value: f.visitors },
                    { label: "Product views", value: f.listingViews },
                    { label: "Searches", value: f.searches },
                    { label: "Added to cart", value: f.addToCart },
                    { label: "Reached checkout", value: f.checkoutViews },
                    { label: "Orders placed", value: f.orders },
                  ]}
                />
              </Card>
            </div>
          </div>
        );
      }}
    </Gate>
  );
}
