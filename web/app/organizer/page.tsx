"use client";
import Link from "next/link";
import { EventCard } from "@/components/event-card";
import { RequireLogin } from "@/components/require-login";
import { EventCardsSkeleton } from "@/components/skeletons";
import { Notice } from "@/components/ui";
import { useLoad } from "@/lib/hooks";
import { myEventsData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";

function Organizer() {
  const { user } = useWallet();
  const { data, error, loading } = useLoad(myEventsData(user!.walletPkh), []);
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
        <EventCardsSkeleton />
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
