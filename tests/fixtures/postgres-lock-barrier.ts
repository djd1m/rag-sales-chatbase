import type { Pool } from '../../packages/db/src/index';

// Count only account-row waiters descended from this test's blocker, including
// soft blockers ahead in the PostgreSQL lock queue. Other suites cannot satisfy it.
export async function waitForAccountLockWaiters(pool: Pool, blockerPid: number, expected = 1): Promise<void> {
  const until = Date.now() + 5000;
  while (Date.now() < until) {
    const result = await pool.query<{ n: number }>(`WITH RECURSIVE waiters(pid) AS (
        SELECT pid FROM pg_stat_activity WHERE $1::integer = ANY(pg_blocking_pids(pid))
        UNION
        SELECT a.pid FROM pg_stat_activity a JOIN waiters w ON w.pid = ANY(pg_blocking_pids(a.pid))
      ) SELECT count(*)::integer AS n FROM waiters w JOIN pg_stat_activity a USING(pid)
        WHERE a.wait_event_type = 'Lock' AND a.query ILIKE '%account%'`, [blockerPid]);
    if (result.rows[0]!.n >= expected) return;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw Error(`expected ${expected} real PostgreSQL account-row lock waiters`);
}
