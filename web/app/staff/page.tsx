"use client";
import { RequireLogin } from "@/components/require-login";
import { StaffBadge } from "@/components/staff-badge";
import { PageSkeleton } from "@/components/skeletons";
import { Notice } from "@/components/ui";
import { date } from "@/lib/format";
import { useLoad } from "@/lib/hooks";
import { myEventsData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

function StaffHome() {
  const { user } = useWallet();
  const { data, error, loading } = useLoad(myEventsData(user!.walletPkh), []);
  return (
    <div className="stack" style={{ gap: 24 }}>
      <div>
        <h1 style={{ margin: 0 }}>Scan tickets</h1>
        <p className="muted" style={{ margin: "6px 0 0" }}>Pick the event you are working at to open the scanner.</p>
      </div>
      <Notice kind="error">{error}</Notice>
      {loading && !data ? (
        <PageSkeleton what="your events" />
      ) : data?.staffing.length ? (
        <div className="lanyards">
          {data.staffing.map((e) => {
            const mine = e.staff.find((s) => s.pkh === user?.walletPkh);
            return (
              <StaffBadge
                key={e.eventPolicy}
                eventPolicy={e.eventPolicy}
                event={e.name}
                name={mine?.displayName}
                when={date(e.eventDate)}
                image={e.imageUrl ?? e.ticketImageUrl}
                href={`/staff/${e.eventPolicy}`}
              />
            );
          })}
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
