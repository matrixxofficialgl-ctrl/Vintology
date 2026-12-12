"use client";

import { Bookmark } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { saveSearchAction } from "@/app/actions/shop";

export function SaveSearchButton({ query }: { query: Record<string, string> }) {
  const name = query.q ? `“${query.q}”` : query.category ? `Category: ${query.category}` : "My search";
  return (
    <ActionForm action={saveSearchAction}>
      <input type="hidden" name="query" value={JSON.stringify(query)} />
      <input type="hidden" name="name" value={name} />
      <button className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[13px] hover:border-gold" title="Get notified about new matches">
        <Bookmark className="h-3.5 w-3.5" /> Save search
      </button>
    </ActionForm>
  );
}
