"use client";
// Staff rows of the create-event form. The organizer never types a key hash:
// they enter the person's email (only found if Carrot verified it) or wallet
// address, or send an invite link that fills the wallet in when it is accepted.
// A wallet found by email is shown and must be confirmed before it is used.
import { useEffect, useRef, useState } from "react";
import type { api } from "zanahoria-shared";
import { http } from "@/lib/api";
import { NETWORK } from "@/lib/config";
import type { StaffRow } from "@/lib/event-form";
import { errorText, short } from "@/lib/format";
import { classifyStaffInput } from "@/lib/staff-input";

const NETWORK_ID = NETWORK === "mainnet" ? 1 : 0;
const INVITE_POLL_MS = 4_000;

export const inviteUrl = (token: string) => `${window.location.origin}/invite/${token}`;

export function StaffEditor({
  rows,
  onChange,
  errors,
  touched,
}: {
  rows: StaffRow[];
  onChange: (update: (rows: StaffRow[]) => StaffRow[]) => void;
  errors: (string | undefined)[];
  touched: boolean;
}) {
  const patch = (i: number, p: Partial<StaffRow>) => onChange((rs) => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));

  // Fill in the wallet of invites as soon as they are accepted.
  const pending = rows.filter((r) => r.invite && !r.pkh).map((r) => r.invite!);
  const key = pending.join(",");
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    if (!key) return;
    const tokens = key.split(",");
    const check = async () => {
      for (const token of tokens) {
        try {
          const r = await http.inviteResult(token);
          if (r.status === "pending") continue;
          latest.current((rs) =>
            rs.map((row) =>
              row.invite !== token
                ? row
                : r.status === "accepted" && r.walletPkh
                  ? { ...row, pkh: r.walletPkh, name: row.name || r.displayName || "", issue: undefined }
                  : { ...row, issue: "The invite link expired. Send a new one." },
            ),
          );
        } catch {
          /* try again on the next tick */
        }
      }
    };
    void check();
    const id = setInterval(() => void check(), INVITE_POLL_MS);
    return () => clearInterval(id);
  }, [key]);

  return (
    <div className="stack">
      {rows.map((s, i) => (
        <StaffRowEditor
          key={i}
          row={s}
          error={touched || s.who || s.invite ? errors[i] : undefined}
          onPatch={(p) => patch(i, p)}
          onRemove={() => onChange((rs) => rs.filter((_, j) => j !== i))}
        />
      ))}
    </div>
  );
}

function StaffRowEditor({
  row,
  error,
  onPatch,
  onRemove,
}: {
  row: StaffRow;
  error?: string;
  onPatch: (p: Partial<StaffRow>) => void;
  onRemove: () => void;
}) {
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<string | null>(null);
  const [candidate, setCandidate] = useState<api.LookupUserDto | null>(null);
  const [copied, setCopied] = useState(false);
  const [inviting, setInviting] = useState(false);

  function typed(text: string) {
    setFound(null);
    setCandidate(null);
    const c = classifyStaffInput(text, NETWORK_ID);
    if (c.kind === "wallet") onPatch({ who: text, pkh: c.pkh, issue: undefined });
    else onPatch({ who: text, pkh: "", issue: c.kind === "invalid" ? c.error : undefined });
  }

  async function lookUp() {
    const c = classifyStaffInput(row.who ?? "", NETWORK_ID);
    if (c.kind !== "email") return;
    setLooking(true);
    try {
      const u = await http.lookupUser(c.email);
      // Not added yet: the organizer checks the wallet first.
      setCandidate(u);
      onPatch({ pkh: "", issue: undefined });
    } catch (e) {
      setCandidate(null);
      onPatch({ pkh: "", issue: errorText(e) });
    } finally {
      setLooking(false);
    }
  }

  function confirmCandidate() {
    if (!candidate) return;
    const who = candidate.displayName ? `${candidate.displayName} (${candidate.email})` : candidate.email;
    setFound(`${who} · wallet ${short(candidate.walletPkh, 6)}`);
    onPatch({ pkh: candidate.walletPkh, name: row.name || candidate.displayName || "", issue: undefined });
    setCandidate(null);
  }

  async function invite() {
    setInviting(true);
    try {
      const inv = await http.createInvite(row.role.trim() || undefined);
      onPatch({ invite: inv.token, who: "", pkh: "", issue: undefined });
    } catch (e) {
      onPatch({ issue: errorText(e) });
    } finally {
      setInviting(false);
    }
  }

  async function copy() {
    if (!row.invite) return;
    await navigator.clipboard.writeText(inviteUrl(row.invite));
    setCopied(true);
    setTimeout(() => setCopied(false), 2_000);
  }

  const accepted = row.invite && row.pkh;

  return (
    <div className="staff-row stack">
      <div className="form-grid" style={{ alignItems: "end" }}>
        {row.invite ? (
          <div className="stack" style={{ gap: 6, gridColumn: "1 / -1" }}>
            <span className="small">Invite link</span>
            <div className="row">
              <input readOnly className="mono" value={inviteUrl(row.invite)} onFocus={(e) => e.target.select()} style={{ flex: 1 }} />
              <button className="btn small" type="button" onClick={() => void copy()}>
                {copied ? "Copied" : "Copy link"}
              </button>
            </div>
            <span className="small">
              {accepted ? (
                <strong>✓ Accepted{row.name ? ` by ${row.name}` : ""}.</strong>
              ) : (
                <span className="muted">Send it by WhatsApp or email. Waiting for them to accept… (valid for 7 days)</span>
              )}
            </span>
          </div>
        ) : (
          <label style={{ gridColumn: "1 / -1" }}>
            Email or wallet address
            <div className="row">
              <input
                value={row.who ?? ""}
                placeholder={`juan@gmail.com or ${NETWORK_ID === 0 ? "addr_test1" : "addr1"}…`}
                onChange={(e) => typed(e.target.value)}
                onBlur={() => void lookUp()}
                style={{ flex: 1 }}
              />
              <button className="btn small" type="button" disabled={inviting} onClick={() => void invite()}>
                {inviting ? "Creating…" : "Invite by link"}
              </button>
            </div>
            {looking && <span className="small muted">Looking up…</span>}
            {!looking && candidate && !row.pkh && (
              <span className="row small" style={{ gap: 8 }}>
                <span>
                  Found <strong>{candidate.displayName ?? candidate.email}</strong>
                  {candidate.displayName ? ` (${candidate.email})` : ""} · wallet{" "}
                  <span className="mono" title={candidate.walletPkh}>
                    {short(candidate.walletPkh, 6)}
                  </span>
                </span>
                <button className="btn small" type="button" onClick={confirmCandidate}>
                  Add this wallet
                </button>
              </span>
            )}
            {!looking && row.pkh && (
              <span className="small">
                <strong>✓ {found ?? `Wallet ${short(row.pkh, 6)}`}</strong>
              </span>
            )}
          </label>
        )}
        <label>
          Share (%)
          <input value={row.percent} onChange={(e) => onPatch({ percent: e.target.value })} />
        </label>
        <label>
          Name
          <input value={row.name} onChange={(e) => onPatch({ name: e.target.value })} />
        </label>
        <div className="row">
          <label style={{ flex: 1 }}>
            Role
            <input value={row.role} placeholder="door, bar, DJ" onChange={(e) => onPatch({ role: e.target.value })} />
          </label>
          <button className="btn small" type="button" aria-label="Remove staff member" onClick={onRemove}>
            ✕
          </button>
        </div>
      </div>
      {error && <span className="field-error">{error}</span>}
    </div>
  );
}
