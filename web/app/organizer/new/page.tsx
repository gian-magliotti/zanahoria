"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { FlowIcon } from "@/components/art";
import { AutoTextarea } from "@/components/auto-textarea";
import { RequireLogin } from "@/components/require-login";
import { Notice } from "@/components/ui";
import { http, registerNewEvent } from "@/lib/api";
import { chain } from "@/lib/chain";
import { CHAIN_MODE } from "@/lib/config";
import { ada } from "@/lib/format";
import type { Photo } from "@/lib/image";
import { PhotoPicker } from "@/components/photo-picker";
import { clearDraft, emptyForm, type EventForm, loadDraft, saveDraft, toInput } from "@/lib/event-form";
import { StaffEditor } from "@/components/staff-editor";
import { useAction } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";
import { VoucherEditor } from "@/components/voucher-editor";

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

  const [cover, setCover] = useState<Photo | null>(null);
  const [ticketImage, setTicketImage] = useState<Photo | null>(null);

  /** Already on chain: if saving its name or pictures fails, trying again must not create another event. */
  const created = useRef<{ eventPolicy: string; txHash: string } | null>(null);

  async function submit() {
    setTouched(true);
    if (!input) return;
    const policy = await act.run(async () => {
      if (!created.current) {
        const plan = await chain.createEvent(input);
        created.current = { eventPolicy: plan.eventPolicy, txHash: await wallet.submit(plan.unsignedTxHex) };
      }
      const { eventPolicy, txHash } = created.current;
      await registerNewEvent({
        eventPolicy,
        name: f.name.trim(),
        description: f.description.trim() || undefined,
        location: f.location.trim() || undefined,
        createdTxHash: /^[0-9a-f]{64}$/.test(txHash) ? txHash : undefined,
      });
      for (const [kind, p] of [["cover", cover], ["ticket", ticketImage]] as const) {
        if (p) await http.uploadEventImage(eventPolicy, { kind, contentType: p.contentType, data: p.data });
      }
      for (const s of f.staff) {
        if (s.name.trim()) {
          await http.putStaff(eventPolicy, s.pkh.trim().toLowerCase(), { displayName: s.name.trim(), role: s.role.trim() || "staff" });
        }
      }
      return eventPolicy;
    });
    if (policy) {
      clearDraft(me.walletPkh);
      router.push(`/organizer/${policy}`);
    }
  }

  const field = (
    k: keyof EventForm,
    label: string,
    props: React.InputHTMLAttributes<HTMLInputElement> = {},
  ) => (
    <label className="field">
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
          <TitleWithInfo
            title="About the event"
            items={[
              { term: "Name", text: "How the event is called on Carrot." },
              { term: "Location", text: "Where it happens, e.g. the club and the city." },
              { term: "Event cover", text: "Optional. The wide picture of the event page and the event list. Without one, the event gets a generated cover." },
              { term: "Ticket image", text: "Optional. The square picture printed on each ticket. Without one, tickets use Carrot's design." },
              { term: "Description", text: "What buyers should know: line-up, dress code, what the vouchers are for." },
            ]}
          />
          <p className="small muted" style={{ margin: "6px 0 0" }}>What buyers see on the event page and on their tickets.</p>
        </div>
        <div className="form-grid">
          {field("name", "Name", { placeholder: "Carrot Night" })}
          {field("location", "Location", { placeholder: "Club, city" })}
        </div>
        <div className="photo-pair">
          <PhotoPicker label="Event cover" hint="Wide, 16:9" shape="wide" photo={cover} onChange={setCover} />
          <PhotoPicker label="Ticket image" hint="Square, 1:1" shape="square" photo={ticketImage} onChange={setTicketImage} />
        </div>
        <label>
          Description
          <AutoTextarea value={f.description} onChange={(e) => set("description", e.target.value)} />
          {err("description") && <span className="field-error">{err("description")}</span>}
        </label>
      </section>

      <section className="card stack">
        <div className="row between" style={{ alignItems: "flex-start", gap: 12 }}>
          <div>
            <TitleWithInfo
              title="Event rules"
              items={[
                { term: "Ticket price", text: "What each buyer pays, in ADA (at least 2). The platform fee is added on top of it." },
                { term: "Tickets for sale", text: "The total number of tickets. Nobody can ever sell more, not even you." },
                { term: "Included vouchers", text: "Extras every ticket comes with: a drink, food, merch… The guest shows them to the staff to use them." },
                { term: "Your cut of resales", text: "Each time a ticket is resold, you get this share of the price." },
                { term: "Max resale markup", text: "How much above the original price a ticket can be resold. 20% on a 10 ADA ticket means 12 ADA at most." },
                { term: "Event date", text: "When the event starts. Resale closes then." },
                { term: "Payout date", text: "From then on anyone can start the payout, so the money can't be held back. Vouchers work until then. It can't be before the event starts." },
                { term: "Simultaneous purchases", text: "How many buyers can pay at the exact same moment. Leave it blank and Carrot picks (up to 10)." },
              ]}
            />
            <p className="small muted" style={{ margin: "4px 0 0" }}>
              Saved on the blockchain and enforced for everyone, you included.
            </p>
          </div>
          <span className="lock-badge">🔒 Can&apos;t change later</span>
        </div>

        <div className="rule-group">
          <h3>Tickets</h3>
          <div className="form-grid">
            {field("price", "Ticket price (ADA)", { inputMode: "decimal", placeholder: "10" })}
            {field("maxTickets", "Tickets for sale", { inputMode: "numeric", placeholder: "120" })}
          </div>
        </div>

        <div className="rule-group">
          <h3>Included vouchers</h3>
          <VoucherEditor rows={f.vouchers} error={err("vouchers")} onChange={(v) => set("vouchers", v)} />
        </div>

        <div className="rule-group">
          <h3>Resale</h3>
          <div className="form-grid">
            {field("resaleFeePercent", "Your cut of resales (%)", { inputMode: "decimal", placeholder: "5" })}
            {field("resaleCapPercent", "Max resale markup (%)", { inputMode: "decimal", placeholder: "20" })}
          </div>
        </div>

        <div className="rule-group">
          <h3>Dates</h3>
          <div className="form-grid">
            {field("eventDate", "Event date and time", { type: "datetime-local" })}
            {field("distributionDate", "Payout date and time", { type: "datetime-local" })}
          </div>
        </div>

        <details className="rule-group">
          <summary>Advanced</summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            {field("lotCount", "Simultaneous purchases", { inputMode: "numeric", placeholder: "auto" })}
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
      {act.error && created.current && (
        <Notice kind="info">Your event is on Cardano, but its name or pictures weren&apos;t saved. Press the button again to finish: it won&apos;t create another one.</Notice>
      )}
      {act.busy && CHAIN_MODE === "real" && (
        <Notice kind="info">Cardano takes about a minute to confirm your event. Keep this page open until it is saved.</Notice>
      )}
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
