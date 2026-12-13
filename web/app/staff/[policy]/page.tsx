"use client";
import { api } from "zanahoria-shared";
import { Forbidden } from "@/components/forbidden";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { FlowIcon } from "@/components/art";
import { RequireLogin } from "@/components/require-login";
import { Scanner } from "@/components/scanner";
import { PageSkeleton } from "@/components/skeletons";
import { Notice, Stat, StatusBadge } from "@/components/ui";
import { ApiError, http } from "@/lib/api";
import { ada, date, errorText, pct } from "@/lib/format";
import { useAction, useLoad } from "@/lib/hooks";
import { clearQueue, isOffline, pushQueue, type QueuedScan, readQueue } from "@/lib/offline-queue";
import { chain } from "@/lib/chain";
import { CHAIN_MODE } from "@/lib/config";
import { eventData } from "@/lib/page-data";
import { useWallet } from "@/lib/wallet";
import { TitleWithInfo } from "@/components/info-tip";

type ScanResult = { color: "green" | "red" | "yellow"; text: string; detail?: string };

const REASONS: Record<string, string> = {
  "already used": "Already used",
  expired: "QR expired — ask for a fresh one",
  not_owner: "Not the ticket owner",
  malformed: "Not a Carrot ticket",
  bad_signature: "This QR isn't valid — ask the guest to open it again",
  unknown_ticket: "Unknown ticket",
  "ticket of another event": "Ticket of another event",
};

const sha256Hex = async (text: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");

function StaffApp() {
  const { policy } = useParams<{ policy: string }>();
  const wallet = useWallet();
  const me = useLoad(() => http.staffMe(policy), [policy], { pollMs: 30_000 });
  const ev = useLoad(eventData(policy), [policy]);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [manual, setManual] = useState("");
  const [queue, setQueue] = useState<QueuedScan[]>([]);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"door" | "bar" | null>(null);
  const sync = useAction();

  useEffect(() => setQueue(readQueue(policy)), [policy]);

  async function scan(qr: string) {
    setBusy(true);
    try {
      const r = await http.checkIn(policy, qr.trim());
      setResult({ color: "green", text: `Welcome! Ticket #${r.ticketNumber}` });
    } catch (e) {
      if (isOffline(e)) {
        setQueue(pushQueue(policy, { qr: qr.trim(), scannedAt: Date.now() }));
        setResult({ color: "yellow", text: "Offline: queued", detail: "It will be checked when the connection is back." });
      } else {
        const msg = e instanceof ApiError ? e.message : "";
        setResult({ color: "red", text: REASONS[msg] ?? errorText(e) });
      }
    } finally {
      setBusy(false);
      setManual("");
    }
  }

  async function flush() {
    const items = readQueue(policy);
    if (!items.length) return;
    const r = await sync.run(() => http.checkInBatch(policy, { items }));
    if (r) {
      clearQueue(policy);
      setQueue([]);
      sync.setMessage(`${r.accepted.length} synced, ${r.conflicts.length} rejected (${r.conflicts.map((c) => c.reason).join(", ") || "none"}).`);
    }
  }

  if (me.loading && !me.data) return <PageSkeleton what="the event" />;
  if (!me.data && me.status === 403)
    return <Forbidden why="Only the staff of this event can scan its tickets. Ask the organizer to add you." />;
  if (!me.data) return <Notice kind="error">{me.error ?? "You are not staff of this event."}</Notice>;
  const s = me.data;
  if (!s.active)
    return <Forbidden why="The organizer marked you absent from this event, so you can't scan its tickets. If that's a mistake, talk to them." href="/staff" back="My events" />;

  const tab = mode ?? (/bar|voucher/i.test(s.role ?? "") ? "bar" : "door");

  return (
    <div className="stack" style={{ gap: 20 }}>
      <div>
        <StatusBadge status={s.status} />
        <h1 style={{ margin: "8px 0 0" }}>{ev.data?.name ?? "Event"}</h1>
        <p className="muted" style={{ margin: "4px 0 0" }}>
          {s.displayName ?? "Staff"} · {s.role ?? "staff"} · {date(s.eventDate)}
        </p>
      </div>

      <div className="tabs" role="tablist" aria-label="Scanner">
        <button role="tab" aria-selected={tab === "door"} className={`tab ${tab === "door" ? "on" : ""}`} onClick={() => setMode("door")}>
          Entry · tickets
        </button>
        <button role="tab" aria-selected={tab === "bar"} className={`tab ${tab === "bar" ? "on" : ""}`} onClick={() => setMode("bar")}>
          Vouchers
        </button>
      </div>

      {tab === "door" ? (
        <section className="card stack scanner-card">
          <div className="row">
            <FlowIcon kind="validator" />
            <TitleWithInfo
              big
              title="Entry"
              items={[
                { term: "Scan", text: "Point the camera at the guest's entry QR. Green means let them in; the same ticket is refused if it comes back, at any door." },
                
                { term: "No internet", text: "Scans are kept on this phone and sent when the connection comes back." },
              ]}
            />
          </div>
          {!s.active ? (
            <Notice kind="warn">Absent staff cannot scan tickets.</Notice>
          ) : (
            <>
              {result && (
                <div className={`scan-result ${result.color}`} role="status">
                  {result.text}
                  {result.detail && <div className="small">{result.detail}</div>}
                </div>
              )}
              <Scanner id="door-scanner" onScan={(t) => void scan(t)} paused={busy} />
              {CHAIN_MODE === "mock" && (
                <details className="manual-entry">
                  <summary>Testing without a camera?</summary>
                  <div className="stack" style={{ marginTop: 10 }}>
                    <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Paste the code under the QR" aria-label="Ticket code" />
                    <button className="btn small" disabled={!manual || busy} onClick={() => void scan(manual)}>
                      Check in
                    </button>
                  </div>
                </details>
              )}
              {queue.length > 0 && (
                <Notice kind="warn">
                  {queue.length} scan(s) waiting to sync.{" "}
                  <button className="btn small" disabled={sync.busy} onClick={() => void flush()}>
                    Sync now
                  </button>
                </Notice>
              )}
              <Notice kind="ok">{sync.message}</Notice>
              <Notice kind="error">{sync.error}</Notice>
            </>
          )}
        </section>

      ) : (
        <section className="card stack scanner-card">
          <div className="row">
            <FlowIcon kind="split" />
            <TitleWithInfo
              big
              title="Vouchers"
              items={[
                { term: "Scan", text: "Scan the voucher QR on the guest's phone (or paste its code). The guest approves on their phone." },
                { term: "Confirm", text: "When the request shows as approved, confirm it: the voucher is used up and you can serve them." },
              ]}
            />
          </div>
          {s.active ? <Redemptions policy={policy} sign={wallet.signPartial} /> : <Notice kind="warn">Absent staff cannot confirm vouchers.</Notice>}
        </section>
      )}

      <details className="card">
        <summary style={{ cursor: "pointer", fontWeight: 800, textTransform: "uppercase" }}>Your pay and sales</summary>
        <div className="stats" style={{ marginTop: 14 }}>
          <Stat label="Your share" value={pct(s.bp)} />
          <Stat label="You'd get now" value={ada(s.expectedShare)} />
          <Stat label="Sold" value={`${s.soldCount}/${s.maxTickets}`} />
          <Stat label="Paid from" value={date(s.distributionDate).split(",")[0]} />
        </div>
      </details>
    </div>
  );
}

const REDEEM_ERRORS: Record<string, string> = {
  expired: "Code expired — ask the guest to refresh it",
  "not a Carrot voucher code": "That is not a voucher code (is it the door QR?)",
  not_owner: "Not the ticket owner",
  "ticket of another event": "Ticket of another event",
};

/**
 * Bar: scan the guest's voucher code → the guest approves on their phone →
 * this app co-signs and submits on its own (the scan was the staff's OK).
 */
function Redemptions({ policy, sign }: { policy: string; sign: (tx: string) => Promise<string> }) {
  const list = useLoad(() => http.pendingRedemptions(policy), [policy], { pollMs: 2_000 });
  const act = useAction();
  const [result, setResult] = useState<ScanResult | null>(null);
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);
  const mine = useRef(new Set<string>()); // scanned here: confirm without another click
  const working = useRef(new Set<string>());

  const voucherText = (r: api.RedemptionDto) =>
    r.voucherCode ? `${r.amount} × ${api.decodeVoucherLabel(r.voucherCode)}` : `${r.amount} voucher(s)`;

  async function scan(code: string) {
    setBusy(true);
    try {
      const r = await http.scanRedemption(policy, { code: code.trim() });
      mine.current.add(r.id);
      setResult({ color: "yellow", text: `Ticket #${r.ticketNumber}: ${voucherText(r)}`, detail: "Waiting for the guest to approve on their phone…" });
      await list.reload();
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : "";
      setResult({ color: "red", text: REDEEM_ERRORS[msg] ?? errorText(e) });
    } finally {
      setBusy(false);
      setManual("");
    }
  }

  async function confirm(r: api.RedemptionDto) {
    if (working.current.has(r.id)) return;
    working.current.add(r.id);
    const ok = await act.run(async () => {
      // Co-sign the owner's tx and submit it; the validator checks both signatures.
      // Signing goes first: if it is cancelled, the request stays open to try again.
      const signed = await sign(r.unsignedTx);
      await http.takeRedemption(r.id);
      const txHash = await chain.submit(signed);
      await http.completeRedemption(r.id, { txHash, bodyHash: await sha256Hex(r.unsignedTx) });
      return true;
    });
    if (ok) setResult({ color: "green", text: `Redeemed ${voucherText(r)} · ticket #${r.ticketNumber}` });
    mine.current.delete(r.id);
    await list.reload();
  }

  const rows = list.data ?? [];
  useEffect(() => {
    for (const r of rows) if (r.status === "pending" && mine.current.has(r.id)) void confirm(r);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  return (
    <div className="stack">
      {result && (
        <div className={`scan-result ${result.color}`} role="status">
          {result.text}
          {result.detail && <div className="small">{result.detail}</div>}
        </div>
      )}
      <Scanner id="bar-scanner" onScan={(t) => void scan(t)} paused={busy} />
      {CHAIN_MODE === "mock" && (
        <details className="manual-entry">
          <summary>Testing without a camera?</summary>
          <div className="stack" style={{ marginTop: 10 }}>
            <input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Paste the guest's voucher code" aria-label="Voucher code" />
            <button className="btn small" disabled={!manual || busy} onClick={() => void scan(manual)}>
              Redeem
            </button>
          </div>
        </details>
      )}
      <Notice kind="error">{act.error}</Notice>
      {rows.length > 0 && (
        <div className="stack">
          <span className="small">Open requests</span>
          {rows.map((r) => (
            <div key={r.id} className="row between card flat" style={{ padding: 12 }}>
              <span>
                Ticket #{r.ticketNumber} · {voucherText(r)}
              </span>
              {r.status === "awaiting_owner" ? (
                <span className="badge">Waiting for guest</span>
              ) : (
                <button className="btn small primary" disabled={act.busy} onClick={() => void confirm(r)}>
                  Confirm
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function Page() {
  return (
    <RequireLogin why="Sign in with your staff wallet.">
      <StaffApp />
    </RequireLogin>
  );
}

