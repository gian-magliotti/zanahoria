"use client";
// Door QR: (ticket, time) signed by the owner's wallet, renewed every N seconds
// so a screenshot is useless shortly after (EC-L4-12).
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { chain } from "@/lib/chain";
import { CHAIN_MODE } from "@/lib/config";
import { errorText } from "@/lib/format";
import { useWallet } from "@/lib/wallet";

export const QR_REFRESH_S = 15;

export function TicketQr({
  policy,
  number,
  wrap = (qr) => qr,
  hint = "Show it at the door.",
}: {
  policy: string;
  number: number;
  /** Turns the signed ticket QR into what is shown (e.g. a voucher redeem code). */
  wrap?: (ticketQr: string) => string;
  hint?: string;
}) {
  const { signer } = useWallet();
  const [img, setImg] = useState<string | null>(null);
  const [payload, setPayload] = useState<string>("");
  const [left, setLeft] = useState(QR_REFRESH_S);
  const [error, setError] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const code = wrap(await chain.createTicketQr(signer, policy, number));
        const url = await QRCode.toDataURL(code, { margin: 1, width: 280, color: { dark: "#1A1A1A", light: "#FFFFFF" } });
        if (!cancelled) {
          setImg(url);
          setPayload(code);
          setLeft(QR_REFRESH_S);
          setError(null);
        }
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [policy, number, signer, round]);

  useEffect(() => {
    const id = setInterval(() => {
      setLeft((l) => {
        if (l <= 1) {
          setRound((r) => r + 1);
          return QR_REFRESH_S;
        }
        return l - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);

  if (error) return <div className="notice error">{error}</div>;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="qr-box">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {img ? <img src={img} alt={`QR for ticket ${number}`} width={280} height={280} /> : <span>Signing…</span>}
      </div>
      <div className="progress" aria-label="QR refresh">
        <div className="countdown" style={{ width: `${(left / QR_REFRESH_S) * 100}%` }} />
      </div>
      <span className="small muted">
        Renews in {left}s. {hint}
      </span>
      {CHAIN_MODE === "mock" && (
        <details className="small manual-entry">
          <summary>Testing without a camera? Copy the code</summary>
          <code className="mono" style={{ display: "block", marginTop: 6, wordBreak: "break-all" }}>
            {payload}
          </code>
        </details>
      )}
    </div>
  );
}
