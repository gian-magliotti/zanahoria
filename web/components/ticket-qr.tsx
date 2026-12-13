"use client";
// Entry QR that renews itself: the API gives the signed-in guest a new code every
// few seconds, so a screenshot is useless shortly after (EC-L4-12) and no wallet
// has to approve anything at the door. The scan checks on chain who owns the ticket.
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";
import { http } from "@/lib/api";
import { CHAIN_MODE } from "@/lib/config";
import { errorText } from "@/lib/format";

export const QR_REFRESH_S = 15;
/** The API takes a code for 30 s (`qrMaxAgeMs`): hide it a little before that. */
const QR_GOOD_S = 27;
const RETRY_S = 3;

type Code = { img: string; payload: string; at: number };

export function TicketQr({
  policy,
  number,
  wrap = (qr) => qr,
  hint = "Show it at the door.",
}: {
  policy: string;
  number: number;
  /** Turns the ticket code into what is shown (e.g. a voucher redeem code). */
  wrap?: (ticketQr: string) => string;
  hint?: string;
}) {
  const [code, setCode] = useState<Code | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [error, setError] = useState<string | null>(null);
  const toShown = useRef(wrap);
  toShown.current = wrap;

  useEffect(() => {
    let gone = false;
    let busy = false;
    let next = 0;
    const tick = async () => {
      const at = Date.now();
      setNow(at);
      if (busy || at < next || document.hidden) return;
      busy = true;
      try {
        const payload = toShown.current((await http.ticketCode(policy, number)).qr);
        const img = await QRCode.toDataURL(payload, { margin: 1, width: 280, color: { dark: "#1A1A1A", light: "#FFFFFF" } });
        next = at + QR_REFRESH_S * 1000;
        if (gone) return;
        setCode({ img, payload, at });
        setError(null);
      } catch (e) {
        next = Date.now() + RETRY_S * 1000;
        if (!gone) setError(errorText(e));
      } finally {
        busy = false;
      }
    };
    const run = () => void tick();
    run();
    const id = setInterval(run, 1000);
    // Timers sleep with the phone: renew as soon as the guest looks at it again.
    document.addEventListener("visibilitychange", run);
    return () => {
      gone = true;
      clearInterval(id);
      document.removeEventListener("visibilitychange", run);
    };
  }, [policy, number]);

  const age = code ? (now - code.at) / 1000 : Infinity;
  const good = code && age < QR_GOOD_S ? code : null;
  const left = Math.min(QR_REFRESH_S, Math.max(0, Math.ceil(QR_REFRESH_S - age)));
  return (
    <div className="stack" style={{ gap: 8 }}>
      {error && !good && <div className="notice error">{error} Trying again…</div>}
      <div className="qr-box">
        {good ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={good.img} alt={`QR for ticket ${number}`} width={280} height={280} />
        ) : (
          <div className="bone qr-bone" role="status">
            <span className="sr-only">Getting your code…</span>
          </div>
        )}
      </div>
      <div className="progress" aria-hidden="true">
        <div className="countdown" style={{ width: `${(left / QR_REFRESH_S) * 100}%` }} />
      </div>
      <span className="small muted">
        {hint} It renews by itself, so a screenshot won&apos;t work.
      </span>
      {CHAIN_MODE === "mock" && (
        <details className="small manual-entry">
          <summary>Testing without a camera? Copy the code</summary>
          <code className="mono" style={{ display: "block", marginTop: 6, wordBreak: "break-all" }}>
            {code?.payload}
          </code>
        </details>
      )}
    </div>
  );
}
