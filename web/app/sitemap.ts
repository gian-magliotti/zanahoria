import type { MetadataRoute } from "next";
import { fetchEvents } from "@/lib/server-events";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const pages = ["", "/events", "/how-it-works", "/terms", "/privacy"];
  const events = await fetchEvents();
  return [...pages, ...events.map((e) => `/events/${e.eventPolicy}`)].map((path) => ({ url: `${SITE_URL}${path}` }));
}
