import type { api } from "zanahoria-shared";
import Link from "next/link";
import { ada, date } from "@/lib/format";
import { EventArt } from "./art";
import { Progress, StatusBadge } from "./ui";

export function EventCard({ event, href, cta, heading: Heading = "h3" }: { event: api.EventDto; href?: string; cta?: string; heading?: "h2" | "h3" }) {
  return (
    <Link href={href ?? `/events/${event.eventPolicy}`} className="card event-card">
      <div className="art">
        {event.imageUrl ? (
          <picture>
            {/* On a phone the card is a row: the square picture fits it without cutting the name drawn on the cover. */}
            {event.ticketImageUrl && <source media="(max-width: 640px)" srcSet={event.ticketImageUrl} />}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={event.imageUrl} alt={`Cover of ${event.name}`} className="event-photo" />
          </picture>
        ) : (
          <EventArt seed={event.eventPolicy} />
        )}
      </div>
      <div className="body">
        <div className="row between">
          <StatusBadge status={event.status} />
          <strong>{ada(event.ticketPrice)}</strong>
        </div>
        <Heading className="h3" style={{ margin: 0 }}>
          {event.name}
        </Heading>
        <span className="small muted">
          {date(event.eventDate)}
          {event.location ? ` · ${event.location}` : ""}
        </span>
        {event.maxTickets !== null && (
          <>
            <Progress label="Tickets sold" value={event.soldCount ?? 0} max={event.maxTickets} />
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
