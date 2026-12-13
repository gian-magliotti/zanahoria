"use client";
// Camera QR scanner (html5-qrcode, loaded only in the browser). Cameras need
// HTTPS or localhost; without one, the manual code input is the fallback (EC-L4-13).
import { useEffect, useRef, useState } from "react";

export function Scanner({ id, onScan, paused }: { id: string; onScan: (text: string) => void; paused: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [on, setOn] = useState(false);
  const last = useRef<{ text: string; at: number } | null>(null);
  const cb = useRef(onScan);
  cb.current = onScan;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    if (!on) return;
    let stop: (() => Promise<void>) | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const scanner = new Html5Qrcode(id);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 8, qrbox: 240 },
          (text) => {
            const now = Date.now();
            // Same code within 3s = the same physical scan.
            if (pausedRef.current || (last.current && last.current.text === text && now - last.current.at < 3_000)) return;
            last.current = { text, at: now };
            cb.current(text);
          },
          () => {},
        );
        stop = async () => {
          await scanner.stop();
          scanner.clear();
        };
      } catch (e) {
        setError(
          /permission|notallowed/i.test(String(e))
            ? "Carrot can't use your camera. Allow it in your browser's settings for this site and try again."
            : "Couldn't start the camera. Close other apps that use it and try again.",
        );
        setOn(false);
      }
    })();
    return () => {
      cancelled = true;
      void stop?.();
    };
  }, [on, id]);

  return (
    <div className="stack">
      <div id={id} style={{ width: "100%", maxWidth: 420, minHeight: on ? 260 : 0, border: on ? "var(--border)" : undefined }} />
      <button className={`btn ${on ? "" : "blue"}`} onClick={() => setOn((v) => !v)}>
        {on ? "Stop camera" : "Start camera"}
      </button>
      {error && <div className="notice warn">{error}</div>}
    </div>
  );
}
