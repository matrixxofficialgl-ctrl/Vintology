import Link from "@/components/ui/link";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { MoneyLike } from "@/lib/money";
import { DisplayPrice } from "./display-price";

// ----------------------------------------------------------------- buttons

type Variant = "primary" | "gold" | "outline" | "ghost" | "danger" | "subtle";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-all duration-200 disabled:pointer-events-none disabled:opacity-50 select-none whitespace-nowrap";
const variants: Record<Variant, string> = {
  primary: "bg-ink text-paper hover:bg-ink-2 shadow-sm hover:shadow-md",
  gold: "bg-gold text-ink hover:bg-gold-2 shadow-sm hover:shadow-md",
  outline: "border border-ink/80 text-ink hover:bg-ink hover:text-paper",
  ghost: "text-ink-2 hover:bg-paper-2",
  danger: "bg-danger text-white hover:brightness-110",
  subtle: "bg-paper-2 text-ink hover:bg-line",
};
const sizes: Record<Size, string> = { sm: "h-8 px-3.5 text-[13px]", md: "h-10 px-5 text-sm", lg: "h-12 px-7 text-[15px]" };

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

export function Button({ variant = "primary", size = "md", className, ...props }: ComponentProps<"button"> & { variant?: Variant; size?: Size }) {
  return <button className={buttonClass(variant, size, className)} {...props} />;
}

export function ButtonLink({ variant = "primary", size = "md", className, ...props }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...props} />;
}

// ----------------------------------------------------------------- form fields

const fieldBase =
  "w-full rounded-xl border border-line-2 bg-white px-3.5 text-[15px] text-ink placeholder:text-ink-4 transition focus:border-gold focus:outline-none focus:ring-4 focus:ring-gold/15 disabled:bg-paper-2";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(fieldBase, "h-11", className)} {...props} />;
}
export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(fieldBase, "min-h-28 py-2.5 leading-6", className)} {...props} />;
}
export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(fieldBase, "h-11 appearance-none bg-[length:12px] bg-[right_14px_center] bg-no-repeat pr-9", className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' fill='none' stroke='%2357534c' stroke-width='1.6'/%3E%3C/svg%3E\")" }} {...props}>
      {children}
    </select>
  );
}

export function Field({ label, hint, error, children, className, htmlFor }: { label?: ReactNode; hint?: ReactNode; error?: string[] | string; children: ReactNode; className?: string; htmlFor?: string }) {
  const err = Array.isArray(error) ? error[0] : error;
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="block text-[13px] font-medium text-ink-2">
          {label}
        </label>
      )}
      {children}
      {err ? <p className="text-[13px] text-danger">{err}</p> : hint ? <p className="text-[13px] text-ink-4">{hint}</p> : null}
    </div>
  );
}

export function Checkbox({ label, className, ...props }: ComponentProps<"input"> & { label: ReactNode }) {
  return (
    <label className={cn("flex cursor-pointer items-start gap-2.5 text-sm text-ink-2", className)}>
      <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-2 accent-ink" {...props} />
      <span>{label}</span>
    </label>
  );
}

// ----------------------------------------------------------------- display

type Tone = "neutral" | "gold" | "success" | "warning" | "danger" | "info" | "ink";
const tones: Record<Tone, string> = {
  neutral: "bg-paper-2 text-ink-2 border-line",
  gold: "bg-gold-wash text-gold-ink border-gold/30",
  success: "bg-success-wash text-success border-success/20",
  warning: "bg-warning-wash text-warning border-warning/20",
  danger: "bg-danger-wash text-danger border-danger/20",
  info: "bg-info-wash text-info border-info/20",
  ink: "bg-ink text-paper border-ink",
};
export function Badge({ tone = "neutral", className, children }: { tone?: Tone; className?: string; children: ReactNode }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-medium leading-5", tones[tone], className)}>{children}</span>;
}

export function Card({ className, children, ...props }: ComponentProps<"div">) {
  return (
    <div className={cn("card", className)} {...props}>
      {children}
    </div>
  );
}

export function PageHeader({ title, description, actions, eyebrow }: { title: ReactNode; description?: ReactNode; actions?: ReactNode; eyebrow?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="mb-1 font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">{eyebrow}</p>}
        <h1 className="text-3xl font-semibold text-ink sm:text-4xl">{title}</h1>
        {description && <p className="mt-1.5 max-w-2xl text-[15px] text-ink-3">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function SectionTitle({ title, href, linkLabel = "View all", subtitle }: { title: ReactNode; href?: string; linkLabel?: string; subtitle?: ReactNode }) {
  return (
    <div className="mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 className="text-2xl font-semibold sm:text-[28px]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-sm text-ink-3">{subtitle}</p>}
      </div>
      {href && (
        <Link href={href} className="shrink-0 text-sm font-medium text-gold-ink underline-offset-4 hover:underline">
          {linkLabel} →
        </Link>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, description, action }: { icon?: ReactNode; title: string; description?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line-2 bg-white/60 px-6 py-14 text-center">
      {icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-gold-wash text-gold-ink">{icon}</div>}
      <h2 className="font-display text-2xl font-semibold">{title}</h2>
      {description && <p className="mt-1 max-w-md text-sm text-ink-3">{description}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function StatCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "warning" | "danger" | "success" }) {
  return (
    <div className="card p-4 sm:p-5">
      <p className="text-[12px] font-medium uppercase tracking-wider text-ink-4">{label}</p>
      <p className={cn("mt-1.5 font-display text-[28px] font-semibold leading-none tabular-nums", tone === "warning" && "text-warning", tone === "danger" && "text-danger", tone === "success" && "text-success")}>{value}</p>
      {hint && <p className="mt-1.5 text-[13px] text-ink-3">{hint}</p>}
    </div>
  );
}

export function Price({ value, compareAt, currency = "PKR", className, size = "md" }: { value: MoneyLike; compareAt?: MoneyLike | null; currency?: string; className?: string; size?: "sm" | "md" | "lg" }) {
  const hasCompare = compareAt !== null && compareAt !== undefined && Number(String(compareAt)) > Number(String(value));
  const pct = hasCompare ? Math.round((1 - Number(String(value)) / Number(String(compareAt))) * 100) : 0;
  return (
    <span className={cn("inline-flex flex-wrap items-baseline gap-x-2", className)}>
      <span className={cn("font-semibold tabular-nums text-ink", size === "sm" && "text-[15px]", size === "md" && "text-lg", size === "lg" && "font-display text-4xl")}><DisplayPrice value={String(value)} currency={currency} /></span>
      {hasCompare && (
        <>
          <span className="text-[13px] tabular-nums text-ink-4 line-through"><DisplayPrice value={String(compareAt)} currency={currency} /></span>
          <span className="text-[12px] font-semibold text-danger">−{pct}%</span>
        </>
      )}
    </span>
  );
}

function StarShape({ size, fill }: { size: number; fill: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" className="block">
      <path d="M10 1.5l2.6 5.3 5.9.9-4.25 4.1 1 5.85L10 14.9l-5.25 2.75 1-5.85L1.5 7.7l5.9-.9z" fill={fill} />
    </svg>
  );
}

export function Stars({ value, count, size = 14 }: { value: number; count?: number; size?: number }) {
  const full = Math.round(value * 2) / 2;
  return (
    <span className="inline-flex items-center gap-1" role="img" aria-label={`${value.toFixed(1)} out of 5 stars`}>
      <span className="inline-flex" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => (
          // half stars: a gold star clipped to half width over a grey one (no SVG ids, so no duplicates)
          <span key={i} className="relative inline-block" style={{ width: size, height: size }}>
            <StarShape size={size} fill={full >= i ? "var(--color-gold)" : "var(--color-line-2)"} />
            {full < i && full >= i - 0.5 && (
              <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: size / 2 }}>
                <StarShape size={size} fill="var(--color-gold)" />
              </span>
            )}
          </span>
        ))}
      </span>
      {count !== undefined && <span className="text-[12px] text-ink-4">({count})</span>}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("skeleton", className)} />;
}

export function GridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5 lg:grid-cols-4">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[4/5] w-full rounded-2xl" />
          <Skeleton className="mt-3 h-4 w-3/4" />
          <Skeleton className="mt-2 h-4 w-1/3" />
        </div>
      ))}
    </div>
  );
}

export function PageSkeleton() {
  return (
    <div className="container-vt py-8">
      <Skeleton className="mb-2 h-4 w-24" />
      <Skeleton className="mb-8 h-10 w-72" />
      <GridSkeleton />
    </div>
  );
}

export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="card divide-y divide-line">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="h-10 w-10 rounded-lg" />
          <Skeleton className="h-4 flex-1" />
          <Skeleton className="h-4 w-20" />
        </div>
      ))}
    </div>
  );
}

export function DashSkeleton() {
  return (
    <div>
      <Skeleton className="mb-6 h-10 w-64" />
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 rounded-2xl" />
        ))}
      </div>
      <TableSkeleton />
    </div>
  );
}

export function Table({ children, className }: { children: ReactNode; className?: string }) {
  return (
    // relative: keeps absolutely-positioned descendants (sr-only labels) inside the scroller on phones
    <div className={cn("card relative overflow-x-auto", className)}>
      <table className="w-full min-w-[640px] text-left text-sm">{children}</table>
    </div>
  );
}
export const Th = ({ children, className }: { children?: ReactNode; className?: string }) => (
  <th className={cn("border-b border-line bg-paper/60 px-4 py-3 text-[12px] font-semibold uppercase tracking-wider text-ink-4", className)}>{children}</th>
);
export const Td = ({ children, className, colSpan }: { children?: ReactNode; className?: string; colSpan?: number }) => (
  <td colSpan={colSpan} className={cn("border-b border-line/70 px-4 py-3 align-middle", className)}>{children}</td>
);
