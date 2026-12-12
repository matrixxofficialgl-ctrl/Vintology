"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Search, MapPin } from "lucide-react";
import { Suspense, useState } from "react";
import { CATEGORY_TREE } from "@/domain/categories";
import { cn } from "@/lib/utils";
import { CITIES } from "@/domain/cities";


type Props = { compact?: boolean; className?: string };
type Initial = { q: string; category: string; city: string };
const EMPTY: Initial = { q: "", category: "", city: "" };

/** Prefills from the current query string, which streams in at request time. */
export function SearchBar(props: Props) {
  return (
    <Suspense fallback={<SearchForm {...props} initial={EMPTY} />}>
      <SearchBarLive {...props} />
    </Suspense>
  );
}

function SearchBarLive(props: Props) {
  const params = useSearchParams();
  const initial = { q: params.get("q") ?? "", category: params.get("category") ?? "", city: params.get("city") ?? "" };
  return <SearchForm key={params.toString()} {...props} initial={initial} />;
}

function SearchForm({ compact = false, className, initial }: Props & { initial: Initial }) {
  const router = useRouter();
  const [q, setQ] = useState(initial.q);
  const [category, setCategory] = useState(initial.category);
  const [city, setCity] = useState(initial.city);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    if (category) sp.set("category", category);
    if (city) sp.set("city", city);
    router.push(`/search?${sp.toString()}`);
  }

  return (
    <form onSubmit={submit} role="search" className={cn("flex h-12 w-full items-stretch overflow-hidden rounded-full border border-line-2 bg-white shadow-sm focus-within:border-gold focus-within:ring-4 focus-within:ring-gold/15", className)}>
      {!compact && (
        <select aria-label="Category" value={category} onChange={(e) => setCategory(e.target.value)} className="hidden w-40 shrink-0 cursor-pointer border-r border-line bg-paper/60 px-4 text-sm text-ink-2 outline-none lg:block">
          <option value="">All categories</option>
          {CATEGORY_TREE.map((c) => (
            <option key={c.slug} value={c.slug}>
              {c.name}
            </option>
          ))}
        </select>
      )}
      <label className="flex min-w-0 flex-1 items-center gap-2 pl-4">
        <Search className="h-4 w-4 shrink-0 text-ink-4" aria-hidden />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="What are you looking for?" aria-label="Search Vintology" className="h-full w-full min-w-0 bg-transparent text-[15px] outline-none placeholder:text-ink-4" />
      </label>
      {!compact && (
        <label className="hidden items-center gap-1.5 border-l border-line px-3 md:flex">
          <MapPin className="h-4 w-4 text-gold-ink" aria-hidden />
          <select aria-label="Location" value={city} onChange={(e) => setCity(e.target.value)} className="cursor-pointer bg-transparent text-sm text-ink-2 outline-none">
            <option value="">All Pakistan</option>
            {CITIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
      )}
      <button type="submit" className="m-1 rounded-full bg-ink px-5 text-sm font-medium text-paper transition hover:bg-ink-2">
        Search
      </button>
    </form>
  );
}
