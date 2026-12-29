import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function timeAgo(date: Date | string) {
  const d = typeof date === "string" ? new Date(date) : date;
  const s = Math.round((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 30) return `${days}d ago`;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

/** Always Pakistan time: the server runs on UTC, so without it pages would show times five hours early. */
export function formatDate(date: Date | string, withTime = false) {
  const d = typeof date === "string" ? new Date(date) : date;
  return d.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Karachi", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
}

export function timeLeft(date: Date | string) {
  const ms = new Date(date).getTime() - Date.now();
  if (ms <= 0) return "expired";
  const h = Math.floor(ms / 3_600_000);
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h left`;
  const m = Math.floor((ms % 3_600_000) / 60_000);
  return `${h}h ${m}m left`;
}

export function titleCase(s: string) {
  return s.toLowerCase().replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Read a string field from FormData (trimmed); undefined when empty. */
export function str(fd: FormData, key: string): string | undefined {
  const v = fd.get(key);
  if (typeof v !== "string") return undefined;
  const t = v.trim();
  return t === "" ? undefined : t;
}

export function bool(fd: FormData, key: string) {
  const v = fd.get(key);
  return v === "on" || v === "true" || v === "1";
}

/** Only allow same-site relative redirects (prevents open redirects). */
export function safeNext(next: string | undefined | null, fallback = "/") {
  // Reject control characters (header/log injection via %0d%0a etc.) and backslashes.
  if (!next || /[\u0000-\u001f\u007f]/.test(next) || next.includes("\\")) return fallback;
  if (!next.startsWith("/") || next.startsWith("//")) return fallback;
  return next;
}
