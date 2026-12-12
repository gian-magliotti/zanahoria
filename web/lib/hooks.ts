"use client";
import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";
import { errorText } from "./format";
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

/** Loads data on mount (and on `reload()`), with an optional polling interval. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[], opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** HTTP status of the last failed call (403 = not allowed), null otherwise. */
  const [status, setStatus] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const loader = useRef(load);
  loader.current = load;

  const reload = useCallback(async () => {
    try {
      setData(await loader.current());
      setError(null);
      setStatus(null);
    } catch (e) {
      setError(errorText(e));
      setStatus(e instanceof ApiError ? e.status : null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void reload();
    if (!opts.pollMs) return;
    const id = setInterval(() => void reload(), opts.pollMs);
    return () => clearInterval(id);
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
      setError(errorText(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, message, run, setError, setMessage };
}
