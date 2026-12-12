"use client";
import Link from "next/link";
import { RequireLogin } from "@/components/require-login";
import { Loading, Notice, StatusBadge } from "@/components/ui";
import { http } from "@/lib/api";
import { ada, date, short } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

function MyTickets() {
  const { data, error, loading } = useLoad(() => http.myTickets(), []);
  if (loading && !data) return <Loading what="Loading your tickets" />;
  return (
    <div className="stack" style={{ gap: 28 }}>
      <h1>My tickets</h1>
      <Notice kind="error">{error}</Notice>
      <section className="stack">
        <h2>Current</h2>
        {data?.current.length ? (
          <div className="grid">
            {data.current.map((t) => (
              <Link key={`${t.eventPolicy}-${t.number}`} href={`/me/tickets/${t.eventPolicy}/${t.number}`} className="ticket" style={{ textDecoration: "none" }}>
                <div className="main stack" style={{ gap: 6 }}>
                  <strong style={{ fontSize: "1.2rem", textTransform: "uppercase" }}>{t.eventName ?? `Event ${short(t.eventPolicy)}`}</strong>
                  <span className="small">
                    {t.vouchers} voucher(s) · {t.location === "wallet" ? "in your wallet" : "in the contract"}
                  </span>
                  <div className="row">
                    <StatusBadge status={t.eventStatus} />
                    {t.listed !== null && <span className="badge listed">Listed {ada(t.listed)}</span>}
                    {t.refundable && <span className="badge bad">Refund available</span>}
                  </div>
                </div>
                <div className="stub">#{t.number}</div>
              </Link>
            ))}
          </div>
        ) : (
          <p className="muted">
            No tickets yet. <Link href="/">Find an event</Link>.
          </p>
        )}
      </section>
      <section className="stack">
        <h2>History</h2>
        <p className="small muted">Every ticket you ever held, including resold, withdrawn and burned ones.</p>
        {data?.history.length ? (
          <table>
            <thead>
              <tr>
                <th>Event</th>
                <th>#</th>
                <th>Status</th>
                <th>Last change</th>
                <th>Tx</th>
              </tr>
            </thead>
            <tbody>
              {data.history.map((h) => (
                <tr key={`${h.eventPolicy}-${h.number}`}>
                  <td>{h.eventName ?? short(h.eventPolicy)}</td>
                  <td>{h.number}</td>
                  <td>
                    <StatusBadge status={h.status} />
                  </td>
                  <td>{date(Date.parse(h.updatedAt))}</td>
                  <td className="mono">{short(h.txHash)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted">Nothing yet.</p>
        )}
      </section>
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin why="Your tickets are tied to your wallet.">
      <MyTickets />
    </RequireLogin>
  );
}
