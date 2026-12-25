"use client";

import { useState, type ReactNode } from "react";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/** Filters sit beside the results on desktop; below that they fold away so the results come first. */
export function FilterPanel({ active, children }: { active: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="browse-filters"
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2 rounded-full border border-line-2 bg-white px-4 text-sm font-medium lg:hidden"
      >
        <SlidersHorizontal className="h-4 w-4 text-gold-ink" aria-hidden />
        Filters
        {active > 0 && <span className="rounded-full bg-ink px-2 py-0.5 text-[12px] text-paper">{active} on</span>}
        <ChevronDown className={cn("ml-auto h-4 w-4 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <div id="browse-filters" className={cn("max-lg:mt-3 lg:sticky lg:top-36 lg:block", !open && "hidden")}>
        {children}
      </div>
    </>
  );
}
