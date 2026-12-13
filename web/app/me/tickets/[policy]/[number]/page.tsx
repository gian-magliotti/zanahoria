"use client";
import Link from "next/link";
import { api, type TicketView } from "zanahoria-shared";
import { Icon } from "@/components/icons";
import { Forbidden } from "@/components/forbidden";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { RequireLogin } from "@/components/require-login";
import { TicketPass } from "@/components/ticket-pass";
import { TicketQr } from "@/components/ticket-qr";
import { TicketSkeleton } from "@/components/skeletons";
import { Notice, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { chain } from "@/lib/chain";
import { ada, date, parseAda, short } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { knownEvent } from "@/lib/known-events";
import { eventData, ticketData } from "@/lib/page-data";
import { refundPending } from "@/lib/refund";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

function TicketDetail() {
  const params = useParams<{ policy: string; number: string }>();
  const policy = params.policy;
  const number = Number(params.number);
  const wallet = useWallet();
  const me = wallet.user!;
  const ticket = useLoad<TicketView | null>(ticketData(policy, number), [policy, number]);
  const ev = useLoad(eventData(policy), [policy], { first: () => knownEvent(policy) });
  const [inside, setInside] = useState<string | null>(null);
  // Poll until the door scans this ticket, then the page switches to vouchers. Only its owner may ask, and only a ticket in the contract can enter.
  const mine = ticket.data?.owner === me.walletPkh && !ticket.data.withdrawn;
  const checkIn = useLoad(() => (mine ? http.myCheckIn(policy, number) : Promise.resolve(null)), [policy, number, mine], {
    pollMs: mine && !inside ? 4_000 : 0,
  });
  useEffect(() => {
    if (checkIn.data?.checkedIn) setInside(checkIn.data.checkedInAt);
  }, [checkIn.data]);
  // Only for a cancelled event whose ticket is already in the wallet: is its refund still unclaimed?
  const askRefund = ev.data?.status === "Cancelled" && ticket.data?.withdrawn === true;
  const pendingRefund = useLoad<boolean>(
    () => (askRefund ? refundPending(() => chain.claimRefund(policy, number)) : Promise.resolve(false)),
    [policy, number, askRefund],
  );
  const act = useAction();
  const [price, setPrice] = useState("");

  if ((ticket.loading && !ticket.data) || (ev.loading && !ev.data)) return <TicketSkeleton />;
  const t = ticket.data;
  if (!t) {
    // Burned, or on its way to the wallet: what was just done matters more than not finding it.
    return (
      <div className="stack">
        <Notice kind="ok">{act.message}</Notice>
        <Notice kind="error">{act.error}</Notice>
        {!act.message && !act.error && <Notice kind="error">{ticket.error ?? "Ticket not found."}</Notice>}
        <Link className="btn" style={{ justifySelf: "start" }} href="/me/tickets">
          My tickets
        </Link>
      </div>
    );
  }
  if (t.owner !== me.walletPkh) 
    return <Forbidden why="This ticket belongs to another wallet." href="/me/tickets" back="My tickets" />;
  const e = ev.data;
  const now = Date.now();
  const eventStatus = e?.status ?? "OnSale";
  const inContract = !t.withdrawn;
  // The refund follows the ticket: it can also be pending after moving the ticket to a wallet.
  const refundable = eventStatus === "Cancelled" && (inContract || pendingRefund.data === true);
  // A ticket whose datum disagrees with its event (EC-L4-19) never goes to resale.
  const resaleOpen = inContract && !t.suspicious && now < t.resaleClose && eventStatus === "OnSale";
  const lovelace = parseAda(price);
  const priceError =
    price === "" ? null : lovelace === null ? "Enter an amount in ADA" : lovelace > t.maxPrice ? `The most you can ask is ${ada(t.maxPrice)}` : null;
  const canWithdraw = inContract && (now >= t.withdrawFrom || eventStatus === "Cancelled");

  const tx = async (plan: Promise<{ unsignedTxHex: string }>, done: string) => {
    await act.run(async () => {
      const p = await plan;
      await wallet.submit(p.unsignedTxHex);
    }, done);
    await ticket.reload();
    await pendingRefund.reload();
  };

  /** Two transactions, always in this order: burning first would lose the refund. */
  async function claimAndBurn() {
    await act.run(async () => {
      await wallet.submit((await chain.claimRefund(policy, number)).unsignedTxHex);
      // The burn spends what the refund leaves in the wallet, so wait until the
      // contract no longer has the ticket.
      for (let i = 0; (await chain.getTicket(policy, number))?.withdrawn === false; i++) {
        if (i === 60) throw new Error("Refund claimed. The network is slow, so burn the ticket in a few minutes.");
        await new Promise((r) => setTimeout(r, 3_000));
      }
      await wallet.submit((await chain.burnTicket(policy, number)).unsignedTxHex);
    }, `Refund claimed and ticket burned: ${ada(t!.originalPrice)} and its deposits went back to your wallet, minus the network fees.`);
    await ticket.reload();
    await pendingRefund.reload();
  }

  const eventOver = now >= t.withdrawFrom;
  const showAfter = !!inside || eventStatus === "Cancelled" || eventOver || t.withdrawn;
  const canEnter = inContract && eventStatus === "OnSale" && !inside && !eventOver;

  return (
    <div className="ticket-page stack">
      <TicketPass
        eventPolicy={policy}
        name={e?.name ?? short(policy)}
        eventHref={`/events/${policy}`}
        when={date(e?.eventDate)}
        where={e?.location}
        number={t.number}
        image={e?.ticketImageUrl}
        faded={!inContract || eventStatus !== "OnSale"}
        status={eventStatus}
        stamp={refundable ? "Claim your refund" : t.withdrawn ? (eventStatus === "Cancelled" ? "Refunded" : "Souvenir") : inside ? "Checked in" : undefined}
        badges={
          <>
            <StatusBadge status={eventStatus} />
            {t.vouchers.length > 0
              ? t.vouchers.map((v) => (
                  <span key={v.code} className="badge">
                    {v.amount} × {api.decodeVoucherLabel(v.code)}
                  </span>
                ))
              : t.vouchersRemaining > 0 && (
                  <span className="badge">
                    {t.vouchersRemaining} voucher{t.vouchersRemaining === 1 ? "" : "s"}
                  </span>
                )}
            {t.listed !== null && <span className="badge">Listed {ada(t.listed)}</span>}
          </>
        }
      />
      <Notice kind="error">{act.error}</Notice>
      <Notice kind="ok">{act.message}</Notice>

      {inside && (
        <div className="you-are-in" role="status">
          <span className="tick" aria-hidden="true"><Icon name="check" size={24} /></span>
          <span>
            You&apos;re in!
            <span className="small" style={{ display: "block", fontWeight: 600, opacity: 0.9 }}>
              Checked in at {date(Date.parse(inside))}
            </span>
          </span>
        </div>
      )}

      {eventStatus === "Cancelled" && (
        <div className="card stack">
          <h2 className="h3" style={{ margin: 0 }}>The event was cancelled</h2>
          {t.listed !== null && (
            <>
              <Notice kind="warn">
                Your ticket is still for sale. Unlist it first: whoever owns the ticket gets the refund.
              </Notice>
              <button className="btn blue block" disabled={act.busy} onClick={() => void tx(chain.unlistTicket(policy, number), "Unlisted. Now claim your refund.")}>
                Unlist my ticket
              </button>
            </>
          )}
          {refundable ? (
            <>
              <p style={{ margin: 0 }}>You can claim the original price of your ticket, {ada(t.originalPrice)}.</p>
              <button
                className="btn primary block"
                disabled={act.busy || t.listed !== null}
                onClick={() => void tx(chain.claimRefund(policy, number), `Refund claimed: ${ada(t.originalPrice)} went back to your wallet, minus the network fee. You keep the ticket as a souvenir.`)}
              >
                Claim refund ({ada(t.originalPrice)})
              </button>
              <button className="btn block" disabled={act.busy || t.listed !== null} onClick={() => void claimAndBurn()}>
                Claim refund and burn the ticket
              </button>
              <span className="small muted">Burning also recovers the ADA deposits of the ticket. Your wallet asks you to sign twice.</span>
            </>
          ) : (
            !askRefund || pendingRefund.data !== null ? <Notice kind="ok">Refunded: {ada(t.originalPrice)} went back to your wallet, minus the network fee. Carrot&apos;s fee isn&apos;t refunded.</Notice> : <Notice kind="warn">{pendingRefund.error}</Notice>
          )}
        </div>
      )}

      {canEnter && (
        <div className="card stack">
          <TitleWithInfo
            title="Entry"
            items={[
              { term: "At the door", text: "Show this QR. The staff scans it and checks that you own the ticket." },
              { term: "Why it changes", text: "It is signed by your wallet and expires after a few seconds, so a screenshot can't be reused by someone else." },
              { term: "Vouchers", text: "Once you are in, this screen switches to your vouchers." },
            ]}
          />
          {t.listed !== null ? (
            <Notice kind="warn">This ticket is listed for resale. Unlist it to use it.</Notice>
          ) : (
            <TicketQr policy={policy} number={number} />
          )}
        </div>
      )}

      {inside && inContract && t.listed === null && !eventOver && t.vouchersRemaining > 0 && eventStatus === "OnSale" && (
        <div className="card stack">
          <TitleWithInfo
            title="Vouchers"
            items={[
              { term: "How", text: "Choose how many, show the QR to the staff, then approve the request that shows up here. They give you what the voucher is for." },
              { term: "Why you approve", text: "Each voucher is used up on the chain, and only you can spend yours: nobody can redeem them without your approval." },
            ]}
          />
          <RedeemVouchers
            policy={policy}
            number={number}
            left={t.vouchersRemaining}
            vouchers={t.vouchers}
            staff={e?.staff ?? []}
            onRedeemed={ticket.reload}
          />
        </div>
      )}

      {(canEnter || (inside && inContract && t.listed !== null)) && (
        <div className="card stack">
          <TitleWithInfo
            title="Can't go? Resell it"
            items={[
              { term: "Price", text: <>You choose it, from 0 up to the cap set by the organizer ({ada(t.maxPrice)}).</> },
              { term: "Who gets what", text: "You receive your price. The buyer also pays the organizer's royalty and the platform's resale fee." },
              { term: "Unlist", text: "Takes the ticket off the market. Possible anytime before someone buys it." },
              { term: "When", text: <>Only through Carrot and until the event starts ({date(t.resaleClose)}), so nobody can resell a ticket that was already used.</> },
            ]}
          />
          {t.suspicious && (
            <Notice kind="warn">
              This ticket&apos;s data does not match its event, so it can&apos;t be resold here. Contact the organizer.
            </Notice>
          )}
          {inside && <Notice kind="warn">This ticket was already used, so nobody can buy it. Unlist it to use your vouchers.</Notice>}
          {t.listed !== null ? (
            <div className="row between">
              <span>
                Listed for <strong>{ada(t.listed)}</strong>
              </span>
              <button className="btn" disabled={act.busy} onClick={() => void tx(chain.unlistTicket(policy, number), "Unlisted.")}>
                Unlist
              </button>
            </div>
          ) : resaleOpen ? (
            <>
              <label>
                Price (ADA) · up to {ada(t.maxPrice)}
                <input value={price} onChange={(ev) => setPrice(ev.target.value)} inputMode="decimal" placeholder="e.g. 12" />
                {priceError && <span className="field-error">{priceError}</span>}
              </label>
              <button
                className="btn blue"
                disabled={act.busy || lovelace === null || priceError !== null}
                onClick={() => void tx(chain.listTicket(policy, number, lovelace!), "Listed for resale.")}
              >
                List for resale
              </button>
            </>
          ) : (
            <p className="small muted">Resale is closed.</p>
          )}
        </div>
      )}

      {showAfter && !refundable && (
        <div className="card stack">
          <TitleWithInfo
            title="After the event"
            items={[
              { term: "Move to my wallet", text: "Until the event ends, your ticket is held by the Carrot contract in your name (so resale rules apply). From the payout date, or if the event is cancelled, you can move it to your own wallet and keep it as a souvenir." },
              { term: "Burn and recover deposits", text: "Destroys the ticket once it is in your wallet and gives you back the small ADA deposits it held. Optional: do it only if you don't want to keep it." },
            ]}
          />
          {inContract && (
            <button className="btn" disabled={act.busy || !canWithdraw} onClick={() => void tx(chain.withdrawTicket(policy, number), "The ticket is in your wallet.")}>
              Keep it in my wallet
            </button>
          )}
          {!canWithdraw && inContract && <span className="small muted">Available from {date(t.withdrawFrom)}.</span>}
          <button
            className="btn"
            disabled={act.busy || !t.withdrawn}
            onClick={() => void tx(chain.burnTicket(policy, number), "Burned: deposits recovered.")}
          >
            Burn and recover deposits
          </button>
        </div>
      )}

      {!inContract && !showAfter && <Notice kind="info">This ticket is a keepsake now: it no longer opens the door.</Notice>}
    </div>
  );
}

/**
 * The guest shows a QR; the staff member scans it from the staff app; the request
 * shows up here and the guest approves it (signs the Redeem tx). Then the
 * bartender co-signs and submits.
 */
function RedeemVouchers({
  policy,
  number,
  left,
  vouchers,
  staff,
  onRedeemed,
}: {
  policy: string;
  number: number;
  left: number;
  vouchers: { code: string; amount: number }[];
  staff: api.StaffMemberDto[];
  onRedeemed: () => void;
}) {
  const wallet = useWallet();
  const [selectedCode, setSelectedCode] = useState<string>(vouchers[0]?.code ?? "");
  const selected = vouchers.find((v) => v.code === selectedCode) ?? vouchers[0];
  const maxForType = selected ? selected.amount : left;
  const [amount, setAmount] = useState(1);
  const [showing, setShowing] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);
  const [watching, setWatching] = useState<string | null>(null);
  const act = useAction();

  useEffect(() => {
    if (selected && selected.code !== selectedCode) setSelectedCode(selected.code);
    if (amount > maxForType && maxForType > 0) setAmount(maxForType);
  }, [selected, selectedCode, amount, maxForType]);

  const open = useLoad(
    () => http.ticketRedemptions(policy, number),
    [policy, number],
    { pollMs: showing || watching ? 2_000 : 0 },
  );
  const requests = open.data ?? [];
  const asking = requests.find((r) => r.status === "awaiting_owner");
  const inFlight = requests.find((r) => r.status === "pending" || r.status === "taken");
  const nameOf = (pkh: string) => {
    const s = staff.find((x) => x.pkh === pkh);
    return s?.displayName ? `${s.displayName}${s.role ? ` (${s.role})` : ""}` : short(pkh);
  };
  const labelOf = (code: string | null | undefined) => (code ? api.decodeVoucherLabel(code) : "voucher(s)");

  // When the staff member submits, the request leaves the open list.
  useEffect(() => {
    if (watching && open.data && !open.data.some((r) => r.id === watching)) {
      setWatching(null);
      setShowing(false);
      setDoneMsg("Redeemed! Enjoy.");
      onRedeemed();
    }
  }, [open.data, watching, onRedeemed]);

  async function approve(r: api.RedemptionDto) {
    await act.run(async () => {
      const plan = await chain.buildRedeem(policy, number, r.amount, r.staffPkh, r.voucherCode ?? undefined);
      const unsignedTx = await wallet.signPartial(plan.unsignedTxHex);
      await http.signRedemption(r.id, { unsignedTx });
      setWatching(r.id);
      await open.reload();
    });
  }

  async function decline(r: api.RedemptionDto) {
    await act.run(async () => {
      await http.cancelRedemption(r.id);
      await open.reload();
    });
  }

  if (left === 0) return <p className="small muted">No vouchers left on this ticket.</p>;
  return (
    <div className="stack">
      <Notice kind="error">{act.error}</Notice>
      <Notice kind="ok">{doneMsg}</Notice>
      {asking ? (
        <div className="stack">
          <div className="scan-result yellow">
            {nameOf(asking.staffPkh)} wants to redeem {asking.amount} {asking.voucherCode ? `× ${labelOf(asking.voucherCode)}` : "voucher(s)"}
          </div>
          <div className="row">
            <button className="btn primary" disabled={act.busy} onClick={() => void approve(asking)}>
              Approve
            </button>
            <button className="btn" disabled={act.busy} onClick={() => void decline(asking)}>
              Decline
            </button>
          </div>
        </div>
      ) : inFlight ? (
        <div className="scan-result yellow">Approved. The staff is confirming…</div>
      ) : showing ? (
        <>
          <TicketQr
            policy={policy}
            number={number}
            wrap={(qr) => api.redeemCode(amount, qr, selected?.code)}
            hint={`Let the staff scan it to redeem ${amount} ${selected ? `× ${labelOf(selected.code)}` : "voucher(s)"}.`}
          />
          <button className="btn" onClick={() => setShowing(false)}>
            Back
          </button>
        </>
      ) : (
        <>
          {vouchers.length > 1 && (
            <label>
              Voucher type
              <select value={selected?.code ?? ""} onChange={(ev) => setSelectedCode(ev.target.value)}>
                {vouchers.map((v) => (
                  <option key={v.code} value={v.code}>
                    {api.decodeVoucherLabel(v.code)} ({v.amount} left)
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            {selected ? `${labelOf(selected.code)} to redeem (${maxForType} left)` : `Vouchers to redeem (${left} left)`}
            <input type="number" min={1} max={maxForType} value={amount} onChange={(ev) => setAmount(Number(ev.target.value))} />
          </label>
          <button
            className="btn mustard"
            disabled={amount < 1 || amount > maxForType}
            onClick={() => {
              setDoneMsg(null);
              setShowing(true);
            }}
          >
            Show code to the staff
          </button>
        </>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin skeleton={<TicketSkeleton />}>
      <TicketDetail />
    </RequireLogin>
  );
}
