import type { ReactNode } from "react";

export function LegalPage({ title, sections }: { title: string; sections: { title: string; body: ReactNode }[] }) {
  return (
    <article className="stack prose-page legal-page">
      <header className="stack" style={{ gap: 8 }}>
        <h1>{title}</h1>
        <p className="muted">Last updated: December 12, 2026</p>
      </header>
      {sections.map((s) => (
        <section key={s.title} className="stack" style={{ gap: 10 }}>
          <h2>{s.title}</h2>
          {s.body}
        </section>
      ))}
    </article>
  );
}
