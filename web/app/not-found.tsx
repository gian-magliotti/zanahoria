import Link from "next/link";
import { tabTitle } from "@/lib/site";

export const metadata = { title: tabTitle("Page not found") };

export default function NotFound() {
  return (
    <div className="card stack" style={{ maxWidth: 520, margin: "40px auto" }}>
      <h1 className="h3" style={{ margin: 0 }}>This page doesn&apos;t exist</h1>
      <p style={{ margin: 0 }}>The link may be old or incomplete.</p>
      <Link className="btn primary" href="/events">
        See events
      </Link>
    </div>
  );
}
