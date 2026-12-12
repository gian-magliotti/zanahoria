// Public event data for server-rendered metadata (link previews, sitemap).
// Never throws: without the API the page still renders, with generic metadata.
import type { api } from "zanahoria-shared";
import { SITE_URL } from "./site";

const BACKEND = process.env.BACKEND_URL ?? "http://localhost:4000";

async function get<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(`${BACKEND}/api${path}`, { next: { revalidate: 60 }, signal: AbortSignal.timeout(4_000) });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

export const fetchEvent = (policy: string) =>
  /^[0-9a-f]{56}$/.test(policy) ? get<api.EventDto>(`/events/${policy}`) : Promise.resolve(null);
export const fetchEvents = async () => (await get<api.EventDto[]>("/events")) ?? [];

/** Event date for people and bots anywhere: the server can't know their time zone. */
export const utcDate = (ms: number) =>
  `${new Date(ms).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC`;

/** One-line summary for search results and link previews. */
export function eventSummary(e: api.EventDto): string {
  const when = [e.eventDate ? utcDate(e.eventDate) : null, e.location].filter(Boolean).join(" · ");
  const about = e.description?.replace(/\s+/g, " ").trim();
  const text = [when, about].filter(Boolean).join(". ") || "Get your ticket on Carrot.";
  return text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text;
}

/** schema.org Event, safe to inline in a <script>. */
export function eventJsonLd(e: api.EventDto): string {
  const url = `${SITE_URL}/events/${e.eventPolicy}`;
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "Event",
    name: e.name,
    url,
    description: e.description ?? undefined,
    startDate: e.eventDate ? new Date(e.eventDate).toISOString() : undefined,
    eventStatus: `https://schema.org/${e.status === "Cancelled" ? "EventCancelled" : "EventScheduled"}`,
    location: e.location ? { "@type": "Place", name: e.location, address: e.location } : undefined,
    image: [e.imageUrl ? new URL(e.imageUrl, SITE_URL).href : `${url}/opengraph-image`],
  }).replace(/</g, "\\u003c");
}
