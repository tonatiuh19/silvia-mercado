/**
 * Purge (or preview) integration-test leftovers in the shared TiDB.
 *   npm run test:cleanup-fixtures              # delete
 *   npm run test:cleanup-fixtures -- --dry-run # read-only scan
 * Signature: @example.com / @example.test emails, `smtest-` prefixes (see api/testDbCleanup.ts).
 */
import "dotenv/config";
import { createIntegrationTestPool, isClean, purgeTestLeftovers, scanTestLeftovers } from "../api/testDbCleanup";

async function main() {
  if (!process.env.DB_HOST) {
    console.error("DB_HOST required (.env)");
    process.exit(1);
  }
  const dryRun = process.argv.includes("--dry-run");
  const pool = createIntegrationTestPool();
  try {
    const found = await purgeTestLeftovers(pool, { dryRun });
    console.log(`${dryRun ? "Would remove" : "Removed"}: ${found.users} user(s), ${found.leads} lead(s), ${found.messages} message(s), ${found.content} content row(s)${found.emails.length ? `\n  emails: ${found.emails.join(", ")}` : ""}`);
    if (!dryRun && !isClean(await scanTestLeftovers(pool))) {
      console.error("⚠️  Test data still present after purge.");
      process.exitCode = 1;
    } else if (isClean(found)) console.log("✅ No test data in the shared DB.");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
