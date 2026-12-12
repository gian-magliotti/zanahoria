"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { FlowIcon } from "@/components/art";
import { RequireLogin } from "@/components/require-login";
import { Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada } from "@/lib/format";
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
    if (policy) {
      clearDraft(me.walletPkh);
      router.push(`/organizer/${policy}`);
    }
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
        <TitleWithInfo
          title="Display"
          items={[
            { term: "Name, location, image, description", text: "What buyers see on the event page. Unlike the rules below, you can edit them later." },
          ]}
        />
        <div className="form-grid">
          {field("name", "Name", { placeholder: "Carrot Night" })}
          {field("location", "Location")}
          {field("imageUrl", "Image URL (optional)")}
        </div>
        <label>
          Description
          <textarea rows={3} value={f.description} onChange={(e) => set("description", e.target.value)} />
          {err("description") && <span className="field-error">{err("description")}</span>}
        </label>
      </section>

      <section className="card stack">
        <TitleWithInfo
          title="On-chain rules"
          items={[
            { term: "Ticket price", text: "What each buyer pays for a ticket, in ADA (at least 2). On top, the buyer pays the platform fee and some refundable deposits." },
            { term: "Max tickets", text: "How many tickets can ever be sold. Nobody can sell more, not even you." },
            { term: "Vouchers per ticket", text: "Extras that come with each ticket, such as a free drink. The guest redeems them at the bar; 0 means none." },
            { term: "Lots", text: "How many purchases can go through at the same moment. More lots handle rush hours better; leave it blank for the default (up to 10)." },
            { term: "Resale royalty", text: "The percentage of every resale price that goes to you, the organizer." },
            { term: "Max resale surcharge", text: "How much more than the original price a ticket can be resold for. 20% on a 10 ADA ticket caps resales at 12 ADA." },
            { term: "Event date", text: "The day of the event. Resale closes at 00:00 that day." },
            { term: "Payout date", text: "From 00:00 this day anyone can split the money among you and the staff, so it can't be held back. It can't be before the event date." },
          ]}
        />
        <p className="small muted">These rules are saved on the blockchain and enforced for everyone. They can&apos;t be changed after the event is created.</p>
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
            <TitleWithInfo
              title="Staff split"
              items={[
                { term: "Email or wallet address", text: "Who the person is. With an email, Carrot finds the wallet they signed in with. With an invite link, their wallet is filled in when they accept it. That wallet is their credential to scan tickets at the door and confirm vouchers at the bar." },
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
