"use client";
import { useSyncExternalStore } from "react";
import { formatMoney, toMinor, fromMinor } from "@/lib/money";
import { DISPLAY_CURRENCY_COOKIE, convertMinorForDisplay, isSupportedCurrency } from "@/lib/currencies";

/**
 * Renders a price in the visitor's display currency when one is chosen
 * (approximate conversion, marked ≈). The listing currency amount is what
 * checkout charges. Server/first render shows the listing currency.
 */
export function DisplayPrice({ value, currency = "PKR" }: { value: string; currency?: string }) {
  const display = useSyncExternalStore(
    () => () => {},
    () => {
      const m = document.cookie.match(new RegExp(`(?:^|; )${DISPLAY_CURRENCY_COOKIE}=([^;]*)`));
      return m && isSupportedCurrency(m[1]) && m[1] !== currency ? m[1] : null;
    },
    () => null,
  );
  if (!display) return <>{formatMoney(value, currency)}</>;
  const converted = convertMinorForDisplay(toMinor(value), currency, display);
  if (converted === null) return <>{formatMoney(value, currency)}</>;
  return (
    <span title={`Approximate. Charged in ${currency}: ${formatMoney(value, currency)}`}>
      ≈ {formatMoney(fromMinor(converted), display)}
    </span>
  );
}
