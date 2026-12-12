"use client";
import { EventCard } from "@/components/event-card";
import { RequireLogin } from "@/components/require-login";
import { Loading, Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { useLoad } from "@/lib/hooks";

function StaffHome() {
  const { data, error, loading } = useLoad(() => http.myEvents(), []);
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div>
        <h1 style={{ margin: 0 }}>Scan tickets</h1>
        <p className="muted" style={{ margin: "6px 0 0" }}>Pick the event you are working at to open the scanner.</p>
      </div>
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <Loading />
      ) : data?.staffing.length ? (
        <div className="grid">
          {data.staffing.map((e) => (
            <EventCard key={e.eventPolicy} event={e} href={`/staff/${e.eventPolicy}`} cta="Open scanner →" />
          ))}
        </div>
      ) : (
        <p className="muted">This wallet is not on the staff of any event.</p>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin why="Staff sign in with the wallet the organizer registered.">
      <StaffHome />
    </RequireLogin>
  );
}
