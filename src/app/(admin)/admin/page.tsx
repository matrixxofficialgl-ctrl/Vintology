import type { Metadata } from "next";
import { ChevronRight } from "lucide-react";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { adminDashboard, adminWaiting } from "@/server/services/admin";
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
        const [d, traffic, waiting] = await Promise.all([adminDashboard(actor, 30), platformAnalytics(actor, 30), adminWaiting(actor)]);
        const f = traffic.funnel;
        return (
          <div className="space-y-6">
            <PageHeader title="Dashboard" description="What needs you today, then how the marketplace is doing." />
            <Attention waiting={waiting} />
            <h2 className="pt-2 text-xl font-semibold">Marketplace so far</h2>
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label="Total sales" value={rs(d.gmvMinor)} hint="Rupee orders, cancellations left out" />
              <StatCard label="Commission earned" value={d.commissionMinor === null ? "—" : rs(d.commissionMinor)} hint={d.promotionsMinor ? `${rs(d.promotionsMinor)} platform-funded discounts` : undefined} />
              <StatCard label="Orders" value={d.orders.toLocaleString()} hint={`${d.completedOrders.toLocaleString()} completed`} />
              <StatCard label="Customers" value={d.customers.toLocaleString()} />
              <StatCard label="Visitors (30 days)" value={traffic.totals.visitors.toLocaleString()} hint={traffic.conversion === null ? "No traffic recorded yet" : `${traffic.conversion}% placed an order`} />
              <StatCard label="Active vendors" value={d.activeVendors} />
              <StatCard label="Live listings" value={d.products.toLocaleString()} hint={`${d.newListings} new in 30 days, ${d.activeBargains} being bargained over`} />
              <StatCard label="Featured listings" value={d.featuredListings.toLocaleString()} hint="Paid placements running now" />
              <StatCard label="Promotion payments" value={d.promotionPaid === null ? "—" : rs(d.promotionPaid.minor)} hint={d.promotionPaid ? `${d.promotionPaid.count} verified ${d.promotionPaid.count === 1 ? "payment" : "payments"}` : undefined} />
              <StatCard label="Owed to vendors" value={rs(d.pendingPayoutsMinor)} hint={`${d.pendingPayoutsCount} ${d.pendingPayoutsCount === 1 ? "payout" : "payouts"} not yet paid`} />
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Sales per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Last 30 days, in rupees, cancellations left out</p>
                <TrendChart data={d.series.map((s) => ({ label: short(s.date), value: s.gmvMinor / 100 }))} valueLabel="Sales (Rs)" valueFormat="rs" ariaLabel="Daily sales, last 30 days" />
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Orders per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Last 30 days</p>
                <ColumnChart data={d.series.map((s) => ({ label: short(s.date), value: s.orders }))} valueLabel="Orders" valueFormat="count" ariaLabel="Daily orders, last 30 days" />
              </Card>
            </div>
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Visitors per day</h2>
                <p className="mb-3 text-[13px] text-ink-4">Last 30 days, counted without cookies (bots and prefetches excluded)</p>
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

const QUEUES: { page: string; href?: string; one: string; many: string }[] = [
  { page: "/admin/support", one: "customer waiting for a reply", many: "customers waiting for a reply" },
  { page: "/admin/disputes", one: "open dispute", many: "open disputes" },
  { page: "/admin/finance", one: "refund to decide", many: "refunds to decide" },
  { page: "/admin/payments", one: "payment to check", many: "payments to check" },
  { page: "/admin/payouts", one: "payout to send", many: "payouts to send" },
  { page: "/admin/vendors", href: "/admin/vendors?status=PENDING", one: "vendor to approve", many: "vendors to approve" },
  { page: "/admin/listings", one: "listing to review", many: "listings to review" },
  { page: "/admin/reports", one: "report to look at", many: "reports to look at" },
  { page: "/admin/promotions", one: "promotion to decide", many: "promotions to decide" },
];

/** The queues this person can clear, most urgent for customers first. */
function Attention({ waiting }: { waiting: Partial<Record<string, number>> }) {
  const open = QUEUES.map((q) => ({ ...q, count: waiting[q.page] ?? 0 })).filter((q) => q.count > 0);
  return (
    <section aria-labelledby="attention" className="rounded-2xl bg-ink p-5 text-paper sm:p-6">
      <h2 id="attention" className="text-xl font-semibold">Needs your attention</h2>
      {open.length === 0 ? (
        <p className="mt-2 text-[15px] text-paper/80">Nothing is waiting. New requests will show up here.</p>
      ) : (
        <ul className="mt-3 grid gap-x-8 sm:grid-cols-2 2xl:grid-cols-4">
          {open.map((q) => (
            <li key={q.page} className="border-t border-paper/15">
              <Link href={q.href ?? q.page} className="group flex min-h-14 items-center gap-4 py-2 focus-visible:outline-gold-2">
                <span className="min-w-10 font-display text-3xl font-semibold tabular-nums text-gold-2">{q.count}</span>
                <span className="flex-1 text-[15px] group-hover:underline">{q.count === 1 ? q.one : q.many}</span>
                <ChevronRight className="h-4 w-4 shrink-0 text-paper/60" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
