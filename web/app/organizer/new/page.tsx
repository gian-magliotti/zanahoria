"use client";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FlowIcon } from "@/components/art";
import { RequireLogin } from "@/components/require-login";
import { Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada } from "@/lib/format";
import { emptyForm, type EventForm, toInput } from "@/lib/event-form";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

function NewEvent() {
  const router = useRouter();
  const wallet = useWallet();
  const me = wallet.user!;
  const [f, setF] = useState<EventForm>(emptyForm);
  const [touched, setTouched] = useState(false);
  const act = useAction();
  const { input, errors } = useMemo(() => toInput(f, me.walletPkh), [f, me]);
  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: keyof typeof errors) => (touched || f[k as keyof EventForm] !== emptyForm()[k as keyof EventForm] ? errors[k] : undefined);
  const staffTotal = f.staff.reduce((a, s) => a + (Number(s.percent) || 0), 0);

  async function submit() {
    setTouched(true);
    if (!input) return;
    const policy = await act.run(async () => {
      const plan = await chain.createEvent(input);
      const txHash = await wallet.submit(plan.unsignedTxHex);
      await http.registerEvent({
        eventPolicy: plan.eventPolicy,
        name: f.name.trim(),
        description: f.description.trim() || undefined,
        location: f.location.trim() || undefined,
        imageUrl: f.imageUrl.trim() || undefined,
        createdTxHash: /^[0-9a-f]{64}$/.test(txHash) ? txHash : undefined,
      });
      for (const s of f.staff) {
        if (s.name.trim()) {
          await http.putStaff(plan.eventPolicy, s.pkh.trim().toLowerCase(), { displayName: s.name.trim(), role: s.role.trim() || "staff" });
        }
      }
      return plan.eventPolicy;
    });
    if (policy) router.push(`/organizer/${policy}`);
  }

  const field = (k: keyof EventForm, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label>
      {label}
      <input value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} {...props} />
      {err(k) && <span className="field-error">{err(k)}</span>}
    </label>
  );

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 900 }}>
      <div className="row">
        <FlowIcon kind="mint" />
        <h1 style={{ margin: 0 }}>New event</h1>
      </div>

      <section className="card stack">
        <h3 style={{ margin: 0 }}>Display</h3>
        <div className="form-grid">
          {field("name", "Name", { placeholder: "Carrot Night" })}
          {field("location", "Location")}
          {field("imageUrl", "Image URL (optional)")}
        </div>
        <label>
          Description
          <textarea rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} />
        </label>
      </section>

      <section className="card stack">
        <h3 style={{ margin: 0 }}>On-chain rules</h3>
        <p className="small muted">These go in the event datum and the validators enforce them.</p>
        <div className="form-grid">
          {field("price", "Ticket price (ADA, min 2)", { inputMode: "decimal" })}
          {field("maxTickets", "Max tickets", { inputMode: "numeric" })}
          {field("vouchersPerTicket", "Vouchers per ticket", { inputMode: "numeric" })}
          {field("lotCount", "Lots (concurrent sales, optional)", { inputMode: "numeric", placeholder: "default: min(10, max)" })}
          {field("resaleFeePercent", "Resale royalty to you (%)", { inputMode: "decimal" })}
          {field("resaleCapPercent", "Max resale surcharge (%)", { inputMode: "decimal" })}
          {field("eventDate", "Event date", { type: "date" })}
          {field("distributionDate", "Payout date", { type: "date" })}
        </div>
        <span className="small muted">Resale closes at 00:00 on the event date. The money can be split from 00:00 on the payout date.</span>
      </section>

      <section className="card stack">
        <div className="row between">
          <div className="row">
            <FlowIcon kind="split" />
            <h3 style={{ margin: 0 }}>Staff split</h3>
          </div>
          <button
            className="btn small"
            disabled={f.staff.length >= 10}
            onClick={() => set("staff", [...f.staff, { pkh: "", percent: "10", name: "", role: "" }])}
          >
            + Add staff
          </button>
        </div>
        <p className="small muted">
          Each member&apos;s wallet key hash (28 bytes hex) is their credential. The organizer keeps whatever is not assigned: {Math.max(0, 100 - staffTotal)}%.
        </p>
        {f.staff.map((s, i) => (
          <div key={i} className="form-grid" style={{ alignItems: "end" }}>
            <label>
              Key hash
              <input className="mono" value={s.pkh} onChange={(e) => set("staff", f.staff.map((x, j) => (j === i ? { ...x, pkh: e.target.value } : x)))} />
            </label>
            <label>
              Share (%)
              <input value={s.percent} onChange={(e) => set("staff", f.staff.map((x, j) => (j === i ? { ...x, percent: e.target.value } : x)))} />
            </label>
            <label>
              Name
              <input value={s.name} onChange={(e) => set("staff", f.staff.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            </label>
            <div className="row">
              <label style={{ flex: 1 }}>
                Role
                <input value={s.role} placeholder="door, bar, DJ" onChange={(e) => set("staff", f.staff.map((x, j) => (j === i ? { ...x, role: e.target.value } : x)))} />
              </label>
              <button className="btn small" aria-label="Remove" onClick={() => set("staff", f.staff.filter((_, j) => j !== i))}>
                ✕
              </button>
            </div>
          </div>
        ))}
        {err("staff") && <span className="field-error">{errors.staff}</span>}
      </section>

      <Notice kind="error">{act.error}</Notice>
      <div className="row between">
        <span>{input ? <>Buyers pay {ada(input.ticketPrice)} + management cost per ticket.</> : <span className="muted">Fill the form to continue.</span>}</span>
        <button className="btn primary" disabled={act.busy || (touched && !input)} onClick={() => void submit()}>
          {act.busy ? "Creating…" : "Create event"}
        </button>
      </div>
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin why="The event is created and owned by your wallet.">
      <NewEvent />
    </RequireLogin>
  );
}
