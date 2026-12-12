"use client";
import type { BuyQuote, TicketView } from "zanahoria-shared";
import Link from "next/link";
import { AddFunds } from "@/components/add-funds";
import { useParams } from "next/navigation";
import { useState } from "react";
import { EventArt } from "@/components/art";
import { Loading, Notice, Progress, Stat, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada, date, pct, short } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

const RETRIES = 3;

export default function EventPage() {
  const { policy } = useParams<{ policy: string }>();
  const wallet = useWallet();
  const ev = useLoad(() => http.event(policy), [policy], { pollMs: 10_000 });
  const quote = useLoad<BuyQuote>(() => chain.quoteBuy(policy), [policy], { pollMs: 10_000 });
  const platform = useLoad(() => chain.getPlatformConfig(), [], { pollMs: 30_000 });
  // Suspicious tickets (datum ≠ event, EC-L4-19) are kept out of the market.
  const market = useLoad<TicketView[]>(
    async () => (await chain.getListedTickets(policy)).filter((t) => !t.suspicious),
    [policy],
    { pollMs: 10_000 },
  );
  const buy = useAction();
  const [attempt, setAttempt] = useState(0);
  const [bought, setBought] = useState<number | null>(null);

  if (ev.loading && !ev.data) return <Loading what="Loading event" />;
  if (ev.error || !ev.data) return <Notice kind="error">{ev.error ?? "Event not found"}</Notice>;
  const e = ev.data;
  const q = quote.data;
  const me = wallet.user;

  async function purchase() {
    if (!me) return;
    await buy.run(async () => {
      // Two buyers can race for the same lot: retry visibly (contention).
      for (let i = 1; i <= RETRIES; i++) {
        setAttempt(i);
        try {
          const plan = await chain.buyTicket(policy, { pkh: me.walletPkh, address: me.walletAddress });
          await wallet.submit(plan.unsignedTxHex);
          setBought(plan.number);
          return;
        } catch (err) {
          if (i === RETRIES || !(err instanceof Error) || !/retry|just sold/i.test(err.message)) throw err;
        }
      }
    });
    setAttempt(0);
    await Promise.all([ev.reload(), quote.reload()]);
  }

  async function buyResale(t: TicketView) {
    if (!me) return;
    await buy.run(async () => {
      const plan = await chain.buyResale(policy, t.number, { pkh: me.walletPkh, address: me.walletAddress });
      await wallet.submit(plan.unsignedTxHex);
    }, `Ticket #${t.number} is yours.`);
    await Promise.all([market.reload(), ev.reload()]);
  }

  const soldOut = (e.soldCount ?? 0) >= (e.maxTickets ?? 0);
  const paused = platform.data?.paused ?? false;
  const canBuy = e.status === "OnSale" && q && !soldOut && !paused;

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="card flat" style={{ padding: 0, height: 180, overflow: "hidden" }}>
        <EventArt seed={e.eventPolicy} />
      </div>
      <div className="split">
        <section className="stack">
          <div className="row">
            <StatusBadge status={e.status} />
            <span className="mono muted">policy {short(e.eventPolicy, 10)}</span>
          </div>
          <h1 style={{ margin: 0 }}>{e.name}</h1>
          <p className="muted">
            {date(e.eventDate)}
            {e.location ? ` · ${e.location}` : ""}
          </p>
          {e.description && <p>{e.description}</p>}
          <div className="stats">
            <Stat label="Sold" value={`${e.soldCount ?? 0}/${e.maxTickets ?? "?"}`} />
            <Stat label="Vouchers / ticket" value={e.vouchersPerTicket ?? 0} />
            <Stat label="Resale cap" value={`+${pct(e.maxResaleSurcharge)}`} />
            <Stat label="Payout" value={date(e.distributionDate).split(",")[0]} />
          </div>
          {e.maxTickets !== null && <Progress value={e.soldCount ?? 0} max={e.maxTickets} />}
          <div className="card flat">
            <h3>Where the money goes</h3>
            <p className="small">
              Ticket payments stay in an on-chain escrow until {date(e.distributionDate)}. Then they are split:
            </p>
            <table>
              <tbody>
                {e.staff.map((s) => (
                  <tr key={s.pkh}>
                    <td>{s.displayName ?? <span className="mono">{short(s.pkh)}</span>}</td>
                    <td>{s.role ?? "staff"}</td>
                    <td>{pct(s.bp)}</td>
                    <td>{s.active ? "" : <span className="badge bad">absent</span>}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>Organizer</strong>
                  </td>
                  <td>the rest</td>
                  <td>{pct(10_000 - e.staff.filter((s) => s.active).reduce((a, s) => a + s.bp, 0))}</td>
                  <td />
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <aside className="stack">
          <div className="card stack">
            <TitleWithInfo
              as="h2"
              title="Get a ticket"
              items={[
                { term: "Ticket", text: "The price set by the organizer. It waits in the event's escrow until the payout date." },
                { term: "Management cost", text: "Carrot's fee plus small ADA deposits that every ticket needs on Cardano. You get the deposits back if you move the ticket to your wallet and burn it later." },
                { term: "If it is cancelled", text: "You can claim back the ticket price. The platform fee is not refunded." },
                { term: "Your ticket", text: "Stays in your name inside the Carrot contract until the event ends, so it can only be resold here, within the organizer's price cap." },
              ]}
            />
            {q ? (
              <table>
                <tbody>
                  <tr>
                    <td>Ticket</td>
                    <td>{ada(q.ticketPrice)}</td>
                  </tr>
                  <tr>
                    <td>Management cost</td>
                    <td>{ada(q.managementCost)}</td>
                  </tr>
                  <tr>
                    <th>Total</th>
                    <th>{ada(q.total)}</th>
                  </tr>
                </tbody>
              </table>
            ) : (
              <Loading what="Quoting" />
            )}
            <p className="small muted">
              The management cost includes the platform fee and refundable deposits. If the event is cancelled the ticket
              price is refunded; the platform fee is not.
            </p>
            {e.status === "Cancelled" && <Notice kind="error">This event was cancelled.</Notice>}
            {paused && <Notice kind="warn">Sales are paused by the platform for now.</Notice>}
            {soldOut && e.status === "OnSale" && <Notice kind="warn">Sold out. Check the resale market below.</Notice>}
            <Notice kind="error">{buy.error}</Notice>
            <Notice kind="ok">{buy.message}</Notice>
            {bought !== null && (
              <Notice kind="ok">
                Ticket #{bought} is yours. <Link href={`/me/tickets/${policy}/${bought}`}>Open it</Link>
              </Notice>
            )}
            {me ? (
              <button className="btn primary block" disabled={!canBuy || buy.busy} onClick={() => void purchase()}>
                {buy.busy ? (attempt > 1 ? `Lot busy, retrying (${attempt}/${RETRIES})…` : "Confirm in your wallet…") : "Buy ticket"}
              </button>
            ) : (
              <Link className="btn primary block" href={`/login?next=/events/${policy}`}>
                Sign in to buy
              </Link>
            )}
            <AddFunds />
          </div>

          <div className="card stack">
            <TitleWithInfo
              title="Resale market"
              items={[
                { term: "What it is", text: "Tickets other buyers put up for sale. Prices can't go over the organizer's cap." },
                { term: "Fees", text: "On top of the price you pay the organizer's royalty and the platform's resale fee; the seller gets their price." },
                { term: "Until when", text: "Resale closes when the event starts." },
              ]}
            />
            {market.data && market.data.length > 0 ? (
              market.data.map((t) => (
                <div key={t.number} className="row between">
                  <span>
                    #{t.number} · <strong>{ada(t.listed)}</strong>
                  </span>
                  <ResaleButton t={t} disabled={!me || t.owner === me.walletPkh || buy.busy} onBuy={buyResale} />
                </div>
              ))
            ) : (
              <p className="small muted">No tickets listed for resale.</p>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function ResaleButton({ t, disabled, onBuy }: { t: TicketView; disabled: boolean; onBuy: (t: TicketView) => void }) {
  const fees = useLoad(() => chain.quoteResale(t.eventPolicy, t.number), [t.eventPolicy, t.number, t.listed]);
  return (
    <span className="row">
      {fees.data && (
        <span className="small muted" title="price + organizer royalty + platform fee">
          {ada(fees.data.resalePrice)} + {ada(fees.data.organizerFee)} + {ada(fees.data.platformFee)} = {ada(fees.data.total)}
        </span>
      )}
      <button className="btn small blue" disabled={disabled} onClick={() => onBuy(t)}>
        Buy
      </button>
    </span>
  );
}
