import type { api } from "zanahoria-shared";
import Link from "next/link";
import { ada, date } from "@/lib/format";
import { EventArt } from "./art";
import { Progress, StatusBadge } from "./ui";

export function EventCard({ event, href, cta }: { event: api.EventDto; href?: string; cta?: string }) {
  return (
    <Link href={href ?? `/events/${event.eventPolicy}`} className="card event-card">
      <div className="art">
        {event.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={event.imageUrl} alt="" className="event-photo" />
        ) : (
          <EventArt seed={event.eventPolicy} />
        )}
      </div>
      <div className="body">
        <div className="row between">
          <StatusBadge status={event.status} />
          <strong>{ada(event.ticketPrice)}</strong>
        </div>
        <h3 style={{ margin: 0 }}>{event.name}</h3>
        <span className="small muted">
          {date(event.eventDate)}
          {event.location ? ` · ${event.location}` : ""}
        </span>
        {event.maxTickets !== null && (
          <>
            <Progress value={event.soldCount ?? 0} max={event.maxTickets} />
            <span className="small">
              {event.soldCount} / {event.maxTickets} sold
            </span>
          </>
        )}
        {cta && <span className="btn mustard block" style={{ marginTop: 6 }}>{cta}</span>}
      </div>
    </Link>
  );
}
