"use client";
import type { BuyQuote, TicketView } from "zanahoria-shared";
import Link from "next/link";
import { AddFunds } from "@/components/add-funds";
import { useParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { EventArt } from "@/components/art";
import { Icon, type IconName } from "@/components/icons";
import { EventPageSkeleton } from "@/components/skeletons";
import { Loading, Notice, Progress, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { explorerUrl } from "@/lib/explorer";
import { ada, date, day, isContention, pct } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { knownEvent } from "@/lib/known-events";
import { eventData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

const RETRIES = 3;

export function EventView() {
  const { policy } = useParams<{ policy: string }>();
  const wallet = useWallet();
  const ev = useLoad(eventData(policy), [policy], { pollMs: 30_000, first: () => knownEvent(policy) });
  const quote = useLoad<BuyQuote>(() => chain.quoteBuy(policy), [policy], { pollMs: 30_000 });
  const platform = useLoad(() => chain.getPlatformConfig(), [], { pollMs: 60_000 });
  // Kept out of the market: suspicious tickets (datum ≠ event, EC-L4-19) and the ones that already got in.
  const market = useLoad<TicketView[]>(
    async () => {
      const [listed, used] = await Promise.all([chain.getListedTickets(policy), http.usedTickets(policy)]);
      return listed.filter((t) => !t.suspicious && !used.includes(t.number));
    },
    [policy],
    { pollMs: 30_000 },
  );
  const buy = useAction();
  const [attempt, setAttempt] = useState(0);
  const [bought, setBought] = useState<number | null>(null);

  if (ev.loading && !ev.data) return <EventPageSkeleton />;
  // Keep the page when a refresh fails: the buyer may be in the middle of something.
  if (!ev.data) return <Notice kind="error">{ev.error ?? "Event not found"}</Notice>;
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
          if (i === RETRIES || !isContention(err)) throw err;
        }
      }
    });
    setAttempt(0);
    await Promise.all([ev.reload(), quote.reload()]);
  }

  async function buyResale(t: TicketView) {
    if (!me) return;
    await buy.run(async () => {
      // The contract doesn't know who got in, and they may have entered since the list loaded.
      if ((await http.usedTickets(policy, "now")).includes(t.number)) throw new Error("This ticket was already used to get in. Pick another one.");
      const plan = await chain.buyResale(policy, t.number, { pkh: me.walletPkh, address: me.walletAddress });
      await wallet.submit(plan.unsignedTxHex);
    }, `Ticket #${t.number} is yours.`);
    await Promise.all([market.reload(), ev.reload()]);
  }

  const soldOut = (e.soldCount ?? 0) >= (e.maxTickets ?? 0);
  const left = e.remainingCount ?? Math.max(0, (e.maxTickets ?? 0) - (e.soldCount ?? 0));
  const salesClosed = e.status === "OnSale" && !soldOut && e.remainingCount === 0;
  const paused = platform.data?.paused ?? false;
  const canBuy = e.status === "OnSale" && q && !soldOut && !salesClosed && !paused;

  const vouchers = e.vouchersPerTicket ?? 0;
  const when = e.eventDate === null ? null : new Date(e.eventDate);
  const contractUrl = explorerUrl("tokenPolicy", policy);

  return (
    <div className="stack" style={{ gap: 28 }}>
      <header className="event-head">
        {when && (
          <span className="date-tile" aria-hidden="true">
            <span>{when.toLocaleString("en-US", { month: "short" })}</span>
            <strong>{when.getDate()}</strong>
          </span>
        )}
        <div>
          <h1>{e.name}</h1>
          <p>
            {date(e.eventDate)}
            {e.location ? ` · ${e.location}` : ""}
          </p>
        </div>
      </header>

      <div className="event-layout">
        <div className="event-cover">
          {e.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={e.imageUrl} alt={`Cover of ${e.name}`} />
          ) : (
            <EventArt seed={e.eventPolicy} />
          )}
        </div>

        <aside className="event-side">
          <div className="card stack buy-card">
            <div>
              <div className="row between">
                <span className="small muted" style={{ textTransform: "uppercase", fontWeight: 800 }}>
                  Ticket
                </span>
                <StatusBadge status={e.status} />
              </div>
              {q ? (
                <div className="price">
                  {ada(q.ticketPrice)}
                  <span className="small muted"> + {ada(q.managementCost)} fees</span>
                </div>
              ) : quote.error ? (
                <Notice kind="error">{quote.error}</Notice>
              ) : (
                <Loading what="Quoting" />
              )}
            </div>
            {e.maxTickets !== null && (
              <div className="next-left">
                <Progress label="Tickets sold" value={e.soldCount ?? 0} max={e.maxTickets} />
                <span>{soldOut ? "Sold out" : salesClosed ? "Sales closed" : `${left} of ${e.maxTickets} tickets left`}</span>
              </div>
            )}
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
            {salesClosed && <Notice kind="warn">Ticket sales are closed for this event.</Notice>}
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
            {e.status !== "OnSale" ? (
              // A refund follows the ticket, so nobody should buy one of a cancelled event.
              <p className="small muted">
                {e.status === "Cancelled"
                  ? "Closed: the event was cancelled. Each ticket's current owner can claim the refund from My tickets."
                  : "Closed: the event is over."}
              </p>
            ) : market.data && market.data.length > 0 ? (
              market.data.map((t) => (
                <ResaleOffer key={t.number} t={t} me={me?.walletPkh ?? null} busy={buy.busy} onBuy={buyResale} />
              ))
            ) : market.error && !market.data ? (
              <Notice kind="warn">{market.error}</Notice>
            ) : (
              <p className="small muted">No tickets listed for resale.</p>
            )}
          </div>
        </aside>

        <section className="event-body">
          {e.description && (
            <div>
              <h2 className="board-title">
                <span>About</span>
              </h2>
              <p className="event-about">{e.description}</p>
            </div>
          )}
          <div>
            <h2 className="board-title">
              <span>Your ticket</span>
            </h2>
            <ul className="perks">
              {vouchers > 0 && (
                <Perk icon="star" color="var(--carrot-mustard)" title={`${vouchers} voucher${vouchers === 1 ? "" : "s"} included`}>
                  Show {vouchers === 1 ? "it" : "them"} to the staff at the event.
                </Perk>
              )}
              <Perk icon="resale" color="var(--carrot-blue)" title="Can't go? Resell it">
                {e.maxResaleSurcharge ? `For up to ${pct(e.maxResaleSurcharge)} more than the original price.` : "For the original price at most."}
              </Perk>
              <Perk icon="check" color="var(--carrot-green)" title="Refund if it's cancelled">
                You claim the ticket price back from the contract. Fees aren't refunded.
              </Perk>
            </ul>
          </div>
          {/* Useful to organizers and the curious, not to decide whether to go. */}
          <details className="contract-details">
            <summary>
              Contract details <Icon name="down" />
            </summary>
            <dl className="rules">
              <Rule term="Tickets for sale" value={String(e.maxTickets ?? "—")} />
              <Rule term="Vouchers per ticket" value={String(vouchers)} />
              <Rule term="Event date" value={date(e.eventDate)} />
              <Rule term="Resale fee" value={pct(e.resaleFee)} />
              <Rule term="Max resale markup" value={pct(e.maxResaleSurcharge)} />
              <Rule term="Payout date" value={date(e.distributionDate)} />
            </dl>
            {contractUrl && (
              <a href={contractUrl} target="_blank" rel="noreferrer">
                Check this event on Cardanoscan
              </a>
            )}
          </details>
        </section>
      </div>
    </div>
  );
}

function Perk({ icon, color, title, children }: { icon: IconName; color: string; title: string; children: ReactNode }) {
  return (
    <li>
      <span className="perk-icon" style={{ background: color, color: icon === "star" ? "#1a1a1a" : "#fff" }}>
        <Icon name={icon} size={22} />
      </span>
      <div>
        <strong>{title}</strong>
        <span>{children}</span>
      </div>
    </li>
  );
}

function Rule({ term, value }: { term: string; value: string }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>{value}</dd>
    </div>
  );
}

interface ResaleOfferProps {
  t: TicketView;
  /** Key hash of who is looking, null if signed out. */
  me: string | null;
  busy: boolean;
  onBuy: (t: TicketView) => void;
}

const CENT = 10_000n;

/** A ticket someone resells, with what the buyer pays in all (to the next cent: the wallet shows it exact). */
export function ResaleOffer({ t, me, busy, onBuy }: ResaleOfferProps) {
  const q = useLoad(() => chain.quoteResale(t.eventPolicy, t.number), [t.eventPolicy, t.number, t.listed]).data;
  return (
    <div className="resale-offer">
      <span className="perk-icon" aria-hidden="true">
        <Icon name="ticket" size={22} />
      </span>
      <div>
        <strong>Ticket #{t.number}</strong>
        <span className="small muted">{q ? `${ada(((q.total + CENT - 1n) / CENT) * CENT)}, fees included` : "…"}</span>
      </div>
      {me === null ? (
        <Link className="btn small blue" href={`/login?next=/events/${t.eventPolicy}`}>
          Sign in
        </Link>
      ) : t.owner === me ? (
        <span className="badge">Yours</span>
      ) : (
        <button className="btn small blue" disabled={busy || !q} onClick={() => onBuy(t)}>
          Buy
        </button>
      )}
    </div>
  );
}
