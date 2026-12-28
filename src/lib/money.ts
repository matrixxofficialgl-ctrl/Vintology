/**
 * Money helpers. All arithmetic happens in integer minor units (paisa/cents)
 * to avoid floating point drift. Values coming from the database (Decimal)
 * are converted exactly from their string representation.
 */

export type MoneyLike = number | string | { toString(): string };

/** Convert a major-unit amount ("12000.50", Decimal, 12000.5) to integer minor units. */
export function toMinor(value: MoneyLike): number {
  const raw = typeof value === "number" ? value.toFixed(2) : value.toString().trim();
  if (!/^-?\d+(\.\d+)?$/.test(raw)) throw new Error(`Invalid money value: ${raw}`);
  const negative = raw.startsWith("-");
  const [whole, frac = ""] = raw.replace("-", "").split(".");
  const cents = Number(whole) * 100 + Number((frac + "00").slice(0, 2));
  // round half up on the third decimal, if any
  const roundUp = frac.length > 2 && Number(frac[2]) >= 5 ? 1 : 0;
  const result = cents + roundUp;
  if (!Number.isSafeInteger(result)) throw new Error("Money value out of range");
  return negative ? -result : result;
}

/** Convert integer minor units to a fixed 2dp string suitable for Decimal columns. */
export function fromMinor(minor: number): string {
  if (!Number.isInteger(minor)) throw new Error("Minor units must be an integer");
  const negative = minor < 0;
  const abs = Math.abs(minor);
  const s = `${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, "0")}`;
  return negative ? `-${s}` : s;
}

const SYMBOLS: Record<string, string> = { PKR: "Rs", USD: "$", CAD: "CA$", GBP: "£", EUR: "€" };

/** Human formatting: "Rs 12,000" (decimals only when non-zero). */
export function formatMoney(value: MoneyLike, currency = "PKR"): string {
  const minor = toMinor(value);
  const major = minor / 100;
  const hasCents = minor % 100 !== 0;
  const n = major.toLocaleString("en-US", {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: 2,
  });
  return `${currencySymbol(currency)} ${n}`;
}

/** How prices in this currency are marked, e.g. "Rs". */
export function currencySymbol(currency: string): string {
  return SYMBOLS[currency] ?? currency;
}

/** Percentage of a minor amount, rounded half-up to the nearest minor unit. */
export function percentOf(minor: number, percent: number): number {
  return Math.round((minor * percent) / 100);
}

/** Split `total` across `weights` proportionally; remainders go to the largest weights so the sum is exact. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const floored = raw.map(Math.floor);
  let remainder = total - floored.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  for (const { i } of order) {
    if (remainder <= 0) break;
    floored[i] += 1;
    remainder -= 1;
  }
  return floored;
}
