// Server half of the event page: what search engines and link previews read.
import type { Metadata } from "next";
import { eventJsonLd, eventSummary, fetchEvent } from "@/lib/server-events";
import { DESCRIPTION, pageMetadata } from "@/lib/site";
import { EventView } from "./event-view";

type Props = { params: Promise<{ policy: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { policy } = await params;
  const e = await fetchEvent(policy);
  return pageMetadata({
    title: e?.name ?? "Event",
    description: e ? eventSummary(e) : DESCRIPTION,
    path: `/events/${policy}`,
    image: false,
  });
}

export default async function Page({ params }: Props) {
  const e = await fetchEvent((await params).policy);
  return (
    <>
      {e && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: eventJsonLd(e) }} />}
      <EventView />
    </>
  );
}
