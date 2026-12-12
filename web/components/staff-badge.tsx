"use client";
// Staff credential on a lanyard, from the identity board. Opens the scanner of its event.
import Link from "next/link";
import { usePictureColors } from "@/lib/hooks";

interface Props {
  event: string;
  name?: string | null;
  when: string;
  /** The event's cover. Without it the credential uses the stripes of the board. */
  image?: string | null;
  href: string;
}

export function StaffBadge({ event, name, when, image, href }: Props) {
  const picture = usePictureColors();
  return (
    <Link href={href} className={`lanyard${image ? " with-picture" : ""}`} style={picture.style}>
      <svg className="lanyard-strap" viewBox="0 0 120 84" aria-hidden="true">
        <g stroke="var(--line)" strokeWidth="3" strokeLinejoin="round">
          <path d="M22 -4H42L64 48H50Z" className="strap-event" />
          <path d="M98 -4H78L54 48H70Z" fill="#1a369c" />
          <rect x="48" y="42" width="24" height="30" fill="#fffdf7" />
          <circle cx="60" cy="54" r="4" fill="none" />
          <rect x="40" y="68" width="40" height="10" rx="5" fill="#fffdf7" />
        </g>
      </svg>
      <div className="credential">
        <div className="credential-top">
          {image ? (
            <img src={image} alt="" {...picture.img} />
          ) : (
            <svg viewBox="0 0 260 190" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
              <rect width="260" height="190" fill="#e84a27" />
              <path d="M190 -10H270V30L60 200H-20V160Z" fill="#1a369c" />
              <path d="M270 30V110L170 200H60Z" fill="#e3a814" />
              <path d="M270 110V200H170Z" fill="#1a1a1a" />
            </svg>
          )}
        </div>
        <div className="credential-body">
          <h2 className="h3">{event}</h2>
          {name && <span>{name}</span>}
          <span className="muted">{when}</span>
          <span className="btn small mustard">Open scanner</span>
        </div>
      </div>
    </Link>
  );
}
