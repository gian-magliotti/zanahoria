"use client";
import { useEffect } from "react";
import { prefetch } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

/** The pointer has to stay this long: crossing a list doesn't ask for every item. */
const STAY_MS = 60;

/** Asks for a page's data as soon as someone points at its link, focuses it or touches it. */
export function Prefetch() {
  const pkh = useWallet().user?.walletPkh ?? null;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let over: Element | null = null;
    const onPoint = (e: Event) => {
      const link = e.target instanceof Element ? e.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (e.type === "pointerover" && link === over) return; // still on the same link
      over = link;
      clearTimeout(timer);
      if (!link || link.origin !== window.location.origin || link.pathname === window.location.pathname) return;
      if (e.type === "pointerdown") prefetch(link.pathname, pkh);
      else timer = setTimeout(() => prefetch(link.pathname, pkh), STAY_MS);
    };
    const events = ["pointerover", "pointerdown", "focusin"] as const;
    for (const e of events) document.addEventListener(e, onPoint, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) document.removeEventListener(e, onPoint);
    };
  }, [pkh]);
  return null;
}
