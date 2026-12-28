import { formatMoney, fromMinor } from "@/lib/money";

export function SummaryRow({ label, minor, currency, negative, strong }: { label: string; minor: number; currency: string; negative?: boolean; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between border-t border-line pt-3 text-lg font-semibold" : "flex justify-between text-sm text-ink-2"}>
      <span>{label}</span>
      <span className={negative ? "text-success tabular-nums" : "tabular-nums"}>
        {negative && minor > 0 ? "−" : ""}
        {minor === 0 && !strong && label.toLowerCase().includes("delivery") ? "Free" : formatMoney(fromMinor(minor), currency)}
      </span>
    </div>
  );
}
