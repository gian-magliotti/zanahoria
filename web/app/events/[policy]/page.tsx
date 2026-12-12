"use client";
import type { BuyQuote, TicketView } from "zanahoria-shared";
import Link from "next/link";
import { AddFunds } from "@/components/add-funds";
import { useParams } from "next/navigation";
import { useState } from "react";
import { EventArt } from "@/components/art";
import { Loading, Notice, Progress, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada, date, pct } from "@/lib/format";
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

  const left = Math.max(0, (e.maxTickets ?? 0) - (e.soldCount ?? 0));
  const vouchers = e.vouchersPerTicket ?? 0;

  return (
    <div className="stack" style={{ gap: 28 }}>
      <div className="event-hero">
        <div className="event-hero-art">
          {e.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={e.imageUrl} alt="" className="event-photo" />
          ) : (
            <EventArt seed={e.eventPolicy} />
          )}
        </div>
        <div className="event-hero-info">
          <StatusBadge status={e.status} />
          <h1>{e.name}</h1>
          <p>
            {date(e.eventDate)}
            {e.location ? ` · ${e.location}` : ""}
          </p>
        </div>
      </div>

      <div className="split">
        <section className="stack">
          {e.description && (
            <div className="card stack">
              <h3 style={{ margin: 0 }}>About</h3>
              <p style={{ margin: 0, whiteSpace: "pre-line" }}>{e.description}</p>
            </div>
          )}
          <div className="card stack">
            <h3 style={{ margin: 0 }}>Details</h3>
            <ul className="facts">
              <li>
                <span className="fact-ico" style={{ background: "var(--carrot-blue)" }}>◷</span>
                <div>
                  <strong>{date(e.eventDate)}</strong>
                  <span>Date and time</span>
                </div>
              </li>
              {e.location && (
                <li>
                  <span className="fact-ico" style={{ background: "var(--carrot-green)" }}>⌖</span>
                  <div>
                    <strong>{e.location}</strong>
                    <span>Location</span>
                  </div>
                </li>
              )}
              <li>
                <span className="fact-ico" style={{ background: "var(--carrot-vermilion)" }}>▦</span>
                <div style={{ flex: 1 }}>
                  <strong>{soldOut ? "Sold out" : `${left} tickets left`}</strong>
                  <span>
                    {e.soldCount ?? 0} of {e.maxTickets ?? "?"} sold
                  </span>
                  {e.maxTickets !== null && <Progress value={e.soldCount ?? 0} max={e.maxTickets} />}
                </div>
              </li>
              {vouchers > 0 && (
                <li>
                  <span className="fact-ico" style={{ background: "var(--carrot-mustard)", color: "var(--carrot-charcoal)" }}>★</span>
                  <div>
                    <strong>
                      {vouchers} voucher{vouchers === 1 ? "" : "s"} included
                    </strong>
                    <span>Extras that come with each ticket. Show them to the staff to use them.</span>
                  </div>
                </li>
              )}
              <li>
                <span className="fact-ico" style={{ background: "var(--fg)", color: "var(--bg)" }}>↻</span>
                <div>
                  <strong>Resale up to +{pct(e.maxResaleSurcharge)}</strong>
                  <span>Can&apos;t go to the event? Resell your ticket here, never above that markup.</span>
                </div>
              </li>
            </ul>
          </div>
        </section>

        <aside className="stack">
          <div className="card stack buy-card">
            <div>
              <span className="small muted" style={{ textTransform: "uppercase", fontWeight: 800 }}>
                Ticket
              </span>
              {q ? (
                <div className="price">
                  {ada(q.ticketPrice)}
                  <span className="small muted"> + {ada(q.managementCost)} fees</span>
                </div>
              ) : (
                <Loading what="Quoting" />
              )}
            </div>
            {q && (
              <details className="breakdown">
                <summary>Price breakdown</summary>
                <table>
                  <tbody>
                    <tr>
                      <td>Ticket</td>
                      <td>{ada(q.ticketPrice)}</td>
                    </tr>
                    <tr>
                      <td>Fees and deposits</td>
                      <td>{ada(q.managementCost)}</td>
                    </tr>
                    <tr>
                      <th>Total</th>
                      <th>{ada(q.total)}</th>
                    </tr>
                  </tbody>
                </table>
                <p className="small muted" style={{ margin: "8px 0 0" }}>
                  Fees include Carrot&apos;s fee and small refundable deposits Cardano needs. If the event is cancelled you
                  get the ticket price back.
                </p>
              </details>
            )}
            {e.status === "Cancelled" && <Notice kind="error">This event was cancelled.</Notice>}
            {paused && <Notice kind="warn">Sales are paused for now.</Notice>}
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
                {buy.busy
                  ? attempt > 1
                    ? `Lot busy, retrying (${attempt}/${RETRIES})…`
                    : "Confirm in your wallet…"
                  : q
                    ? `Buy ticket · ${ada(q.total)}`
                    : "Buy ticket"}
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
