/**
 * DB_TESTS=1 only: one integration run at a time (named lock on the shared TiDB), sweep leftovers
 * from interrupted runs before starting, and fail the run if this run's fixtures survive.
 */
import type { Pool, PoolConnection } from "mysql2/promise";
import { createIntegrationTestPool, isClean, purgeTestLeftovers, scanTestLeftovers } from "./testDbCleanup";

let pool: Pool;
let lockConn: PoolConnection;

export async function setup() {
  pool = createIntegrationTestPool();
  lockConn = await pool.getConnection();
  await lockConn.query(`SELECT GET_LOCK('silvia_test_run', 600) AS got`);
  await purgeTestLeftovers(pool);
}

export async function teardown() {
  try {
    await purgeTestLeftovers(pool);
    const left = await scanTestLeftovers(pool);
    if (!isClean(left)) throw new Error(`Test fixtures survived the run: ${JSON.stringify(left)}`);
  } finally {
    await lockConn.query(`SELECT RELEASE_LOCK('silvia_test_run')`).catch(() => undefined);
    lockConn.release();
    await pool.end();
  }
}
