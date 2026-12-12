"use client";
// Help icon (ⓘ) next to a section title: explains each field in plain words.
// Opens a pop-up over the page; Escape, the ✕ or a click outside closes it.
import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./icons";

export interface InfoItem {
  term: string;
  text: ReactNode;
}

export function InfoTip({ label, items }: { label: string; items: InfoItem[] }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const id = useId();

  useEffect(() => {
    if (!open) return;
    const opener = button.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      // The close button is the only control inside: keep the focus on it.
      if (e.key === "Tab") {
        e.preventDefault();
        close.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    document.documentElement.classList.add("modal-open");
    close.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("modal-open");
      opener?.focus({ preventScroll: true });
    };
  }, [open]);

  return (
    <span className="info-tip">
      <button
        ref={button}
        type="button"
        className="info-tip-btn"
        aria-label={`About ${label}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        i
      </button>
      {open &&
        // In <body>, so no card can clip it or push the page around on phones.
        createPortal(
          <div className="info-tip-layer">
            <div className="info-tip-backdrop" onClick={() => setOpen(false)} />
            <div role="dialog" aria-modal="true" aria-labelledby={id} className="info-tip-panel">
              <div className="info-tip-head">
                <span id={id}>{label}</span>
                <button ref={close} type="button" className="info-tip-close" aria-label="Close help" onClick={() => setOpen(false)}>
                  <Icon name="close" size={16} />
                </button>
              </div>
              <dl>
                {items.map((it, i) => (
                  <div key={it.term} className={`info-tip-item c${i % 4}`}>
                    <dt>{it.term}</dt>
                    <dd>{it.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}

/** A section title with its help icon. */
export function TitleWithInfo({ big = false, title, items }: { big?: boolean; title: string; items: InfoItem[] }) {
  return (
    <div className="row" style={{ gap: 8, alignItems: "center" }}>
      <h2 className={big ? undefined : "h3"} style={{ margin: 0 }}>
        {title}
      </h2>
      <InfoTip label={title} items={items} />
    </div>
  );
}
