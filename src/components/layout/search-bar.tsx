"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Search, MapPin, X } from "lucide-react";
import { Suspense, useId, useRef, useState } from "react";
import { CATEGORY_TREE } from "@/domain/categories";
import { cn } from "@/lib/utils";
import { CITIES } from "@/domain/cities";

type Props = { compact?: boolean; className?: string };
type Initial = { q: string; category: string; city: string };
const EMPTY: Initial = { q: "", category: "", city: "" };

/** Category and sub-category names, offered as typing suggestions (no server round trip). */
const SUGGESTIONS = [...new Set(CATEGORY_TREE.flatMap((c) => [c.name, ...(c.children ?? []).flatMap((ch) => [ch.name, ...(ch.children ?? []).map((g) => g.name)])]))];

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
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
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
    // text-ink is set on the form itself: this bar also sits on dark sections (the homepage
    // hero is text-paper), and an input that inherits white text on a white field looks
    // dead — the cursor and typed characters are invisible (AUD-01).
    <form onSubmit={submit} role="search" className={cn("flex h-12 w-full items-stretch overflow-hidden rounded-full border border-line-2 bg-white text-ink shadow-sm focus-within:border-gold focus-within:ring-4 focus-within:ring-gold/15", className)}>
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
      <div className="flex min-w-0 flex-1 items-center">
        {/* The icon submits too, like the Search button (it is not a separate tab stop). */}
        <button type="submit" tabIndex={-1} aria-label="Search" className="grid h-full w-10 shrink-0 place-items-center pl-1.5 text-ink-4 hover:text-ink">
          <Search className="h-4 w-4" aria-hidden />
        </button>
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="What are you looking for?"
          aria-label="Search Vintology"
          list={listId}
          enterKeyHint="search"
          autoComplete="off"
          className="h-full w-full min-w-0 bg-transparent text-[15px] text-ink caret-ink outline-none placeholder:text-ink-4 [&::-webkit-calendar-picker-indicator]:m-0 [&::-webkit-calendar-picker-indicator]:w-0 [&::-webkit-calendar-picker-indicator]:p-0 [&::-webkit-calendar-picker-indicator]:opacity-0"
        />
        <datalist id={listId}>
          {SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
        {q && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => (setQ(""), inputRef.current?.focus())}
            className="grid h-full w-10 shrink-0 place-items-center text-ink-4 hover:text-ink focus-visible:text-ink"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      {!compact && (
        <label className="hidden items-stretch gap-1.5 border-l border-line px-3 md:flex">
          <MapPin className="h-4 w-4 self-center text-gold-ink" aria-hidden />
          <select aria-label="Location" value={city} onChange={(e) => setCity(e.target.value)} className="h-full cursor-pointer bg-transparent text-sm text-ink-2 outline-none">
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
