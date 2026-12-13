"use client";
import { api } from "zanahoria-shared";
import Link from "next/link";
import { RequireLogin } from "@/components/require-login";
import { SoldNotice } from "@/components/sold-notice";
import { TicketHistory } from "@/components/ticket-history";
import { TicketPass } from "@/components/ticket-pass";
import { TicketsSkeleton } from "@/components/skeletons";
import { Notice, StatusBadge } from "@/components/ui";
import { ada, date, short } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { myTicketsData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

const Title = () => (
  <div>
    <h1 style={{ marginBottom: 8 }}>My tickets</h1>
    <p className="muted" style={{ margin: 0 }}>Tap a ticket to show its entry QR, use vouchers or resell it.</p>
  </div>
);

const Loading = () => (
  <div className="stack" style={{ gap: 32 }}>
    <Title />
    <section className="stack">
      <h2 className="board-title">
        <span>Upcoming</span>
      </h2>
      <TicketsSkeleton />
    </section>
  </div>
);

function Pass({ ticket: t }: { ticket: api.TicketDto }) {
  return (
    <TicketPass
      eventPolicy={t.eventPolicy}
      href={`/me/tickets/${t.eventPolicy}/${t.number}`}
      name={t.eventName ?? `Event ${short(t.eventPolicy)}`}
      when={date(t.resaleClose)}
      number={t.number}
      image={t.ticketImageUrl}
      faded={t.location !== "contract" || t.eventStatus !== "OnSale"}
      status={t.eventStatus}
      stamp={t.refundable ? "Claim your refund" : t.location === "wallet" ? (t.eventStatus === "Cancelled" ? "Refunded" : "Souvenir") : undefined}
      badges={
        <>
          <StatusBadge status={t.eventStatus} />
          {t.voucherTypes.length > 0
            ? t.voucherTypes.map((v) => (
                <span key={v.code} className="badge">
                  {v.amount} × {api.decodeVoucherLabel(v.code)}
                </span>
              ))
            : t.vouchers > 0 && (
                <span className="badge">
                  {t.vouchers} voucher{t.vouchers === 1 ? "" : "s"}
                </span>
              )}
          {t.listed !== null && <span className="badge">Listed {ada(t.listed)}</span>}
        </>
      }
    />
  );
}

function MyTickets() {
  const { user } = useWallet();
  // Cardano takes a moment: a ticket bought just now appears by itself.
  const { data, error, loading } = useLoad(myTicketsData(user!.walletPkh), [], { pollMs: 30_000 });
  if (loading && !data) return <Loading />;
  const upcoming = data?.current.filter((t) => t.eventStatus === "OnSale") ?? [];
  const past = data?.current.filter((t) => t.eventStatus !== "OnSale") ?? [];
  return (
    <div className="stack" style={{ gap: 32 }}>
      <Title />
      <Notice kind="error">{error}</Notice>
      {data && <SoldNotice history={data.history} />}
      {data?.current.some((t) => t.refundable) && (
        <Notice kind="warn">
          An event you have a ticket for was cancelled. Open the ticket to claim your refund
          {data.current.some((t) => t.refundable && t.listed !== null) ? ", and unlist it if it is for sale" : ""}.
        </Notice>
      )}
      <section className="stack">
        <h2 className="board-title">
          <span>Upcoming</span>
        </h2>
        {upcoming.length ? (
          <div className="tickets-grid">
            {upcoming.map((t) => (
              <Pass key={`${t.eventPolicy}-${t.number}`} ticket={t} />
            ))}
          </div>
        ) : (
          <div className="card stack" style={{ justifyItems: "start" }}>
            <strong>{past.length ? "No upcoming tickets." : "No tickets yet."}</strong>
            <span className="muted small">When you buy one, it shows up here.</span>
            <Link className="btn primary" href="/events">
              Browse events
            </Link>
          </div>
        )}
      </section>
      {past.length > 0 && (
        <section className="stack">
          <h2 className="board-title">
            <span>Past and cancelled</span>
          </h2>
          <div className="tickets-grid past">
            {past.map((t) => (
              <Pass key={`${t.eventPolicy}-${t.number}`} ticket={t} />
            ))}
          </div>
        </section>
      )}
      {data?.history.length ? (
        <section className="stack">
          <h2 className="board-title">
            <span>History</span>
          </h2>
          <TicketHistory entries={data.history} current={data.current} />
        </section>
      ) : null}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin skeleton={<Loading />}>
      <MyTickets />
    </RequireLogin>
  );
}
