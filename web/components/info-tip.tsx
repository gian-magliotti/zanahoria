"use client";
// Help icon (ⓘ) next to a section title: explains each field in plain words.
// Click (or tap) to open; Escape, a click outside or a second click closes it.
import { type ReactNode, useEffect, useId, useRef, useState } from "react";

export interface InfoItem {
  term: string;
  text: ReactNode;
}

export function InfoTip({ label, items }: { label: string; items: InfoItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    document.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDown);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open]);

  return (
    <span className="info-tip" ref={ref}>
      <button
        type="button"
        className="info-tip-btn"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
      >
        i
      </button>
      {open && (
        <div id={id} role="dialog" aria-label={label} className="info-tip-panel">
          <dl>
            {items.map((it) => (
              <div key={it.term}>
                <dt>{it.term}</dt>
                <dd>{it.text}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </span>
  );
}

/** A section title with its help icon. */
export function TitleWithInfo({ as: Tag = "h3", title, items }: { as?: "h2" | "h3"; title: string; items: InfoItem[] }) {
  return (
    <div className="row" style={{ gap: 8, alignItems: "center" }}>
      <Tag style={{ margin: 0 }}>{title}</Tag>
      <InfoTip label={title} items={items} />
    </div>
  );
}
