"use client";
import { EventCard } from "@/components/event-card";
import { Hero } from "@/components/hero";
import { Loading, Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { useLoad } from "@/lib/hooks";

export default function Home() {
  const { data, error, loading } = useLoad(() => http.events(), [], { pollMs: 15_000 });
  return (
    <>
      <Hero />
      <div className="row between">
        <h2>Upcoming events</h2>
      </div>
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <Loading what="Loading events" />
      ) : data && data.length > 0 ? (
        <div className="grid">
          {data.map((e) => (
            <EventCard key={e.eventPolicy} event={e} />
          ))}
        </div>
      ) : (
        !error && <p className="muted">No events yet. Organizers can create one from “Organize”.</p>
      )}
    </>
  );
}
