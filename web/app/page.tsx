"use client";
import Link from "next/link";
import { EventCard } from "@/components/event-card";
import { Hero } from "@/components/hero";
import { EventCardsSkeleton } from "@/components/skeletons";
import { filterEvents, NO_FILTER } from "@/lib/event-filter";
import { useLoad } from "@/lib/hooks";
import { knownEvents } from "@/lib/known-events";
import { eventsData } from "@/lib/page-data";

/** The home tells what Carrot is; the full list lives in /events. */
export default function Home() {
  const { data, loading } = useLoad(eventsData(), [], { first: knownEvents });
  const next = filterEvents(data ?? [], NO_FILTER, Date.now()).slice(0, 3);
  return (
    <>
      <Hero />
      {loading && !data && <EventCardsSkeleton />}
      {next.length > 0 && (
        <section aria-labelledby="next">
          <div className="row between" style={{ marginBottom: 20 }}>
            <h2 id="next" style={{ margin: 0 }}>
              Next events
            </h2>
            <Link className="btn small" href="/events">
              See all events
            </Link>
          </div>
          <div className="grid">
            {next.map((e) => (
              <EventCard key={e.eventPolicy} event={e} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}
