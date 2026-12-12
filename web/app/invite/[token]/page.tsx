"use client";
// Staff invite link: the person signs in (Google or wallet) and accepts; their
// wallet then fills the staff row on the organizer's create-event form.
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { Loading, Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { useAction, useLoad } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

function TicketArt() {
  return (
    <svg width="132" height="90" viewBox="0 0 100 68" aria-hidden="true">
      <path d="M9 9 H91 V27 A7 7 0 0 0 91 41 V59 H9 V41 A7 7 0 0 0 9 27 Z" fill="#1a1a1a" transform="translate(5,5)" />
      <path d="M4 4 H86 V22 A7 7 0 0 0 86 36 V54 H4 V36 A7 7 0 0 0 4 22 Z" fill="#f6f3eb" stroke="#1a1a1a" strokeWidth="4" />
      <line x1="64" y1="8" x2="64" y2="50" stroke="#1a1a1a" strokeWidth="3" strokeDasharray="4 4" />
      <polygon points="16,24 48,24 22,50" fill="#e84a27" stroke="#1a1a1a" strokeWidth="4" strokeLinejoin="round" />
      <polygon points="28,9 38,22 24,22" fill="#2f8f5b" stroke="#1a1a1a" strokeWidth="3" strokeLinejoin="round" />
      <polygon points="42,9 46,22 34,22" fill="#1a369c" stroke="#1a1a1a" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="75" cy="29" r="6" fill="#e3a814" stroke="#1a1a1a" strokeWidth="3" />
    </svg>
  );
}

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { user, loading: sessionLoading } = useWallet();
  const { data: invite, error, loading, reload } = useLoad(() => http.invite(token), [token]);
  const act = useAction();
  const [copied, setCopied] = useState(false);
  const mine = !!invite && !!user && invite.inviterPkh === user.walletPkh;
  const by = invite?.inviterName ?? "An organizer";

  async function accept() {
    const ok = await act.run(() => http.acceptInvite(token));
    if (ok) await reload();
  }

  async function copy() {
    await navigator.clipboard.writeText(window.location.href);
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  let body: React.ReactNode = null;
  if (invite?.status === "expired") {
    body = <Notice kind="warn">This invite expired. Ask the organizer for a new one.</Notice>;
  } else if (invite?.status === "accepted") {
    body = (
      <div className="stack">
        <Notice kind="ok">Invite accepted.</Notice>
        <Link className="btn block" href="/staff">
          Go to Staff
        </Link>
      </div>
    );
  } else if (invite && sessionLoading) {
    body = <Loading what="Checking your session" />;
  } else if (mine) {
    body = (
      <div className="stack">
        <Notice kind="info">This is your invite link. Send it to the person you want on your staff.</Notice>
        <button className="btn block mustard" onClick={() => void copy()}>
          {copied ? "Link copied" : "Copy link"}
        </button>
        <Link className="btn block" href="/organizer/new">
          Back to my event
        </Link>
      </div>
    );
  } else if (invite && user) {
    body = (
      <div className="stack">
        <Notice kind="error">{act.error}</Notice>
        <button className="btn block blue" disabled={act.busy} onClick={() => void accept()}>
          {act.busy ? "Accepting…" : "Accept invite"}
        </button>
      </div>
    );
  } else if (invite) {
    body = (
      <Link className="btn block blue" href={`/login?next=${encodeURIComponent(`/invite/${token}`)}`}>
        Sign in to accept
      </Link>
    );
  }

  return (
    <div className="invite-page">
      <div className="card invite-card">
        <div className="invite-art">
          <TicketArt />
        </div>
        <div className="stack invite-body">
          <h2 style={{ margin: 0 }}>Staff invite</h2>
          <Notice kind="error">{error}</Notice>
          {loading && !invite ? (
            <Loading />
          ) : invite ? (
            <>
              <p style={{ margin: 0 }}>
                <strong>{by}</strong> invited you to work at their event{invite.role ? "" : "."}
                {invite.role && (
                  <>
                    {" "}
                    as <span className="invite-role">{invite.role}</span>
                  </>
                )}
              </p>
              {body}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
