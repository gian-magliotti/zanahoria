"use client";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { errorText } from "./format";
import { ask, keptData, open, type Source } from "./page-data";
import { colorsOf, type PassColors } from "./palette";

/** Reads the main color of a picture once it loads, as CSS variables for whatever is around it. */
export function usePictureColors() {
  const [colors, setColors] = useState<PassColors | null>(null);
  // The picture may be in the cache and finish before React listens to "load".
  const read = useCallback((img: HTMLImageElement | null) => {
    if (img?.complete && img.naturalWidth > 0) setColors(colorsOf(img));
  }, []);
  return {
    style: colors ? ({ "--pass": colors.background, "--pass-ink": colors.text } as CSSProperties) : undefined,
    img: { ref: read, onLoad: (ev: { currentTarget: HTMLImageElement }) => read(ev.currentTarget) },
  };
}

/**
 * Loads data on mount (and on `reload()`), with an optional polling interval.
 * A `Source` (lib/page-data.ts) is remembered: what it had is shown until the data
 * arrives. Otherwise `first` is.
 */
export function useLoad<T>(load: (() => Promise<T>) | Source<T>, deps: unknown[], opts: { pollMs?: number; first?: () => T | null } = {}) {
  const [data, setData] = useState<T | null>(() => (typeof load === "function" ? null : keptData(load)) ?? opts.first?.() ?? null);
  const [error, setError] = useState<string | null>(null);
  /** HTTP status of the last failed call (403 = not allowed), null otherwise. */
  const [status, setStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const loader = useRef(load);
  loader.current = load;

  const run = useCallback(async (how: typeof ask) => {
    try {
      const l = loader.current;
      setData(await (typeof l === "function" ? l() : how(l)));
      setError(null);
      setStatus(null);
    } catch (e) {
      setError(errorText(e));
      setStatus(e instanceof ApiError ? e.status : null);
    } finally {
      setLoading(false);
    }
  }, []);
  const reload = useCallback(() => run(ask), [run]);

  useEffect(() => {
    setLoading(true);
    void run(open);
    if (!opts.pollMs) return;
    // A tab nobody is looking at doesn't ask; it catches up when they come back.
    let missed = false;
    const id = setInterval(() => {
      if (document.hidden) missed = true;
      else void reload();
    }, opts.pollMs);
    const onShow = () => {
      if (document.hidden || !missed) return;
      missed = false;
      void reload();
    };
    document.addEventListener("visibilitychange", onShow);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onShow);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, opts.pollMs]);

  return { data, error, status, loading, reload };
}

/** Runs an action, exposing busy / error / success message. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const r = await fn();
      if (success) setMessage(success);
      return r;
    } catch (e) {
      console.error(e); // the details, for whoever looks into it
      setError(errorText(e));
      // The button may be far below the message.
      setTimeout(() => document.querySelector(".notice.error")?.scrollIntoView?.({ block: "nearest", behavior: "smooth" }));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, message, run, setError, setMessage };
}
