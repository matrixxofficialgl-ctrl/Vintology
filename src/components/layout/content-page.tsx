import type { Metadata } from "next";
import { PAGES } from "@/content/pages";

export function contentMetadata(slug: string): Metadata {
  const p = PAGES[slug];
  return { title: p.title, description: p.description, alternates: { canonical: `/${slug}` } };
}

export function ContentPageView({ slug }: { slug: string }) {
  const p = PAGES[slug];
  return (
    <article className="container-vt max-w-3xl py-12">
      <p className="text-xs font-semibold uppercase tracking-[0.25em] text-gold-ink">{p.eyebrow}</p>
      <h1 className="mt-2 text-5xl font-semibold">{p.title}</h1>
      <p className="mt-3 text-lg text-ink-3">{p.description}</p>
      <div className="gold-rule my-8" />
      {p.legal && <p className="mb-8 rounded-2xl bg-warning-wash p-4 text-sm text-warning">Template text for this demo build — to be reviewed by legal counsel before launch.</p>}
      <div className="space-y-8">
        {p.sections.map((s) => (
          <section key={s.h}>
            <h2 className="mb-2 text-2xl font-semibold">{s.h}</h2>
            {s.p.map((t, i) => <p key={i} className="mb-3 leading-7 text-ink-2">{t}</p>)}
          </section>
        ))}
      </div>
    </article>
  );
}
