"use client";
import { useSyncExternalStore } from "react";
import { DISPLAY_CURRENCY_COOKIE, SUPPORTED_CURRENCIES, isSupportedCurrency } from "@/lib/currencies";

/** Display-currency picker. Display only — checkout charges the listing currency. */
export function CurrencySwitcher() {
  const value = useSyncExternalStore(
    () => () => {},
    () => {
      const m = document.cookie.match(new RegExp(`(?:^|; )${DISPLAY_CURRENCY_COOKIE}=([^;]*)`));
      return m && isSupportedCurrency(m[1]) ? m[1] : "PKR";
    },
    () => "PKR",
  );
  return (
    <label className="flex items-center gap-1 text-[12px] text-paper/80">
      <span className="sr-only">Display currency</span>
      <select
        aria-label="Display currency (approximate conversion; checkout charges the listing currency)"
        className="rounded bg-transparent py-0.5 font-medium text-paper/90 outline-none [&>option]:text-ink"
        value={value}
        onChange={(e) => {
          document.cookie = `${DISPLAY_CURRENCY_COOKIE}=${e.target.value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
          window.location.reload();
        }}
      >
        {SUPPORTED_CURRENCIES.map((c) => (
          <option key={c} value={c}>
            {c}
          </option>
        ))}
      </select>
    </label>
  );
}
