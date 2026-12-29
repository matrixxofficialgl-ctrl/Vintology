import type { Metadata } from "next";
import { Sparkles } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { adminPromotions } from "@/server/services/promotions";
import * as act from "@/app/actions/promotions";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm, type FieldSpec } from "@/components/ui/simple-form";
import { Badge, Card, EmptyState, PageHeader, StatCard } from "@/components/ui/primitives";
import Link from "@/components/ui/link";
import { PLACEMENT_KEYS, PLACEMENTS, PROMOTION_STATUS, type PlacementKey } from "@/domain/promotions";
import { formatMoney } from "@/lib/money";
import { pakistanDate, toPakistanDay } from "@/lib/pakistan-day";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Promotions", robots: { index: false } };

const TABS = { requests: "Requests", plans: "Plans and prices", campaigns: "Campaigns" } as const;
type Tab = keyof typeof TABS;
type Data = Awaited<ReturnType<typeof adminPromotions>>;
type Request = Data["requests"][number];
const summary = "inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-gold-ink hover:underline";

export default function Page({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  return (
    <Gate path="/admin/promotions" permission="marketing.manage">
      {async (actor) => {
        const [d, sp] = await Promise.all([adminPromotions(actor), searchParams]);
        const tab: Tab = sp.tab === "plans" || sp.tab === "campaigns" ? sp.tab : "requests";
        const n = (s: keyof typeof PROMOTION_STATUS) => d.counts[s] ?? 0;
        return (
          <div className="space-y-6">
            <PageHeader title="Promotions" description="Paid placements for listings and stores. Nothing starts without a verified payment and your approval." />
            <Switches d={d} />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label="To decide" value={n("REQUESTED") + n("PAYMENT_VERIFIED")} tone={n("REQUESTED") + n("PAYMENT_VERIFIED") ? "warning" : undefined} />
              <StatCard label="Awaiting payment" value={n("AWAITING_PAYMENT")} />
              <StatCard label="Running now" value={n("ACTIVE")} hint={`${n("APPROVED")} scheduled`} />
              <StatCard label="Verified payments" value={d.paid === null ? "—" : d.paid.length ? d.paid.map((p) => formatMoney(p._sum.price ?? 0, p.currency)).join(" + ") : "Rs 0"} hint="Last 30 days" />
            </div>
            <nav aria-label="Promotion sections" className="flex flex-wrap gap-2">
              {(Object.keys(TABS) as Tab[]).map((t) => (
                <Link key={t} href={`/admin/promotions?tab=${t}`} aria-current={t === tab ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-full px-4 text-sm", t === tab ? "bg-ink text-paper" : "border border-line bg-white hover:border-gold")}>{TABS[t]}</Link>
              ))}
            </nav>
            {tab === "requests" && <Requests d={d} />}
            {tab === "plans" && <Plans d={d} />}
            {tab === "campaigns" && <Campaigns d={d} />}
          </div>
        );
      }}
    </Gate>
  );
}

function Switches({ d }: { d: Data }) {
  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-2 text-xl font-semibold">Status</h2>
        <Badge tone={d.switches.enabled ? "success" : "neutral"}>{d.switches.enabled ? "Open to sellers" : "Closed to sellers"}</Badge>
        <Badge tone={d.switches.payments ? "success" : "neutral"}>{d.switches.payments ? "Manual payments accepted" : "No payments accepted"}</Badge>
      </div>
      <p className="mt-2 max-w-2xl text-sm text-ink-3">While closed, sellers see no plans or prices and nothing is featured on the site. While payments are off, no request can go past “Promotion requested”.</p>
      {d.canPublish ? (
        <details className="mt-2">
          <summary className={summary}>Change</summary>
          <SimpleForm
            action={act.promotionSwitchesAction}
            columns={1}
            submit="Save switches"
            className="mt-2 max-w-2xl"
            fields={[
              { name: "enabled", label: "Open promotions to sellers", type: "checkbox", defaultValue: d.switches.enabled },
              { name: "payments", label: "Accept manual payments", type: "checkbox", defaultValue: d.switches.payments },
              { name: "instructions", label: "How sellers pay", type: "textarea", rows: 3, maxLength: 1000, defaultValue: d.switches.instructions, hint: "Shown to a seller once you accept their request. Needed before payments can be switched on." },
            ]}
          />
        </details>
      ) : (
        <p className="mt-2 text-sm text-ink-3">Only a Super Admin can change this or publish prices.</p>
      )}
    </Card>
  );
}

function Requests({ d }: { d: Data }) {
  if (d.requests.length === 0) return <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No promotion requests yet" description="Requests from sellers appear here, newest first." />;
  return (
    <ul className="space-y-4">
      {d.requests.map((r) => <RequestCard key={r.id} r={r} d={d} />)}
    </ul>
  );
}

function RequestCard({ r, d }: { r: Request; d: Data }) {
  const s = PROMOTION_STATUS[r.status];
  const canEnd = !["EXPIRED", "REJECTED", "CANCELLED"].includes(r.status);
  const running = r.status === "APPROVED" || r.status === "ACTIVE";
  const ready = d.switches.enabled && d.switches.payments;
  const targets = [...new Map(r.placements.map((p) => [p.listing?.id ?? "store", p])).values()];
  return (
    <li className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold">{r.planName}</h2>
          <p className="text-sm text-ink-3">
            <Link href={`/admin/vendors/${r.vendor.id}`} className="font-medium text-ink underline-offset-4 hover:underline">{r.vendor.store?.name ?? "Seller"}</Link>, requested {pakistanDate(r.createdAt)}
          </p>
        </div>
        <Badge tone={s.tone}>{s.label}</Badge>
      </div>
      <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <dt className="text-[13px] text-ink-4">What</dt>
          {targets.map((p) => <dd key={p.listing?.id ?? "store"}>{p.listing ? `${p.listing.title}${p.listing.status === "ACTIVE" ? "" : " (not live)"}` : `${p.store?.name}${p.category ? ` in ${p.category.name}` : ""}`}</dd>)}
        </div>
        <div><dt className="text-[13px] text-ink-4">Where</dt><dd>{[...new Set(r.placements.map((p) => PLACEMENTS[p.type].label))].join(", ")}{r.campaign ? `, ${r.campaign.title}` : ""}</dd></div>
        <div><dt className="text-[13px] text-ink-4">Price</dt><dd>{formatMoney(r.price, r.currency)} for {r.durationDays} days</dd>{r.paymentVerifiedAt && <dd className="text-ink-3">{d.canVerifyPayment ? `${r.paymentMethod}, ${r.paymentReference}` : "Payment verified"}</dd>}</div>
        <div><dt className="text-[13px] text-ink-4">Dates and views</dt><dd>{r.startsAt && r.endsAt ? `${pakistanDate(r.startsAt)} to ${pakistanDate(r.endsAt)}` : "Not scheduled"}</dd>{r.views !== null && <dd className="text-ink-3">{r.views.toLocaleString()} views while promoted</dd>}</div>
      </dl>
      {(r.vendor.status !== "APPROVED" || r.vendor.verificationStatus !== "VERIFIED") && <p className="mt-3 text-sm text-warning">{r.vendor.status !== "APPROVED" ? "This seller isn't approved at the moment." : "This seller hasn't completed verification."}</p>}
      {r.sellerNote && <p className="mt-3 rounded-xl bg-paper-2 p-3 text-sm">Seller: {r.sellerNote}</p>}
      {r.decisionNote && <p className="mt-3 text-sm text-danger">Reason given: {r.decisionNote}</p>}

      {r.status === "REQUESTED" && (ready
        ? <div className="mt-4"><ActionButton action={act.promotionAcceptAction} fields={{ id: r.id }} variant="primary" size="md">Accept and ask for payment</ActionButton></div>
        : <p className="mt-4 text-sm text-ink-3">This can be accepted once promotions are open and payments are switched on.</p>)}
      {r.status === "AWAITING_PAYMENT" && (d.canVerifyPayment
        ? (
          <details className="mt-2">
            <summary className={summary}>Record a payment you have checked</summary>
            <SimpleForm action={act.promotionPaymentAction} hidden={{ id: r.id }} submit="Payment is verified" className="mt-2" fields={[
              { name: "method", label: "How it was paid", required: true, maxLength: 60, placeholder: "Bank transfer" },
              { name: "reference", label: "Transfer reference", required: true, maxLength: 80, hint: "Each reference can be used once. Don't enter card or account numbers." },
              { name: "amount", label: "Amount received", required: true, hint: `The agreed price is ${formatMoney(r.price, r.currency)}.` },
            ]} />
          </details>
        )
        : <p className="mt-4 text-sm text-ink-3">Someone with finance access has to verify the payment.</p>)}
      {r.status === "PAYMENT_VERIFIED" && ready && (
        <SimpleForm action={act.promotionApproveAction} hidden={{ id: r.id }} submit="Approve promotion" className="mt-4" fields={[
          { name: "startsAt", label: "Start on", type: "date", hint: "Empty starts it now." },
          ...(d.campaigns.length ? [{ name: "campaignId", label: "Campaign", type: "select", options: [{ value: "", label: "None" }, ...d.campaigns.map((c) => ({ value: c.id, label: c.title }))] } satisfies FieldSpec] : []),
        ]} />
      )}
      <div className="mt-2 flex flex-wrap gap-x-6">
        {canEnd && (
          <details className="min-w-0 basis-full sm:basis-auto">
            <summary className={cn(summary, "text-danger")}>{running ? "Stop this promotion" : "Reject"}</summary>
            <SimpleForm action={act.promotionEndAction} hidden={{ id: r.id }} submit={running ? "Stop promotion" : "Reject request"} columns={1} className="mt-2 sm:w-96" fields={[{ name: "reason", label: "Reason for the seller", type: "textarea", rows: 2, required: true, maxLength: 500, hint: r.paymentVerifiedAt ? "This doesn't refund the payment. Agree that with the seller separately." : undefined }]} />
          </details>
        )}
        <details className="min-w-0">
          <summary className={summary}>History</summary>
          <ol className="space-y-1.5 pb-1 text-sm">
            {r.events.map((e) => <li key={e.id}>{pakistanDate(e.createdAt)}: {PROMOTION_STATUS[e.toStatus].label} <span className="text-ink-4">by {e.actor?.name ?? "the system"}</span></li>)}
          </ol>
        </details>
      </div>
    </li>
  );
}

const PLAN_STATUS = { DRAFT: { label: "Draft", tone: "neutral" }, PUBLISHED: { label: "Published", tone: "success" }, ARCHIVED: { label: "Archived", tone: "neutral" } } as const;

function Plans({ d }: { d: Data }) {
  return (
    <>
      <p className="max-w-2xl text-sm text-ink-3">Draft prices are only visible here. Sellers see a plan once a Super Admin has published it and promotions are open. Changing a price never changes requests already made.</p>
      <ul className="grid gap-4 xl:grid-cols-2">
        {d.plans.map((p) => {
          const editable = p.status !== "PUBLISHED" || d.canPublish;
          return (
            <li key={p.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <h2 className="text-lg font-semibold">{p.name}</h2>
                <Badge tone={PLAN_STATUS[p.status].tone}>{PLAN_STATUS[p.status].label}</Badge>
              </div>
              <p className="mt-1 text-sm">{p.price ? formatMoney(p.price, p.currency) : "No price yet"}, {p.durationDays ? `${p.durationDays} days` : "no duration yet"}, {p.slots === null ? "no limit on places" : `${p._count.requests} of ${p.slots} places used`}</p>
              <p className="mt-1 text-[13px] text-ink-3">{(p.placements as PlacementKey[]).map((k) => PLACEMENTS[k].label).join(", ") || "No placements chosen yet"}</p>
              {editable && (
                <details className="mt-1">
                  <summary className={summary}>Edit</summary>
                  <SimpleForm action={act.promotionPlanAction} hidden={{ id: p.id }} submit="Save plan" className="mt-2" fields={[
                    { name: "name", label: "Name", required: true, defaultValue: p.name, maxLength: 80 },
                    { name: "price", label: "Price (Rs)", defaultValue: p.price ? Number(p.price) : "" },
                    { name: "durationDays", label: "Days", type: "number", defaultValue: p.durationDays },
                    { name: "maxListings", label: "Listings included", type: "number", required: true, defaultValue: p.maxListings },
                    { name: "slots", label: "Places at the same time", type: "number", defaultValue: p.slots, hint: "Empty means no limit." },
                    { name: "description", label: "Description", defaultValue: p.description, maxLength: 300, wide: true },
                    ...PLACEMENT_KEYS.map((k): FieldSpec => ({ name: k, label: `${PLACEMENTS[k].label}: ${PLACEMENTS[k].where.toLowerCase()}`, type: "checkbox", wide: true, defaultValue: p.placements.includes(k) })),
                  ]} />
                </details>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {p.status !== "PUBLISHED" && d.canPublish && <ActionButton action={act.promotionPlanStatusAction} fields={{ id: p.id, status: "PUBLISHED" }} confirm={`Publish “${p.name}”? Sellers can request it at this price when promotions are open.`}>Publish</ActionButton>}
                {p.status !== "DRAFT" && <ActionButton action={act.promotionPlanStatusAction} fields={{ id: p.id, status: "DRAFT" }}>Move to draft</ActionButton>}
                {p.status !== "ARCHIVED" && <ActionButton action={act.promotionPlanStatusAction} fields={{ id: p.id, status: "ARCHIVED" }} variant="ghost">Archive</ActionButton>}
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Campaigns({ d }: { d: Data }) {
  const fields = (c?: Data["campaigns"][number]): FieldSpec[] => [
    { name: "title", label: "Title", required: true, defaultValue: c?.title, maxLength: 60, placeholder: "Eid collection" },
    { name: "subtitle", label: "Subtitle", defaultValue: c?.subtitle, maxLength: 140 },
    { name: "startsAt", label: "First day", type: "date", required: true, defaultValue: c && toPakistanDay(c.startsAt) },
    { name: "endsAt", label: "Last day", type: "date", required: true, defaultValue: c && toPakistanDay(c.endsAt, "end") },
    { name: "isActive", label: "Show on the homepage during these dates", type: "checkbox", defaultValue: c?.isActive ?? false },
  ];
  return (
    <div className="space-y-4">
      <p className="max-w-2xl text-sm text-ink-3">A campaign is a seasonal section on the homepage. It shows the promoted listings you add to it when you approve a promotion, and stays hidden while it has none.</p>
      {d.campaigns.map((c) => (
        <Card key={c.id} className="p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 className="text-lg font-semibold">{c.title}</h2>
            <Badge tone={c.isActive ? "success" : "neutral"}>{c.isActive ? "On" : "Off"}</Badge>
          </div>
          <p className="text-sm text-ink-3">{pakistanDate(c.startsAt)} to {pakistanDate(new Date(c.endsAt.getTime() - 1))}, {c._count.requests} {c._count.requests === 1 ? "promotion" : "promotions"}</p>
          <details>
            <summary className={summary}>Edit</summary>
            <SimpleForm action={act.campaignAction} hidden={{ id: c.id }} submit="Save campaign" className="mt-2" fields={fields(c)} />
          </details>
        </Card>
      ))}
      <Card className="p-5 sm:p-6">
        <h2 className="mb-4 text-xl font-semibold">New campaign</h2>
        <SimpleForm action={act.campaignAction} resetOnSuccess submit="Create campaign" fields={fields()} />
      </Card>
    </div>
  );
}
