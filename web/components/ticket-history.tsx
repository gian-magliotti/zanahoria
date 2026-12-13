"use client";
// What the person did with their tickets, newest first.
import Link from "next/link";
import { useState } from "react";
import type { api } from "zanahoria-shared";
import { explorerUrl } from "@/lib/explorer";
import { day, short } from "@/lib/format";
import { Icon, type IconName } from "./icons";

const ACTIONS: Record<api.TicketAction, { label: string; icon: IconName }> = {
  bought: { label: "Bought", icon: "ticket" },
  listed: { label: "Put up for resale", icon: "resale" },
  unlisted: { label: "Taken off resale", icon: "close" },
  resold: { label: "Resold", icon: "check" },
  withdrawn: { label: "Moved to your wallet", icon: "wallet" },
  refunded: { label: "Refund claimed", icon: "check" },
  burned: { label: "Burned", icon: "close" },
};
const FIRST = 6;

export function TicketHistory({ entries, current }: { entries: api.HistoryEntryDto[]; current: api.TicketDto[] }) {
  const [all, setAll] = useState(false);
  const held = new Set(current.map((t) => `${t.eventPolicy}#${t.number}`));
  return (
    <>
      <ul className="history-list">
        {(all ? entries : entries.slice(0, FIRST)).map((h) => {
          const { label, icon } = ACTIONS[h.action];
          // A ticket that is no longer theirs has no page to open: go to the event.
          const href = held.has(`${h.eventPolicy}#${h.number}`) ? `/me/tickets/${h.eventPolicy}/${h.number}` : `/events/${h.eventPolicy}`;
          const tx = explorerUrl("transaction", h.txHash);
          return (
            <li key={`${h.eventPolicy}-${h.number}-${h.txHash}`}>
              <Link href={href}>
                <span className="history-thumb">
                  {h.ticketImageUrl && <img src={h.ticketImageUrl} alt="" loading="lazy" />}
                  <span className={`mark ${h.action}`}>
                    <Icon name={icon} size={14} />
                  </span>
                </span>
                <strong>
                  {h.eventName ?? short(h.eventPolicy)} #{h.number}
                </strong>
                <span className="what">{label}</span>
                <time dateTime={h.updatedAt}>{day(Date.parse(h.updatedAt))}</time>
              </Link>
              {tx && (
                <a className="history-tx" href={tx} target="_blank" rel="noreferrer" aria-label={`${label}: view on Cardanoscan`} title="View on Cardanoscan">
                  ↗
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {!all && entries.length > FIRST && (
        <button type="button" className="btn" style={{ justifySelf: "start" }} onClick={() => setAll(true)}>
          Show all {entries.length}
        </button>
      )}
    </>
  );
}
