"use client";
// Last resort: a page that breaks shows this instead of a blank screen.
import Link from "next/link";
import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <div className="card stack" style={{ maxWidth: 520, margin: "40px auto" }}>
      <h1 className="h3" style={{ margin: 0 }}>This page stopped working</h1>
      <p style={{ margin: 0 }}>Try again. If it keeps happening, reload the page or go back to the events.</p>
      <div className="row">
        <button className="btn primary" type="button" onClick={reset}>
          Try again
        </button>
        <Link className="btn" href="/events">
          See events
        </Link>
      </div>
    </div>
  );
}
