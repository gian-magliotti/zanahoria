// The transaction that is on its way, kept by the tab: reloading the page must not
// lose sight of a purchase that Cardano is still confirming.
const KEY = "carrot:sent-tx";
/** Older than this it was confirmed or lost long ago. */
const FOLLOWED_MS = 10 * 60_000;

export const sentTx = {
  save(hash: string, now = Date.now()): void {
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ hash, at: now }));
    } catch {
      // Storage off: it is just not remembered.
    }
  },
  read(now = Date.now()): string | null {
    try {
      const t = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as { hash: string; at: number } | null;
      return t && now - t.at < FOLLOWED_MS ? t.hash : null;
    } catch {
      return null;
    }
  },
  clear(): void {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // Nothing was saved.
    }
  },
};
