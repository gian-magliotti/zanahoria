"use client";
// Staff invite link: the person signs in (Google or wallet) and accepts; their
// wallet then fills the staff row on the organizer's create-event form.
import Link from "next/link";
import { useParams } from "next/navigation";
import { FlowIcon } from "@/components/art";
import { Loading, Notice } from "@/components/ui";
import { http } from "@/lib/api";
import { useAction, useLoad } from "@/lib/hooks";
import { useWallet } from "@/lib/wallet";

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { user, loading: sessionLoading } = useWallet();
  const { data: invite, error, loading, reload } = useLoad(() => http.invite(token), [token]);
  const act = useAction();
  const next = encodeURIComponent(`/invite/${token}`);
  const role = invite?.role ? ` as ${invite.role}` : "";
  const by = invite?.inviterName ?? "An organizer";

  async function accept() {
    const ok = await act.run(() => http.acceptInvite(token));
    if (ok) await reload();
  }

  return (
    <div className="card stack" style={{ maxWidth: 560 }}>
      <div className="row">
        <FlowIcon kind="credential" />
        <h1 style={{ margin: 0 }}>Staff invite</h1>
      </div>
      <Notice kind="error">{error}</Notice>
      {loading && !invite ? (
        <Loading />
      ) : invite ? (
        <>
          <p>
            <strong>{by}</strong> invited you to work at their event{role}. As staff you scan tickets at the door or confirm vouchers at the
            bar, and you get your share of the ticket sales when the event is paid out.
          </p>
          {invite.status === "expired" && <Notice kind="warn">This invite expired. Ask the organizer for a new one.</Notice>}
          {invite.status === "accepted" && act.message === null && (
            <Notice kind="ok">
              This invite was accepted. Once the organizer publishes the event, you&apos;ll find it in <Link href="/staff">Staff</Link>.
            </Notice>
          )}
          {invite.status === "pending" &&
            (sessionLoading ? (
              <Loading what="Checking your session" />
            ) : user ? (
              <div className="stack">
                <Notice kind="error">{act.error}</Notice>
                <button className="btn primary" disabled={act.busy} onClick={() => void accept()}>
                  {act.busy ? "Accepting…" : "Accept invite"}
                </button>
                <span className="small muted">You&apos;ll be added with the wallet you are signed in with.</span>
              </div>
            ) : (
              <div className="stack">
                <Link className="btn primary" href={`/login?next=${next}`}>
                  Sign in to accept
                </Link>
                <span className="small muted">You can sign in with Google. It takes a minute and you don&apos;t need any crypto.</span>
              </div>
            ))}
        </>
      ) : null}
    </div>
  );
}
