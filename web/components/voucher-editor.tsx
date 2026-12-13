"use client";
// What each ticket includes: one row per voucher, with its name and how many.
import { MAX_VOUCHER_CODE_BYTES } from "zanahoria-shared";
import type { VoucherRow } from "@/lib/event-form";

const IDEAS = ["DRINK", "FOOD", "MERCH"];

export function VoucherEditor({ rows, error, onChange }: { rows: VoucherRow[]; error?: string; onChange: (rows: VoucherRow[]) => void }) {
  const patch = (i: number, p: Partial<VoucherRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const used = new Set(rows.map((r) => r.name.trim().toUpperCase()));
  const summary = rows.filter((r) => r.name.trim() && r.amount.trim()).map((r) => `${r.amount.trim()} × ${r.name.trim()}`);

  return (
    <div className="stack" style={{ gap: 10 }}>
      {rows.map((r, i) => (
        <div key={i} className="row voucher-row">
          <input
            aria-label={`Voucher ${i + 1}`}
            placeholder="What it's for, e.g. DRINK"
            maxLength={MAX_VOUCHER_CODE_BYTES}
            value={r.name}
            onChange={(e) => patch(i, { name: e.target.value })}
          />
          <input
            aria-label={`Amount of voucher ${i + 1}`}
            type="number"
            min={1}
            value={r.amount}
            onChange={(e) => patch(i, { amount: e.target.value })}
          />
          <button className="btn small" type="button" aria-label={`Remove voucher ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
            ✕
          </button>
        </div>
      ))}
      <div className="row" style={{ gap: 8 }}>
        {IDEAS.filter((name) => !used.has(name)).map((name) => (
          <button key={name} className="btn small" type="button" onClick={() => onChange([...rows, { name, amount: "1" }])}>
            + {name}
          </button>
        ))}
        <button className="btn small" type="button" onClick={() => onChange([...rows, { name: "", amount: "1" }])}>
          + Other
        </button>
      </div>
      {error ? (
        <span className="field-error">{error}</span>
      ) : (
        <span className="small muted">{summary.length ? `Every ticket includes ${summary.join(", ")}.` : "Tickets include no vouchers."}</span>
      )}
    </div>
  );
}
