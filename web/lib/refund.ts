import type { TxPlan } from "zanahoria-shared";

/**
 * Whether a ticket's refund is still to be claimed, from trying to build that
 * transaction. Only a missing escrow means it was claimed: anything else that fails
 * says nothing about the money, and must not be shown as "already claimed".
 */
export async function refundPending(claim: () => Promise<TxPlan>): Promise<boolean> {
  try {
    await claim();
    return true;
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (/escrow/i.test(message)) return false;
    // The escrow was found, but the wallet is still reconnecting after a reload.
    if (/signing wallet is required/i.test(message)) return true;
    throw e;
  }
}
