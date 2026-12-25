import Link from "./link";
import { buttonClass } from "./primitives";

/** Previous / next links that keep the current filters. Renders nothing for a single page. */
export function Pager({ path, page, pages, params = {} }: { path: string; page: number; pages: number; params?: Record<string, string | undefined> }) {
  if (pages <= 1) return null;
  const href = (p: number) => {
    const q = new URLSearchParams(Object.entries(params).filter((e): e is [string, string] => !!e[1]));
    if (p > 1) q.set("page", String(p));
    const s = q.toString();
    return s ? `${path}?${s}` : path;
  };
  return (
    <nav aria-label="Pages" className="mt-6 flex flex-wrap items-center justify-center gap-3">
      {page > 1 && <Link className={buttonClass("outline", "md")} href={href(page - 1)}>← Previous</Link>}
      <span className="text-sm text-ink-3">Page {page} of {pages}</span>
      {page < pages && <Link className={buttonClass("outline", "md")} href={href(page + 1)}>Next →</Link>}
    </nav>
  );
}
