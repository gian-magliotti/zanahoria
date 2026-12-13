"use client";
// Someone bought a ticket this person had for resale: it left their list, so say why.
import { useState } from "react";
import type { api } from "zanahoria-shared";
import { explorerUrl } from "@/lib/explorer";
import { short } from "@/lib/format";
import { Notice } from "./ui";

const SEEN = "carrot.sales-seen";

function seenSales(): string[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(SEEN) ?? "[]");
    return Array.isArray(list) ? (list as string[]) : [];
  } catch {
    return [];
  }
}

export function SoldNotice({ history }: { history: api.HistoryEntryDto[] }) {
  const [seen, setSeen] = useState(seenSales);
  const sales = history.filter((h) => h.action === "resold" && !seen.includes(h.txHash));
  if (sales.length === 0) return null;

  const close = () => {
    const all = [...seen, ...sales.map((s) => s.txHash)];
    setSeen(all);
    try {
      localStorage.setItem(SEEN, JSON.stringify(all));
    } catch {
      // Private window: it shows again next time.
    }
  };
  return (
    <Notice kind="ok">
      <div className="row between">
        <div className="stack" style={{ gap: 4 }}>
          {sales.map((s) => {
            const link = explorerUrl("transaction", s.txHash);
            return (
              <span key={s.txHash}>
                <strong>
                  You resold {s.eventName ?? `Event ${short(s.eventPolicy)}`} #{s.number}.
                </strong>{" "}
                The payment is in your wallet.{" "}
                {link && (
                  <a href={link} target="_blank" rel="noreferrer">
                    View on Cardanoscan
                  </a>
                )}
              </span>
            );
          })}
        </div>
        <button className="btn small" type="button" onClick={close}>
          Got it
        </button>
      </div>
    </Notice>
  );
}
