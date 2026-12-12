import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  return {
    // The photos under /api/events are public; the rest of the API and the portals are not for search.
    rules: {
      userAgent: "*",
      allow: ["/", "/api/events/"],
      disallow: ["/api/", "/me/", "/organizer", "/staff", "/admin", "/invite/", "/login"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
