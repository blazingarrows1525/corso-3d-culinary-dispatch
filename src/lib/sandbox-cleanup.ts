import type { DbClient } from "./db/types";

/** Demo sandboxes live for 24 hours; after that their users and data are purged. */
export const SANDBOX_TTL_MS = 24 * 60 * 60 * 1000;
const SWEEP_INTERVAL_MS = 10 * 60 * 1000;

const g = globalThis as typeof globalThis & { __corsoLastSandboxSweep?: number };

/**
 * Delete sandbox users (and everything they own) created before `cutoffIso`.
 * Children are removed first because orders and chat threads reference users
 * without ON DELETE CASCADE. Returns the number of sandbox users removed.
 */
export async function purgeExpiredSandboxes(db: DbClient, cutoffIso: string): Promise<number> {
  return db.transaction(async (tx) => {
    const expired = `SELECT id FROM users WHERE is_sandbox = 1 AND created_at < ?`;
    await tx.run(
      `DELETE FROM chat_threads WHERE customer_id IN (${expired}) OR assigned_agent_id IN (${expired})
         OR order_id IN (SELECT id FROM orders WHERE customer_id IN (${expired}) OR courier_id IN (${expired}))`,
      cutoffIso,
      cutoffIso,
      cutoffIso,
      cutoffIso
    );
    await tx.run(
      `DELETE FROM orders WHERE customer_id IN (${expired}) OR courier_id IN (${expired})`,
      cutoffIso,
      cutoffIso
    );
    const res = await tx.run(`DELETE FROM users WHERE is_sandbox = 1 AND created_at < ?`, cutoffIso);
    return Number(res.changes ?? 0);
  });
}

/** Opportunistic sweep, at most once per 10 minutes per server instance. Never throws. */
export async function maybeSweepSandboxes(db: DbClient, now = Date.now()): Promise<void> {
  if (g.__corsoLastSandboxSweep && now - g.__corsoLastSandboxSweep < SWEEP_INTERVAL_MS) return;
  g.__corsoLastSandboxSweep = now;
  try {
    await purgeExpiredSandboxes(db, new Date(now - SANDBOX_TTL_MS).toISOString());
  } catch {
    // Cleanup is best-effort; demo login must keep working.
  }
}
