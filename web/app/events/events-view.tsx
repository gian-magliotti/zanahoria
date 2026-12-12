"use client";
import type { api } from "zanahoria-shared";
import Link from "next/link";
import { useState } from "react";
import { EventArt } from "@/components/art";
import { EventCard } from "@/components/event-card";
import { Icon } from "@/components/icons";
import { Loading, Notice, Progress } from "@/components/ui";
import { http } from "@/lib/api";
import { type EventFilter, filterEvents, NO_FILTER, type Sort, ticketsLeft, type When } from "@/lib/event-filter";
import { ada, date } from "@/lib/format";
import { useLoad } from "@/lib/hooks";

const WHEN: { id: When; label: string }[] = [
  { id: "any", label: "Any date" },
  { id: "week", label: "Next 7 days" },
  { id: "month", label: "Next 30 days" },
];

export function EventsView() {
  const { data, error, loading } = useLoad(() => http.events(), [], { pollMs: 15_000 });
  const [filter, setFilter] = useState<EventFilter>(NO_FILTER);
  const set = (patch: Partial<EventFilter>) => setFilter((f) => ({ ...f, ...patch }));
  const { upcoming, past } = filterEvents(data ?? [], filter, Date.now());
  const filtered = filter.text.trim() !== "" || filter.when !== "any" || filter.available;
  // The next event gets the big card while nobody is searching.
  const next = !filtered && filter.sort === "date" ? upcoming[0] : undefined;
  const rest = next ? upcoming.slice(1) : upcoming;

  return (
    <div className="events-page">
      <header className="events-head">
        <h1>Events</h1>
        <Link className="btn mustard" href="/organizer/new">
          Create an event
        </Link>
      </header>

      <form className="events-filter" role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="events-search">
          <span className="sr-only">Search events</span>
          <Icon name="search" />
          <input type="search" value={filter.text} onChange={(e) => set({ text: e.target.value })} placeholder="Search by name or city" />
        </label>
        <div className="choices" role="radiogroup" aria-label="Date">
          {WHEN.map((w) => (
            <label key={w.id}>
              <input type="radio" name="when" checked={filter.when === w.id} onChange={() => set({ when: w.id })} />
              <span>{w.label}</span>
            </label>
          ))}
        </div>
        <label className="check">
          <input type="checkbox" checked={filter.available} onChange={(e) => set({ available: e.target.checked })} />
          Tickets left
        </label>
        <label className="events-sort">
          <span className="sr-only">Order</span>
          <select value={filter.sort} onChange={(e) => set({ sort: e.target.value as Sort })}>
            <option value="date">Soonest first</option>
            <option value="price">Cheapest first</option>
          </select>
        </label>
      </form>

      <Notice kind="error">{error}</Notice>
      {loading && !data ? <Loading what="Loading events" /> : null}

      {next && <NextEvent event={next} />}

      {rest.length > 0 && (
        <section aria-labelledby="upcoming">
          <h2 id="upcoming" className="board-title">
            <span>{filtered ? `${rest.length} found` : next ? "Coming up" : "Upcoming"}</span>
          </h2>
          <div className="grid">
            {rest.map((e) => (
              <EventCard key={e.eventPolicy} event={e} />
            ))}
          </div>
        </section>
      )}

      {data && upcoming.length === 0 && (
        <div className="card stack events-empty">
          <h2 className="h3">{filtered ? "Nothing matches your search" : "No events on sale right now"}</h2>
          {filtered ? (
            <button className="btn" onClick={() => setFilter(NO_FILTER)}>
              Clear filters
            </button>
          ) : (
            <p>Be the first: create yours in a few minutes.</p>
          )}
        </div>
      )}

      {past.length > 0 && (
        <details className="events-past">
          <summary>
            Past and cancelled events ({past.length}) <Icon name="down" />
          </summary>
          <div className="grid">
            {past.map((e) => (
              <EventCard key={e.eventPolicy} event={e} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function NextEvent({ event: e }: { event: api.EventDto }) {
  const left = ticketsLeft(e);
  const when = e.eventDate === null ? null : new Date(e.eventDate);
  return (
    <Link href={`/events/${e.eventPolicy}`} className="next-event">
      <div className="next-art">
        {e.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={e.imageUrl} alt={`Cover of ${e.name}`} className="event-photo" />
        ) : (
          <EventArt seed={e.eventPolicy} />
        )}
      </div>
      <div className="next-body">
        <span className="badge OnSale">Next event</span>
        <div className="next-title">
          {when && (
            <span className="date-tile" aria-hidden="true">
              <span>{when.toLocaleString("en-US", { month: "short" })}</span>
              <strong>{when.getDate()}</strong>
            </span>
          )}
          <div>
            <h2>{e.name}</h2>
            <p className="next-meta">
              {date(e.eventDate)}
              {e.location ? ` · ${e.location}` : ""}
            </p>
          </div>
        </div>
        {e.description && <p className="next-about">{e.description}</p>}
        {left !== null && e.maxTickets !== null && (
          <div className="next-left">
            <Progress label="Tickets sold" value={e.soldCount ?? 0} max={e.maxTickets} />
            <span>{left > 0 ? `${left} tickets left` : "Sold out"}</span>
          </div>
        )}
        <div className="next-foot">
          <strong className="price">{ada(e.ticketPrice)}</strong>
          <span className="btn primary">{left === 0 ? "See event" : "Get a ticket"}</span>
        </div>
      </div>
    </Link>
  );
}
