import type { ReactNode } from "react";
import Link from "@/components/ui/link";

const SITE = "https://vintology.shop";
// A path must start a word: "and/or" and "24/7" are not links.
const LINKS = /(^|[\s("'])((?:https:\/\/vintology\.shop)?\/[a-z0-9][\w\-/?=&%]*|https:\/\/vintology\.shop\b)/gi;

/** Our own pages become links; everything else stays plain text (React escapes it). */
export function Linked({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of text.matchAll(LINKS)) {
    const start = m.index + m[1]!.length;
    const shown = m[2]!.replace(/[?&=]+$/, "");
    if (start > at) out.push(text.slice(at, start));
    out.push(
      <Link key={start} href={shown.replace(SITE, "") || "/"} className="font-medium text-gold-ink underline underline-offset-2 [overflow-wrap:anywhere]">
        {shown}
      </Link>,
    );
    at = start + shown.length;
  }
  out.push(text.slice(at));
  return <>{out}</>;
}

/** Minimal, safe Markdown: **bold** and "* " / "- " bullets. No HTML is ever interpreted. */
export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, li, lines) => {
        const bullet = /^\s*[*-]\s+/.test(line);
        const body = bullet ? line.replace(/^\s*[*-]\s+/, "") : line;
        const segs = body.split(/\*\*(.+?)\*\*/g);
        const content = segs.map((s, i) => (i % 2 === 1 ? <strong key={i} className="font-semibold text-ink"><Linked text={s} /></strong> : <Linked key={i} text={s} />));
        return (
          <span key={li}>
            {bullet ? <span className="flex gap-1.5"><span aria-hidden className="text-gold">•</span><span>{content}</span></span> : content}
            {!bullet && li < lines.length - 1 && "\n"}
          </span>
        );
      })}
    </>
  );
}
