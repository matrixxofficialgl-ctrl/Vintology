"use client";

import { Heart, UserPlus, UserCheck } from "lucide-react";
import { ActionForm } from "@/components/ui/action-form";
import { toggleFollowAction, toggleWishlistAction } from "@/app/actions/shop";
import { cn } from "@/lib/utils";
import { buttonClass } from "@/components/ui/primitives";

export function FollowButton({ vendorId, following, signedIn }: { vendorId: string; following: boolean; signedIn: boolean }) {
  if (!signedIn)
    return (
      <a href="/login" className={buttonClass("outline", "sm")}>
        <UserPlus className="h-4 w-4" /> Follow
      </a>
    );
  return (
    <ActionForm action={toggleFollowAction} successToast={false}>
      <input type="hidden" name="vendorId" value={vendorId} />
      <button className={buttonClass(following ? "subtle" : "outline", "sm")}>
        {following ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
        {following ? "Following" : "Follow"}
      </button>
    </ActionForm>
  );
}

export function WishlistButton({ listingId, saved, signedIn, className }: { listingId: string; saved: boolean; signedIn: boolean; className?: string }) {
  if (!signedIn)
    return (
      <a href="/login" className={cn(buttonClass("outline", "md"), className)} aria-label="Save to wishlist">
        <Heart className="h-4 w-4" /> Save
      </a>
    );
  return (
    <ActionForm action={toggleWishlistAction} className={className}>
      <input type="hidden" name="listingId" value={listingId} />
      <button className={cn(buttonClass("outline", "md"), "w-full", saved && "border-gold text-gold-ink")} aria-pressed={saved}>
        <Heart className={cn("h-4 w-4", saved && "fill-current")} /> {saved ? "Saved" : "Save"}
      </button>
    </ActionForm>
  );
}
