import Link from "@/components/ui/link";
import { PackageOpen, SearchX } from "lucide-react";
import { search } from "@/server/search";
import { searchQuery, CONDITIONS, CONDITION_LABEL, type SearchQuery } from "@/schemas/listing";
import { getActor } from "@/server/auth/session";
import { ListingGrid } from "./listing-card";
import { CATEGORY_TREE } from "@/domain/categories";
import { CITIES } from "@/domain/cities";
import { EmptyState, buttonClass } from "@/components/ui/primitives";
import { FilterPanel } from "./filter-panel";
import { SaveSearchButton } from "./save-search";
import { cn } from "@/lib/utils";

const CHIP_NAME: Record<string, string> = { q: "Search", category: "Category", kind: "Type", brand: "Brand", condition: "Condition", city: "City", min: "From Rs", max: "Up to Rs", rating: "Rating", delivery: "Delivery", store: "Store" };
const CHIP_FLAG: Record<string, string> = { bargain: "Accepts offers", deals: "On sale", verified: "Verified sellers" };
const CHIP_VALUE: Record<string, string> = {
  ...CONDITION_LABEL, PRODUCT: "Store products", CLASSIFIED: "Classifieds", SERVICE: "Services", DELIVERY: "Home delivery", COLLECTION: "Collection", ONLINE: "Online / remote", ON_SITE: "On-site service",
  ...Object.fromEntries(CATEGORY_TREE.flatMap((c) => [c, ...(c.children ?? [])]).map((c) => [c.slug, c.name])),
};
function chipLabel(key: string, value: string) {
  if (CHIP_FLAG[key]) return CHIP_FLAG[key];
  return `${CHIP_NAME[key]}: ${key === "rating" ? `${value}★ & up` : ["condition", "kind", "delivery", "category"].includes(key) ? (CHIP_VALUE[value] ?? value) : value}`;
}

export type RawParams = Record<string, string | string[] | undefined>;

const SORTS: [SearchQuery["sort"], string][] = [
  ["recommended", "Recommended"],
  ["newest", "Newest"],
  ["price_asc", "Price: low to high"],
  ["price_desc", "Price: high to low"],
  ["popular", "Most popular"],
  ["rating", "Top rated"],
];

function flatten(raw: RawParams) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const s = Array.isArray(v) ? v[0] : v;
    if (s !== undefined && s !== "") out[k] = s;
  }
  return out;
}

/** Parse loosely: invalid filters are dropped instead of failing the page. */
export function parseSearch(raw: RawParams, preset: Partial<Record<string, string>> = {}): SearchQuery {
  const merged = { ...flatten(raw), ...preset } as Record<string, string>;
  const parsed = searchQuery.safeParse(merged);
  if (parsed.success) return parsed.data;
  const clean: Record<string, string> = {};
  for (const [k, v] of Object.entries(merged)) {
    if (searchQuery.safeParse({ [k]: v }).success) clean[k] = v;
  }
  return searchQuery.parse(clean);
}

function hrefWith(base: string, current: Record<string, string>, patch: Record<string, string | null>) {
  const p = new URLSearchParams(current);
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) p.delete(k);
    else p.set(k, v);
  }
  p.delete("page");
  if ("page" in patch && patch.page) p.set("page", patch.page);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

export async function BrowseResults({
  raw,
  preset = {},
  basePath,
  hide = [],
}: {
  raw: RawParams;
  preset?: Partial<Record<string, string>>;
  basePath: string;
  hide?: ("category" | "kind" | "condition" | "bargain" | "deals")[];
}) {
  const q = parseSearch(raw, preset);
  const current = flatten(raw);
  const pageSize = 24;
  const [result, actor] = await Promise.all([search.search(q, pageSize), getActor()]);
  const pages = Math.max(1, Math.ceil(result.total / pageSize));
  const activeChips = Object.entries(current).filter(([k]) => (k in CHIP_NAME || k in CHIP_FLAG) && !(k in preset));

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[250px_minmax(0,1fr)] lg:gap-8">
      <aside aria-label="Filters">
        <FilterPanel active={activeChips.filter(([k]) => k !== "q").length}>
        <form method="get" action={basePath} className="card space-y-5 p-5 text-sm">
          {q.q && <input type="hidden" name="q" value={q.q} />}
          {current.sort && <input type="hidden" name="sort" value={current.sort} />}
          {!hide.includes("category") && (
            <FilterGroup label="Category">
              <select name="category" aria-label="Category" defaultValue={current.category ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
                <option value="">All categories</option>
                {CATEGORY_TREE.map((c) => (
                  <optgroup key={c.slug} label={c.name}>
                    <option value={c.slug}>All {c.name}</option>
                    {c.children?.map((ch) => (
                      <option key={ch.slug} value={ch.slug}>
                        {ch.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </FilterGroup>
          )}
          {!hide.includes("kind") && (
            <FilterGroup label="Listing type">
              <select name="kind" aria-label="Listing type" defaultValue={current.kind ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
                <option value="">Everything</option>
                <option value="PRODUCT">Store products</option>
                <option value="CLASSIFIED">Classifieds</option>
                <option value="SERVICE">Services</option>
              </select>
            </FilterGroup>
          )}
          {!hide.includes("condition") && (
            <FilterGroup label="Condition">
              <select name="condition" aria-label="Condition" defaultValue={current.condition ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
                <option value="">Any condition</option>
                {CONDITIONS.map((c) => (
                  <option key={c} value={c}>
                    {CONDITION_LABEL[c]}
                  </option>
                ))}
              </select>
            </FilterGroup>
          )}
          <FilterGroup label="Price (Rs)">
            <div className="flex items-center gap-2">
              <input name="min" inputMode="numeric" placeholder="Min" aria-label="Minimum price (Rs)" defaultValue={current.min} className="w-full rounded-lg border border-line bg-white px-2.5 py-2" />
              <span className="text-ink-4">–</span>
              <input name="max" inputMode="numeric" placeholder="Max" aria-label="Maximum price (Rs)" defaultValue={current.max} className="w-full rounded-lg border border-line bg-white px-2.5 py-2" />
            </div>
          </FilterGroup>
          <FilterGroup label="Location">
            <select name="city" aria-label="Location" defaultValue={current.city ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
              <option value="">All of Pakistan</option>
              {CITIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </FilterGroup>
          <FilterGroup label="Rating">
            <select name="rating" aria-label="Minimum rating" defaultValue={current.rating ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
              <option value="">Any rating</option>
              <option value="4">4★ & up</option>
              <option value="3">3★ & up</option>
            </select>
          </FilterGroup>
          <FilterGroup label="Delivery">
            <select name="delivery" aria-label="Delivery" defaultValue={current.delivery ?? ""} className="w-full rounded-lg border border-line bg-white px-2.5 py-2">
              <option value="">Any</option>
              <option value="DELIVERY">Home delivery</option>
              <option value="COLLECTION">Collection</option>
              <option value="ONLINE">Online / remote</option>
              <option value="ON_SITE">On-site service</option>
            </select>
          </FilterGroup>
          <div>
            {!hide.includes("bargain") && <Toggle name="bargain" label="Accepts offers" checked={current.bargain === "1"} />}
            {!hide.includes("deals") && <Toggle name="deals" label="On sale" checked={current.deals === "1"} />}
            <Toggle name="verified" label="Verified sellers only" checked={current.verified === "1"} />
          </div>
          <div className="flex gap-2 pt-1">
            <button className={buttonClass("primary", "sm", "flex-1")}>Apply</button>
            <Link href={q.q ? `${basePath}?q=${encodeURIComponent(q.q)}` : basePath} className={buttonClass("ghost", "sm")}>
              Reset
            </Link>
          </div>
        </form>
        </FilterPanel>
      </aside>

      <section aria-live="polite">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-ink-3">
            <span className="font-semibold text-ink">{result.total.toLocaleString()}</span> {result.total === 1 ? "result" : "results"}
            {q.q && (
              <>
                {" "}
                for <span className="font-semibold text-ink">“{q.q}”</span>
              </>
            )}
          </p>
          <div className="flex min-w-0 max-w-full items-center gap-2 max-lg:w-full max-lg:flex-wrap">
            {actor && <SaveSearchButton query={current} />}
            <div role="group" aria-label="Sort results" className="no-scrollbar flex min-w-0 gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 text-[13px]">
              {SORTS.map(([key, label]) => (
                <Link
                  key={key}
                  href={hrefWith(basePath, current, { sort: key === "recommended" ? null : key })}
                  className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full px-3 py-1", q.sort === key ? "bg-ink text-paper" : "text-ink-3 hover:text-ink")}
                  aria-current={q.sort === key ? "true" : undefined}
                >
                  {label}
                </Link>
              ))}
            </div>
          </div>
        </div>
        {activeChips.length > 0 && (
          <div className="mb-4 flex flex-wrap gap-2">
            {activeChips.map(([k, v]) => (
              <Link key={k} href={hrefWith(basePath, current, { [k]: null })} aria-label={`Remove filter ${chipLabel(k, v)}`} className="tap inline-flex items-center gap-1.5 rounded-full bg-gold-wash px-3 py-1 text-[13px] text-gold-ink hover:bg-gold/20">
                {chipLabel(k, v)} <span aria-hidden>✕</span>
              </Link>
            ))}
          </div>
        )}
        <h2 className="sr-only">Results</h2>
        {result.items.length === 0 && activeChips.length === 0 && !q.q ? (
          // Nothing listed here at all (not a filter problem): say so plainly — AUD-03 asks
          // for empty collections to be clearly marked, never padded with placeholder items.
          <EmptyState
            icon={<PackageOpen className="h-8 w-8" />}
            title="No listings in this collection yet"
            description="Sellers haven't listed anything here so far. Browse the wider marketplace, or be the first to sell in this category."
            action={
              <div className="flex flex-wrap justify-center gap-2">
                <Link href="/search" className={buttonClass("outline", "sm")}>
                  Browse all listings
                </Link>
                <Link href="/sell" className={buttonClass("primary", "sm")}>
                  Sell an item
                </Link>
              </div>
            }
          />
        ) : result.items.length === 0 ? (
          <EmptyState
            icon={<SearchX className="h-8 w-8" />}
            title={q.q ? `No results for “${q.q}”` : "Nothing matches those filters"}
            description="Try removing a filter, widening the price range or searching a different term."
            action={
              <Link href={basePath} className={buttonClass("outline", "sm")}>
                Clear filters
              </Link>
            }
          />
        ) : (
          <ListingGrid items={result.items} />
        )}
        {pages > 1 && (
          <nav aria-label="Pagination" className="mt-10 flex items-center justify-center gap-2">
            {q.page > 1 && (
              <Link className={buttonClass("outline", "sm")} href={hrefWith(basePath, current, { page: String(q.page - 1) })}>
                ← Previous
              </Link>
            )}
            <span className="px-3 text-sm text-ink-3">
              Page {q.page} of {pages}
            </span>
            {q.page < pages && (
              <Link className={buttonClass("outline", "sm")} href={hrefWith(basePath, current, { page: String(q.page + 1) })}>
                Next →
              </Link>
            )}
          </nav>
        )}
      </section>
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wider text-ink-4">{label}</p>
      {children}
    </div>
  );
}

function Toggle({ name, label, checked }: { name: string; label: string; checked: boolean }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-2.5">
      <input type="checkbox" name={name} value="1" defaultChecked={checked} className="h-4 w-4 accent-[var(--color-gold)]" />
      <span>{label}</span>
    </label>
  );
}
