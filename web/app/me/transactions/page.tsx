"use client";
import type { api } from "zanahoria-shared";
import { Icon, type IconName } from "@/components/icons";
import { RequireLogin } from "@/components/require-login";
import { ListSkeleton } from "@/components/skeletons";
import { Notice } from "@/components/ui";
import { explorerUrl } from "@/lib/explorer";
import { ada, date, short } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { myTransactionsData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

/** `mark` picks the color of the stamp: money in is green, a purchase mustard… */
const KINDS: Record<api.TransactionKind, { label: string; icon: IconName; mark: string }> = {
  bought: { label: "Bought a ticket", icon: "ticket", mark: "bought" },
  bought_resale: { label: "Bought a resold ticket", icon: "resale", mark: "bought" },
  listed: { label: "Put a ticket up for resale", icon: "resale", mark: "listed" },
  unlisted: { label: "Took a ticket off resale", icon: "close", mark: "" },
  resold: { label: "Resold a ticket", icon: "check", mark: "resold" },
  withdrawn: { label: "Moved a ticket to your wallet", icon: "wallet", mark: "" },
  burned: { label: "Burned a ticket", icon: "close", mark: "burned" },
  refunded: { label: "Got a refund", icon: "check", mark: "resold" },
  vouchers: { label: "Vouchers redeemed", icon: "star", mark: "bought" },
  event_created: { label: "Created an event", icon: "star", mark: "listed" },
  event_cancelled: { label: "Cancelled the event", icon: "close", mark: "burned" },
  event_changed: { label: "Changed the event", icon: "pin", mark: "" },
  payout_started: { label: "Started the payout", icon: "clock", mark: "listed" },
  lots_closed: { label: "Closed the ticket sale", icon: "close", mark: "" },
  paid: { label: "Event payout", icon: "check", mark: "resold" },
  fee: { label: "Your fee from a sale", icon: "check", mark: "resold" },
};

function Amount({ net }: { net: string | null }) {
  if (net === null || net === "0") return null;
  const out = net.startsWith("-");
  return (
    <strong className={`tx-amount ${out ? "out" : "in"}`}>
      {out ? "−" : "+"}
      {ada(out ? net.slice(1) : net)}
    </strong>
  );
}

const Title = () => (
  <div>
    <h1 style={{ marginBottom: 8 }}>My transactions</h1>
    <p className="muted" style={{ margin: 0 }}>What you did with Carrot, network fees included. Tap one to check it on Cardanoscan.</p>
  </div>
);

function MyTransactions() {
  const { user } = useWallet();
  const { data, error, loading } = useLoad(myTransactionsData(user!.walletPkh), [], { pollMs: 60_000 });
  const all = explorerUrl("address", user?.walletAddress);
  return (
    <div className="stack" style={{ gap: 24 }}>
      <Title />
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <ListSkeleton what="your transactions" />
      ) : data?.length ? (
        <ul className="history-list">
          {data.map((t) => {
            const { label, icon, mark } = KINDS[t.kind];
            const event = t.eventPolicy ? (t.eventName ?? `Event ${short(t.eventPolicy)}`) : null;
            const link = explorerUrl("transaction", t.txHash);
            const row = (
              <>
                <span className="history-thumb">
                  {t.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={t.imageUrl} alt="" loading="lazy" />
                  )}
                  <span className={`mark ${mark}`}>
                    <Icon name={icon} size={14} />
                  </span>
                </span>
                <strong>{label}</strong>
                <span className="what">
                  {[event && `${event}${t.tickets.map((n) => ` #${n}`).join("")}`, date(Date.parse(t.at))].filter(Boolean).join(" · ")}
                </span>
                <Amount net={t.net} />
              </>
            );
            return (
              <li key={t.txHash + t.kind}>
                {link ? (
                  <a href={link} target="_blank" rel="noreferrer">
                    {row}
                  </a>
                ) : (
                  <div className="history-row">{row}</div>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        data && <p className="muted">Nothing yet. What you buy, sell or create shows up here a minute later.</p>
      )}
      {all && (
        <a className="btn" style={{ justifySelf: "start" }} href={all} target="_blank" rel="noreferrer">
          See my whole wallet on Cardanoscan ↗
        </a>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin
      skeleton={
        <div className="stack" style={{ gap: 24 }}>
          <Title />
          <ListSkeleton what="your transactions" />
        </div>
      }
    >
      <MyTransactions />
    </RequireLogin>
  );
}
