// The ticket from the identity board (docs/identidad.jpeg): die-cut vermilion paper,
// a diagonal band of shapes, a perforated stub and a rubber stamp.
import Link from "next/link";
import type { ReactNode } from "react";
import { usePictureColors } from "@/lib/hooks";

interface Props {
  name: string;
  when: string;
  where?: string | null;
  number: number;
  /** The event's square picture. Without it the ticket uses the shapes of the board. */
  image?: string | null;
  badges?: ReactNode;
  /** Text of the rubber stamp. */
  stamp?: string;
  /** No longer opens the door. */
  faded?: boolean;
  /** Makes the whole ticket a link; otherwise its name is the page title. */
  href?: string;
}

export function TicketPass({ name, when, where, number, image, badges, stamp = image ? undefined : "Staff revenue-split", faded = false, href }: Props) {
  const picture = usePictureColors();
  const Name = href ? "h3" : "h1";
  const paper = (
    <div className="pass-paper">
      {image ? (
        <div className="pass-picture">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image} alt="" {...picture.img} />
          <span className="pass-stub-no" aria-hidden="true">
            #{String(number).padStart(4, "0")}
          </span>
          <i className="pass-holes" />
        </div>
      ) : (
        <PassArt />
      )}
      <div className="pass-body">
        <Name className="pass-name">{name}</Name>
        <span className="pass-number">Event pass #{String(number).padStart(4, "0")}</span>
        <span className="pass-meta">
          <span>{when}</span>
          {where && <span>{where}</span>}
        </span>
        {badges && <div className="pass-badges">{badges}</div>}
      </div>
      {stamp && <span className="pass-stamp">{stamp}</span>}
    </div>
  );
  const className = `pass${faded ? " faded" : ""}${image ? " with-picture" : ""}`;
  return href ? (
    <Link href={href} className={className} style={picture.style}>
      {paper}
    </Link>
  ) : (
    <div className={className} style={picture.style}>
      {paper}
    </div>
  );
}

function PassArt() {
  return (
    <div className="pass-art" aria-hidden="true">
      <div className="pass-band">
        <svg viewBox="0 0 200 180" preserveAspectRatio="xMaxYMax slice">
          <path d="M30 180 104 76 176 180Z" fill="#e3a814" />
          <g transform="translate(148 18)">
            <path d="M0 0H17V17H0Z" fill="#f6f3eb" />
            <path d="M0 0H17A17 17 0 0 1 0 17Z" fill="#e84a27" />
            <path d="M34 0V17H17Z" fill="#f6f3eb" />
            <circle cx="25.5" cy="25.5" r="8.5" fill="#f6f3eb" />
            <path d="M0 34A17 17 0 0 1 17 17V34Z" fill="#f6f3eb" />
            <path d="M17 51 34 34V51Z" fill="#e84a27" />
            <path d="M0 34H17L0 51Z" fill="#e3a814" />
          </g>
        </svg>
      </div>
      <i className="pass-flag" />
      <i className="pass-moon" />
      <i className="pass-wheel" />
      <i className="pass-holes" />
    </div>
  );
}
