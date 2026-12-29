/** "2026-12-29" from a date field → that day's start (or end) in Pakistan, which has no clock changes. */
export function pakistanDay(value: string | undefined | null, edge: "start" | "end" = "start") {
  if (!value) return undefined;
  const start = new Date(`${value}T00:00:00+05:00`);
  return edge === "end" ? new Date(start.getTime() + 86_400_000) : start;
}

/** The reverse, for a date field's current value. */
export const toPakistanDay = (d: Date, edge: "start" | "end" = "start") => new Date(d.getTime() + 5 * 3_600_000 - (edge === "end" ? 1 : 0)).toISOString().slice(0, 10);

/** "1 Jan 2027" as the date is in Pakistan. */
export const pakistanDate = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi" });
