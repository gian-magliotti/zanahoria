// The CarrotClient the web uses. In mock mode it drives the backend's copy of
// L3's in-memory chain through /api/dev/chain, so the UI, the API checks and
// the history all see the same state. In real mode L3's createCarrotClient
// plugs in here (L4.12), with the provider and key from .env.
import { api, type CarrotClient, CarrotError, type PlatformConfig } from "zanahoria-shared";
import { CHAIN_MODE } from "./config";

async function post(path: string, body: string): Promise<string> {
  const res = await fetch(`/api/dev/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    credentials: "include",
    body,
  });
  const text = await res.text();
  if (!res.ok) {
    const e = JSON.parse(text || "{}") as { error?: string; message?: string | string[] };
    const msg = Array.isArray(e.message) ? e.message.join(", ") : e.message;
    throw new CarrotError(e.error ?? "INVALID_EVENT_STATE", msg ?? res.statusText);
  }
  return text;
}

const rpc = async <T>(path: string, method: string, args: unknown[]): Promise<T> =>
  api.fromWire<{ result: T }>(await post(path, api.toWire({ method, args }))).result;

function remoteMockClient(): CarrotClient {
  const client = {} as Record<string, unknown>;
  for (const m of api.CHAIN_RPC_METHODS) {
    client[m] = (...args: unknown[]) => rpc("chain", m, args);
  }
  // Demo identities have no CIP-30 wallet: the backend signs for the session's pkh.
  client.createTicketQr = async (_signer: unknown, policy: string, number: number) =>
    (JSON.parse(await post("ticket-qr", JSON.stringify({ policy, number }))) as { qr: string }).qr;
  client.verifyTicketQr = () => Promise.reject(new CarrotError("UNAUTHORIZED", "QRs are verified by the API"));
  return client as unknown as CarrotClient;
}

function realClientPending(): CarrotClient {
  return new Proxy({} as CarrotClient, {
    get() {
      return () =>
        Promise.reject(
          new CarrotError(
            "BLUEPRINT_MISSING",
            "The real Cardano client (L3) is not wired in yet. Set NEXT_PUBLIC_CARROT_CHAIN=mock.",
          ),
        );
    },
  });
}

export const chain: CarrotClient = CHAIN_MODE === "mock" ? remoteMockClient() : realClientPending();

/** Mock stand-in for the Settings propose/apply flow (admin portal). */
export const setMockPlatformConfig = (patch: Partial<PlatformConfig>) =>
  rpc<PlatformConfig>("platform", "setPlatformConfig", [patch]);
