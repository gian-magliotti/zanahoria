import { pageMetadata } from "@/lib/site";
import { EventsView } from "./events-view";

export const metadata = pageMetadata({
  title: "Events",
  description: "Find an event and get your ticket on Cardano. Search by name or city, see prices and how many tickets are left.",
  path: "/events",
});

export default function Page() {
  return <EventsView />;
}
