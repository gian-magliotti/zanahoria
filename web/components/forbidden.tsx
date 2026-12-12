// One 403 page for every portal: what is blocked, why, and where to go instead.
import Link from "next/link";

export function Forbidden({ why, href = "/events", back = "Back to events" }: { why: string; href?: string; back?: string }) {
  return (
    <section className="status-page card" aria-labelledby="status-title">
      <div className="status-code" aria-hidden="true">
        403
      </div>
      <div className="status-body stack">
        <h1 id="status-title">This door isn&apos;t yours</h1>
        <p>{why}</p>
        <p className="small muted">Signed in with another account? Sign out from the menu at the top and use the right one.</p>
        <div>
          <Link className="btn primary" href={href}>
            {back}
          </Link>
        </div>
      </div>
    </section>
  );
}
