// Check-ins scanned without connection wait here and sync in a batch later.
import { ApiError } from "./api";

export interface QueuedScan {
  qr: string;
  scannedAt: number;
}

const key = (policy: string) => `carrot:checkin-queue:${policy}`;

export function readQueue(policy: string): QueuedScan[] {
  if (typeof localStorage === "undefined") return [];
  try {
    return JSON.parse(localStorage.getItem(key(policy)) ?? "[]") as QueuedScan[];
  } catch {
    return [];
  }
}

export function pushQueue(policy: string, item: QueuedScan): QueuedScan[] {
  const q = [...readQueue(policy), item];
  localStorage.setItem(key(policy), JSON.stringify(q));
  return q;
}

export function clearQueue(policy: string): void {
  localStorage.removeItem(key(policy));
}

/** True when the error looks like "no connection" rather than an API answer. */
export const isOffline = (e: unknown): boolean =>
  (typeof navigator !== "undefined" && navigator.onLine === false) || (e instanceof ApiError && e.status === 0);
