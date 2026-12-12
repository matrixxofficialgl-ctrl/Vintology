import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function Logo({ className, withWordmark = true, size = 40, dark = false }: { className?: string; withWordmark?: boolean; size?: number; dark?: boolean }) {
  return (
    <Link href="/" className={cn("group inline-flex items-center gap-2.5", className)} aria-label="Vintology home">
      <Image src="/brand/vintology-logo.png" alt="" width={size} height={size} priority className="rounded-full shadow-sm transition-transform duration-300 group-hover:scale-105" />
      {withWordmark && (
        <span className={cn("font-display text-[22px] font-semibold tracking-[0.14em]", dark ? "text-paper" : "text-ink")}>
          VINTOLOGY
        </span>
      )}
    </Link>
  );
}
