// Public identity of the site, for search engines and link previews.
import type { Metadata } from "next";

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? (process.env.RENDER_EXTERNAL_URL || "http://localhost:3000");
export const SITE_NAME = "Carrot";
export const TAGLINE = "Events that pay the whole crew";
export const DESCRIPTION =
  "Create events and sell tickets on Cardano. Sales wait in an escrow and the staff and the organizer are paid automatically.";

const SHARE_IMAGE = { url: "/brand/carrot-compartir.png", width: 1200, height: 630, alt: "Carrot, built on Cardano" };

/** What the browser tab says. */
export const tabTitle = (title: string) => `${title} · ${SITE_NAME}`;

/** Title, description, canonical URL and large link preview of a public page. */
export function pageMetadata(p: { title?: string; description: string; path: string; image?: boolean }): Metadata {
  const shareTitle = p.title ?? `${SITE_NAME} · ${TAGLINE}`;
  return {
    title: p.title ? tabTitle(p.title) : SITE_NAME,
    description: p.description,
    alternates: { canonical: p.path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "en_US",
      url: p.path,
      title: shareTitle,
      description: p.description,
      // Pages with their own opengraph-image file leave it out.
      ...(p.image === false ? {} : { images: [SHARE_IMAGE] }),
    },
    twitter: { card: "summary_large_image", title: shareTitle, description: p.description },
  };
}
