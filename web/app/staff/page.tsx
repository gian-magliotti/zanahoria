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
      <h1 style={{ margin: 0 }}>Staff</h1>
      <p>Your wallet is your credential: with it you scan tickets at the door and confirm vouchers at the bar.</p>
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <Loading />
      ) : data?.staffing.length ? (
        <div className="grid">
          {data.staffing.map((e) => (
            <EventCard key={e.eventPolicy} event={e} href={`/staff/${e.eventPolicy}`} />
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
