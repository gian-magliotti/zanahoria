"use client";
import Link from "next/link";
import { EventCard } from "@/components/event-card";
import { RequireLogin } from "@/components/require-login";
import { Loading, Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { useLoad } from "@/lib/hooks";

function Organizer() {
  const { data, error, loading } = useLoad(() => http.myEvents(), []);
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div className="row between">
        <h1 style={{ margin: 0 }}>Your events</h1>
        <Link className="btn primary" href="/organizer/new">
          + New event
        </Link>
      </div>
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <Loading />
      ) : data?.organizing.length ? (
        <div className="grid">
          {data.organizing.map((e) => (
            <EventCard heading="h2" key={e.eventPolicy} event={e} href={`/organizer/${e.eventPolicy}`} />
          ))}
        </div>
      ) : (
        <p className="muted">You have not created events with this wallet yet.</p>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin why="Events are owned by the organizer's wallet.">
      <Organizer />
    </RequireLogin>
  );
}
