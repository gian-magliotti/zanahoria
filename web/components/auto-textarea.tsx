"use client";
// Text area that grows with its text up to a cap, then scrolls. No manual resize.
import { type ComponentProps, useEffect, useRef } from "react";

function fit(el: HTMLTextAreaElement, maxHeight: number) {
  el.style.height = "auto";
  // scrollHeight leaves the border out, and the box is border-box.
  const wanted = el.scrollHeight + (el.offsetHeight - el.clientHeight);
  el.style.height = `${Math.min(wanted, maxHeight)}px`;
  el.style.overflowY = wanted > maxHeight ? "auto" : "hidden";
}

export function AutoTextarea({ maxHeight = 320, onInput, ...props }: ComponentProps<"textarea"> & { maxHeight?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Also when the value is set from outside (a restored draft) or the width changes.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit(el, maxHeight);
    const onResize = () => fit(el, maxHeight);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [props.value, maxHeight]);
  return (
    <textarea
      rows={3}
      {...props}
      ref={ref}
      className="auto-textarea"
      onInput={(e) => {
        fit(e.currentTarget, maxHeight);
        onInput?.(e);
      }}
    />
  );
}
