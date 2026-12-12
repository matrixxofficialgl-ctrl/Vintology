"use client";

import { ThumbsUp } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { helpfulAction } from "@/app/actions/shop";

export function HelpfulButton({ reviewId, count }: { reviewId: string; count: number }) {
  return (
    <ActionForm action={helpfulAction}>
      <input type="hidden" name="reviewId" value={reviewId} />
      <button className="inline-flex items-center gap-1.5 text-[12px] text-ink-3 hover:text-ink">
        <ThumbsUp className="h-3.5 w-3.5" /> Helpful ({count})
      </button>
    </ActionForm>
  );
}
