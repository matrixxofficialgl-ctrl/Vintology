import Image from "next/image";
import Link from "@/components/ui/link";
import { cn } from "@/lib/utils";

/** `responsive` steps the mark and wordmark down below 400px so the header fits a 320px phone. */
export function Logo({ className, withWordmark = true, size = 40, dark = false, responsive = false }: { className?: string; withWordmark?: boolean; size?: number; dark?: boolean; responsive?: boolean }) {
  return (
    <Link href="/" className={cn("tap group inline-flex items-center", responsive ? "gap-1.5 min-[400px]:gap-2.5" : "gap-2.5", className)} aria-label="Vintology home">
      <Image src="/brand/vintology-logo.png" alt="" width={size} height={size} priority className={cn("rounded-full shadow-sm transition-transform duration-300 group-hover:scale-105", responsive && "h-8 w-8 min-[400px]:h-auto min-[400px]:w-auto")} />
      {withWordmark && (
        <span className={cn("font-display font-semibold", responsive ? "text-[15px] tracking-[0.06em] min-[360px]:text-[18px] min-[360px]:tracking-[0.1em] min-[400px]:text-[22px] min-[400px]:tracking-[0.14em]" : "text-[22px] tracking-[0.14em]", dark ? "text-paper" : "text-ink")}>
          VINTOLOGY
        </span>
      )}
    </Link>
  );
}
