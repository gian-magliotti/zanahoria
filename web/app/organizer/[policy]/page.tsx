"use client";
import type { api } from "zanahoria-shared";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { EventPictures } from "@/components/event-pictures";
import { Forbidden } from "@/components/forbidden";
import { RequireLogin } from "@/components/require-login";
import { PageSkeleton } from "@/components/skeletons";
import { Notice, Progress, Stat, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada, date, pct, short } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { eventData } from "@/lib/page-data";

/** Escrow UTxOs L3 spends per release tx (spec §6.3). */
const RELEASE_BATCH_SIZE = 30;
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

function Manage() {
  const { policy } = useParams<{ policy: string }>();
  const wallet = useWallet();
  const me = wallet.user!;
  const ev = useLoad(eventData(policy), [policy], { pollMs: 30_000 });
  const checkIns = useLoad(() => http.checkIns(policy), [policy], { pollMs: 10_000 });
  const act = useAction();
  const [released, setReleased] = useState<{ done: number; total: bigint } | null>(null);
  const [releaseDone, setReleaseDone] = useState(false);

  if (ev.loading && !ev.data) return <PageSkeleton what="the event" />;
  if (!ev.data) return <Notice kind="error">{ev.error ?? "Event not found"}</Notice>;
  const e = ev.data;
  if (e.organizerPkh !== me.walletPkh) 
    return <Forbidden why="Only the organizer can manage this event." href="/organizer" back="My events" />;
  const now = Date.now();
  const onSale = e.status === "OnSale";
  const beforeEvent = e.eventDate !== null && now < e.eventDate;
  const afterPayout = e.distributionDate !== null && now >= e.distributionDate;

  const tx = async (plan: Promise<{ unsignedTxHex: string } | null>, msg: string) => {
    await act.run(async () => {
      const p = await plan;
      if (p) await wallet.submit(p.unsignedTxHex);
    }, msg);
    await ev.reload();
  };

  async function cancel() {
    const ok = window.confirm(
      "Cancel the event? Buyers will be able to claim back the ticket price from the escrow. The platform fee is not refunded. This cannot be undone.",
    );
    if (ok) await tx(chain.cancelEvent(policy), "Event cancelled. Buyers can claim their refunds.");
  }

  /** Releases the escrow in batches (one escrow UTxO per sale, L3 caps each tx) until none is left. */
  async function releaseAll() {
    const sales = Math.max(e.soldCount ?? 0, 1);
    setReleased({ done: 0, total: BigInt(sales) });
    const batches = await act.run(async () => {
      let n = 0;
      for (;;) {
        const plan = await chain.releaseNextBatch(policy);
        if (!plan) break;
        await wallet.submit(plan.unsignedTxHex);
        n += 1;
        setReleased({ done: Math.min(100, Math.round((n * RELEASE_BATCH_SIZE * 100) / sales)), total: BigInt(sales) });
      }
      setReleased({ done: 100, total: BigInt(sales) });
      setReleaseDone(true);
      return n;
    }, "Escrow released: everyone got paid.");
    if (batches === 0) setReleaseDone(true);
    await ev.reload();
  }

  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="row between">
        <div>
          <StatusBadge status={e.status} /> <span className="mono muted">{short(policy, 10)}</span>
          <h1 style={{ margin: "8px 0 0" }}>{e.name}</h1>
        </div>
        <div className="row">
          <Link className="btn" href={`/events/${policy}`}>
            Public page
          </Link>
          {/* The door and bar app only work for active staff; most organizers aren't. */}
          {e.staff.some((s) => s.active && s.pkh === me.walletPkh) && (
            <Link className="btn mustard" href={`/staff/${policy}`}>
              Staff app
            </Link>
          )}
        </div>
      </div>
      <div className="stats">
        <Stat label="Sold" value={`${e.soldCount}/${e.maxTickets}`} />
        <Stat label="Ticket sales" value={ada(e.ticketSales)} />
        <Stat label="Checked in" value={checkIns.data?.length ?? "—"} />
        <Stat label="Event" value={date(e.eventDate)} />
        <Stat label="Payout from" value={date(e.distributionDate)} />
      </div>
      <Notice kind="error">{act.error}</Notice>
      <Notice kind="ok">{act.message}</Notice>

      <EventPictures event={e} onSaved={ev.reload} />

      <section className="card stack">
        <TitleWithInfo
          big
          title="Staff"
          items={[
            { term: "Share", text: "The percentage of ticket sales each member earns. It was fixed when you created the event." },
            { term: "Mark absent", text: "If someone didn't show up, they don't get paid and their share goes to you. Possible until the payout date; it can't be undone." },
            { term: "Name and role", text: "Only for display; you can edit them anytime." },
          ]}
        />
        <table>
          <thead>
            <tr>
              <th>Wallet</th>
              <th>Name</th>
              <th>Role</th>
              <th>Share</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {e.staff.map((s) => (
              <StaffRow
                key={s.pkh}
                policy={policy}
                s={s}
                canMarkAbsent={onSale && !afterPayout && s.active}
                busy={act.busy}
                onSaved={() => void ev.reload()}
                onAbsent={() => void tx(chain.markAbsent(policy, s.pkh), "Marked absent: their share goes to the organizer.")}
              />
            ))}
          </tbody>
        </table>
        <span className="small muted">Absent members do not get paid; their share goes to the organizer. Possible until the payout date.</span>
      </section>

      <section className="card stack">
        <TitleWithInfo
          big
          title="Money"
          items={[
            { term: "Escrow", text: "Ticket payments wait in the Carrot contract, not in your wallet, until the payout date." },
            { term: "Start the split", text: "From the payout date anyone can start it, so the money can't be held back. It fixes who gets what: active staff get their share, you get the rest." },
            { term: "Release", text: "Pays everyone in batches after the split starts. Anyone can do it, too." },
            { term: "Close finished lots", text: "Recovers the ADA deposits of eligible lots in batches. Repeat until all finished lots are closed." },
            { term: "Cancel event", text: "Only before the event starts. Buyers can then claim back their ticket price." },
          ]}
        />
        {e.status === "Distributing" ? (
          <>
            <p>The split is set. Pay everyone out; big events are paid in several steps. Anyone can do this.</p>
            {released && <Progress label="Escrow released" value={released.done} max={100} />}
            <button className="btn primary" disabled={act.busy || releaseDone || e.soldCount === 0} onClick={() => void releaseAll()}>
              {releaseDone || e.soldCount === 0 ? "Escrow empty" : `Release ${ada(e.ticketSales)}`}
            </button>
          </>
        ) : (
          <>
            <p>
              From {date(e.distributionDate)} anyone can start the split, so the funds cannot be held back. Active staff get their share, you get{" "}
              {pct(10_000 - e.staff.filter((s) => s.active).reduce((a, s) => a + s.bp, 0))}.
            </p>
            <button className="btn blue" disabled={act.busy || !onSale || !afterPayout} onClick={() => void tx(chain.distribute(policy), "Split started.")}>
              Start the split
            </button>
          </>
        )}
        <div className="row">
          <button className="btn" disabled={act.busy} onClick={() => void tx(chain.closeLots(policy), "Lot batch closed, deposits recovered.")}>
            Close finished lots
          </button>
          <button className="btn primary" disabled={act.busy || !onSale || !beforeEvent} onClick={() => void cancel()} title="Only before the event starts">
            Cancel event
          </button>
        </div>
      </section>
    </div>
  );
}

function StaffRow({
  policy,
  s,
  canMarkAbsent,
  busy,
  onSaved,
  onAbsent,
}: {
  policy: string;
  s: api.StaffMemberDto;
  canMarkAbsent: boolean;
  busy: boolean;
  onSaved: () => void;
  onAbsent: () => void;
}) {
  const [name, setName] = useState(s.displayName ?? "");
  const [role, setRole] = useState(s.role ?? "");
  const save = useAction();
  const dirty = name !== (s.displayName ?? "") || role !== (s.role ?? "");
  return (
    <tr>
      <td className="mono">{short(s.pkh)}</td>
      <td>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" />
      </td>
      <td>
        <input value={role} onChange={(e) => setRole(e.target.value)} placeholder="door, bar…" />
      </td>
      <td>{pct(s.bp)}</td>
      <td>{s.active ? <span className="badge ok">active</span> : <span className="badge bad">absent</span>}</td>
      <td>
        <div className="row">
          <button
            className="btn small"
            disabled={!dirty || !name || !role || save.busy}
            onClick={() => void save.run(() => http.putStaff(policy, s.pkh, { displayName: name, role })).then(onSaved)}
          >
            Save
          </button>
          <button className="btn small primary" disabled={!canMarkAbsent || busy} onClick={onAbsent}>
            Absent
          </button>
        </div>
        {save.error && <span className="field-error">{save.error}</span>}
      </td>
    </tr>
  );
}

export default function Page() {
  return (
    <RequireLogin>
      <Manage />
    </RequireLogin>
  );
}
