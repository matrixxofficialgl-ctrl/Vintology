import { formatMoney, fromMinor } from "@/lib/money";

export function SummaryRow({ label, minor, negative, strong }: { label: string; minor: number; negative?: boolean; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between border-t border-line pt-3 text-lg font-semibold" : "flex justify-between text-sm text-ink-2"}>
      <span>{label}</span>
      <span className={negative ? "text-success tabular-nums" : "tabular-nums"}>
        {negative && minor > 0 ? "−" : ""}
        {minor === 0 && !strong && label.toLowerCase().includes("delivery") ? "Free" : formatMoney(fromMinor(minor))}
      </span>
    </div>
  );
}
