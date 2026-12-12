"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FlowIcon } from "@/components/art";
import { RequireLogin } from "@/components/require-login";
import { Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada } from "@/lib/format";
import { photoProblem, shrinkPhoto } from "@/lib/image";
import { clearDraft, emptyForm, type EventForm, loadDraft, saveDraft, toInput } from "@/lib/event-form";
import { StaffEditor } from "@/components/staff-editor";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

function NewEvent() {
  const router = useRouter();
  const wallet = useWallet();
  const me = wallet.user!;
  const [f, setF] = useState<EventForm>(emptyForm);
  // The form is kept in this browser while you wait for invites to be accepted.
  const [restored, setRestored] = useState(false);
  const [fromDraft, setFromDraft] = useState(false);
  useEffect(() => {
    const saved = loadDraft(me.walletPkh);
    if (saved) {
      setF(saved);
      setFromDraft(true);
    }
    setRestored(true);
  }, [me.walletPkh]);
  useEffect(() => {
    if (restored) saveDraft(me.walletPkh, f);
  }, [restored, me.walletPkh, f]);
  const [touched, setTouched] = useState(false);
  const act = useAction();
  const { input, errors, staffErrors } = useMemo(() => toInput(f, me.walletPkh), [f, me]);
  const set = <K extends keyof EventForm>(k: K, v: EventForm[K]) => setF((x) => ({ ...x, [k]: v }));
  const err = (k: keyof typeof errors) => (touched || f[k as keyof EventForm] !== emptyForm()[k as keyof EventForm] ? errors[k] : undefined);
  const staffTotal = f.staff.reduce((a, s) => a + (Number(s.percent.replace(",", ".")) || 0), 0);

  const [photo, setPhoto] = useState<{ contentType: "image/jpeg"; data: string; preview: string } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);

  async function pickPhoto(file: File | undefined) {
    if (!file) return;
    const problem = photoProblem(file);
    setPhotoError(problem);
    if (problem) return;
    try {
      setPhoto(await shrinkPhoto(file));
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : "Couldn't read that photo.");
    }
  }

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
        createdTxHash: /^[0-9a-f]{64}$/.test(txHash) ? txHash : undefined,
      });
      if (photo) await http.uploadEventImage(plan.eventPolicy, { contentType: photo.contentType, data: photo.data });
      for (const s of f.staff) {
        if (s.name.trim()) {
          await http.putStaff(plan.eventPolicy, s.pkh.trim().toLowerCase(), { displayName: s.name.trim(), role: s.role.trim() || "staff" });
        }
      }
      return plan.eventPolicy;
    });
    if (policy) {
      clearDraft(me.walletPkh);
      router.push(`/organizer/${policy}`);
    }
  }

  const field = (
    k: keyof EventForm,
    label: string,
    hint?: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className="field">
      {label}
      <input value={f[k] as string} onChange={(e) => set(k, e.target.value as never)} {...props} />
      {err(k) ? <span className="field-error">{err(k)}</span> : hint && <span className="field-hint">{hint}</span>}
    </label>
  );

  return (
    <div className="stack" style={{ gap: 24, maxWidth: 900 }}>
      <div className="row">
        <FlowIcon kind="mint" />
        <h1 style={{ margin: 0 }}>New event</h1>
      </div>
      {fromDraft && (
        <div className="notice info row between" role="status">
          <span>We kept your unfinished event, including the invites you sent.</span>
          <button
            className="btn small"
            type="button"
            onClick={() => {
              clearDraft(me.walletPkh);
              setF(emptyForm());
              setFromDraft(false);
            }}
          >
            Start over
          </button>
        </div>
      )}

      <section className="card stack">
        <div>
          <h3 style={{ margin: 0 }}>About the event</h3>
          <p className="small muted" style={{ margin: "4px 0 0" }}>What buyers see on the event page. You can edit it later.</p>
        </div>
        <div className="form-grid">
          {field("name", "Name", undefined, { placeholder: "Carrot Night" })}
          {field("location", "Location", undefined, { placeholder: "Club, city" })}
        </div>
        <div className="stack" style={{ gap: 8 }}>
          <span className="label">Photo (optional)</span>
          {photo && <img src={photo.preview} alt="Event photo preview" className="photo-preview" />}
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <label className="btn small" style={{ cursor: "pointer" }}>
              {photo ? "Change photo" : "Upload photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                hidden
                onChange={(e) => void pickPhoto(e.target.files?.[0])}
              />
            </label>
            {photo && (
              <button type="button" className="btn small" onClick={() => setPhoto(null)}>
                Remove
              </button>
            )}
          </div>
          {photoError && <span className="field-error">{photoError}</span>}
        </div>
        <label>
          Description
          <textarea rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} />
          {err("description") && <span className="field-error">{err("description")}</span>}
        </label>
      </section>

      <section className="card stack">
        <div className="row between" style={{ alignItems: "flex-start", gap: 12 }}>
          <div>
            <h3 style={{ margin: 0 }}>Event rules</h3>
            <p className="small muted" style={{ margin: "4px 0 0" }}>
              Saved on the blockchain and enforced for everyone, you included.
            </p>
          </div>
          <span className="lock-badge">🔒 Can&apos;t change later</span>
        </div>

        <div className="rule-group">
          <h4>Tickets</h4>
          <div className="form-grid">
            {field("price", "Ticket price (ADA)", "What each buyer pays, at least 2 ADA. The platform fee is added on top.", { inputMode: "decimal", placeholder: "10" })}
            {field("maxTickets", "Tickets for sale", "The total. Nobody can sell more.", { inputMode: "numeric", placeholder: "120" })}
            {field("vouchersPerTicket", "Vouchers per ticket", "Extras included: a drink, food, merch… 0 for none.", { inputMode: "numeric", placeholder: "0" })}
          </div>
        </div>

        <div className="rule-group">
          <h4>Resale</h4>
          <div className="form-grid">
            {field("resaleFeePercent", "Your cut of resales (%)", "Each time a ticket is resold, you get this share of the price.", { inputMode: "decimal", placeholder: "5" })}
            {field("resaleCapPercent", "Max resale markup (%)", "How much above the original price it can be resold. 20% on 10 ADA = 12 ADA max.", { inputMode: "decimal", placeholder: "20" })}
          </div>
        </div>

        <div className="rule-group">
          <h4>Dates</h4>
          <div className="form-grid">
            {field("eventDate", "Event date", "Resale closes at 00:00 that day.", { type: "date" })}
            {field("distributionDate", "Payout date", "From this day anyone can trigger the payout, so the money can't be held back.", { type: "date" })}
          </div>
        </div>

        <details className="rule-group">
          <summary>Advanced</summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            {field("lotCount", "Simultaneous purchases", "How many buyers can pay at the exact same moment. Leave it blank (up to 10).", { inputMode: "numeric", placeholder: "auto" })}
          </div>
        </details>
      </section>

      <section className="card stack">
        <div className="row between">
          <div className="row">
            <FlowIcon kind="split" />
            <TitleWithInfo
              title="Staff split"
              items={[
                { term: "Email or wallet address", text: "Who the person is. With an email, Carrot finds the wallet they signed in with. With an invite link, their wallet is filled in when they accept it. That wallet is their credential to scan tickets at the entry and confirm vouchers." },
                { term: "Share", text: "The percentage of ticket sales that person earns. Shares can add up to 100% at most; you keep the rest." },
                { term: "Name and role", text: "Only for display (for example \"Juana, door\"). They are not stored on-chain." },
              ]}
            />
          </div>
          <button
            className="btn small"
            disabled={f.staff.length >= 10}
            onClick={() => set("staff", [...f.staff, { pkh: "", percent: "10", name: "", role: "", who: "" }])}
          >
            + Add staff
          </button>
        </div>
        <p className="small muted">
          Add each person with their email (if they already use Carrot) or their wallet address, or send them an invite link. You keep
          whatever is not assigned: {Number(Math.max(0, 100 - staffTotal).toFixed(2))}%.
        </p>
        <StaffEditor rows={f.staff} onChange={(u) => setF((x) => ({ ...x, staff: u(x.staff) }))} errors={staffErrors} touched={touched} />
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
