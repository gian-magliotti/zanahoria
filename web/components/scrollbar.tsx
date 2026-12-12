"use client";
// Page scrollbar drawn on top of the page. The native one takes width only on
// pages that scroll, which made the header jump sideways between pages.
// Mouse only (see .scrollbar in globals.css): phones keep their native overlay bar,
// and the wheel, keyboard and touch keep scrolling the page natively.
import { type PointerEvent, useEffect, useRef, useState } from "react";

const MIN_THUMB = 44;

export function Scrollbar() {
  const track = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startY: number; startScroll: number } | null>(null);
  const [scrollable, setScrollable] = useState(false);

  useEffect(() => {
    const root = document.documentElement;
    const place = () => {
      const view = window.innerHeight;
      const total = root.scrollHeight;
      setScrollable(total > view + 1);
      if (!thumb.current || !track.current || total <= view) return;
      const room = track.current.clientHeight;
      const size = Math.max(MIN_THUMB, (room * view) / total);
      thumb.current.style.height = `${size}px`;
      thumb.current.style.transform = `translateY(${(window.scrollY / (total - view)) * (room - size)}px)`;
    };
    place();
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    observer?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
      observer?.disconnect();
    };
  }, [scrollable]);

  function grab(e: PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startY: e.clientY, startScroll: window.scrollY };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current || !track.current || !thumb.current) return;
    const room = track.current.clientHeight - thumb.current.offsetHeight;
    const hidden = document.documentElement.scrollHeight - window.innerHeight;
    window.scrollTo({ top: drag.current.startScroll + ((e.clientY - drag.current.startY) / Math.max(room, 1)) * hidden });
  }
  /** A click on the track moves one screen towards it, like the native bar. */
  function page(e: PointerEvent<HTMLDivElement>) {
    if (!thumb.current) return;
    const up = e.clientY < thumb.current.getBoundingClientRect().top;
    window.scrollBy({ top: (up ? -1 : 1) * window.innerHeight * 0.9, behavior: "smooth" });
  }

  return (
    <div ref={track} className="scrollbar" hidden={!scrollable} aria-hidden="true" onPointerDown={page}>
      <div
        ref={thumb}
        className="scrollbar-thumb"
        onPointerDown={grab}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
      />
    </div>
  );
}
