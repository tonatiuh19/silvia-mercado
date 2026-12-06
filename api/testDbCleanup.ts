/**
 * Test-fixture hygiene for the shared TiDB (integration tests only).
 * Every fixture carries a test signature: an @example.com / @example.test email, or the `smtest-` prefix
 * (blog slugs, testimonial names, block reasons, Stripe event ids). Anything with a signature is purged.
 */
import "dotenv/config";
import mysql, { type Pool, type RowDataPacket } from "mysql2/promise";

export const TEST_PREFIX = "smtest-";
const EMAIL_LIKE = ["%@example.com", "%@example.test"];

export function createIntegrationTestPool(): Pool {
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: process.env.DB_SSL === "false" ? undefined : { minVersion: "TLSv1.2" },
    connectionLimit: 2,
    enableKeepAlive: true,
    timezone: "Z",
  });
}

export type Leftovers = { users: number; leads: number; messages: number; content: number; emails: string[] };

const emailWhere = (col: string) => `(${EMAIL_LIKE.map(() => `${col} LIKE ?`).join(" OR ")})`;

export async function scanTestLeftovers(pool: Pool): Promise<Leftovers> {
  const [[u]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) n FROM users WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  const [[l]] = await pool.query<RowDataPacket[]>(`SELECT COUNT(*) n FROM leads WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  const [[m]] = await pool.query<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM contact_messages WHERE ${emailWhere("email")}) + (SELECT COUNT(*) FROM corporate_requests WHERE ${emailWhere("email")}) n`,
    [...EMAIL_LIKE, ...EMAIL_LIKE],
  );
  const [[c]] = await pool.query<RowDataPacket[]>(
    `SELECT (SELECT COUNT(*) FROM blog_posts WHERE slug LIKE ?) + (SELECT COUNT(*) FROM testimonials WHERE first_name LIKE ?) + (SELECT COUNT(*) FROM availability_blocks WHERE reason LIKE ?) + (SELECT COUNT(*) FROM stripe_events WHERE event_id LIKE ?) + (SELECT COUNT(*) FROM system_settings WHERE setting_key LIKE ?) + (SELECT COUNT(*) FROM coupons WHERE code LIKE ?) n`,
    [`${TEST_PREFIX}%`, `${TEST_PREFIX}%`, `${TEST_PREFIX}%`, `evt_${TEST_PREFIX}%`, `${TEST_PREFIX}%`, `${TEST_PREFIX}%`],
  );
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT email FROM users WHERE ${emailWhere("email")} LIMIT 50`, EMAIL_LIKE);
  return { users: Number(u.n), leads: Number(l.n), messages: Number(m.n), content: Number(c.n), emails: rows.map((r) => r.email) };
}

/**
 * Purge test data. With `prefix` (per-file afterAll) only that run's rows go — never another suite's
 * fixtures that are still in use by a parallel test file. Without it (global setup / CLI) everything with
 * a test signature goes.
 */
export async function purgeTestLeftovers(pool: Pool, opts: { dryRun?: boolean; prefix?: string } = {}): Promise<Leftovers> {
  if (opts.prefix) return purgeRun(pool, opts.prefix);
  const found = await scanTestLeftovers(pool);
  if (opts.dryRun) return found;
  const users = `SELECT id FROM users WHERE ${emailWhere("email")}`;
  // Children first (RESTRICT FKs): bookings → orders (items / downloads cascade) → users (sessions / otps cascade).
  await pool.query(`DELETE FROM bookings WHERE user_id IN (${users})`, EMAIL_LIKE);
  await pool.query(`DELETE FROM orders WHERE user_id IN (${users})`, EMAIL_LIKE);
  await pool.query(`DELETE l FROM login_links l JOIN users u ON u.id = l.user_id WHERE ${emailWhere("u.email")}`, EMAIL_LIKE);
  await pool.query(`DELETE d FROM ebook_devices d JOIN ebook_access a ON a.id = d.access_id JOIN users u ON u.id = a.user_id WHERE ${emailWhere("u.email")}`, EMAIL_LIKE);
  await pool.query(`DELETE a FROM ebook_access a JOIN users u ON u.id = a.user_id WHERE ${emailWhere("u.email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM users WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM admins WHERE ${emailWhere("email")}`, EMAIL_LIKE); // sessions / otps cascade
  await pool.query(`DELETE FROM leads WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM contact_messages WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM corporate_requests WHERE ${emailWhere("email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM email_log WHERE ${emailWhere("to_email")}`, EMAIL_LIKE);
  await pool.query(`DELETE FROM blog_previews WHERE payload LIKE ?`, [`%${TEST_PREFIX}%`]);
  await pool.query(`DELETE d FROM ebook_devices d JOIN ebook_access a ON a.id = d.access_id JOIN ebooks e ON e.id = a.ebook_id WHERE e.slug LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE a FROM ebook_access a JOIN ebooks e ON e.id = a.ebook_id WHERE e.slug LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE p FROM ebook_products p JOIN ebooks e ON e.id = p.ebook_id WHERE e.slug LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM ebooks WHERE slug LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM blog_posts WHERE slug LIKE ?`, [`${TEST_PREFIX}%`]); // tags links, revisions, redirects cascade
  await pool.query(`DELETE FROM blog_tags WHERE slug LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM media WHERE sha LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM testimonials WHERE first_name LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM availability_blocks WHERE reason LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM stripe_events WHERE event_id LIKE ?`, [`evt_${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM system_settings WHERE setting_key LIKE ?`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM coupon_redemptions WHERE coupon_id IN (SELECT id FROM coupons WHERE code LIKE ?)`, [`${TEST_PREFIX}%`]);
  await pool.query(`DELETE FROM coupons WHERE code LIKE ?`, [`${TEST_PREFIX}%`]);
  return found;
}

async function purgeRun(pool: Pool, prefix: string): Promise<Leftovers> {
  if (!prefix.startsWith(TEST_PREFIX)) throw new Error(`refusing to purge a prefix without the test signature: ${prefix}`);
  const like = [`${prefix}%`];
  const users = `SELECT id FROM users WHERE email LIKE ?`;
  await pool.query(`DELETE FROM bookings WHERE user_id IN (${users})`, like);
  await pool.query(`DELETE FROM orders WHERE user_id IN (${users})`, like);
  await pool.query(`DELETE FROM users WHERE email LIKE ?`, like);
  await pool.query(`DELETE FROM admins WHERE email LIKE ?`, like);
  await pool.query(`DELETE FROM coupon_redemptions WHERE coupon_id IN (SELECT id FROM coupons WHERE code LIKE ?)`, like);
  await pool.query(`DELETE FROM coupons WHERE code LIKE ?`, like);
  for (const [table, col] of [["leads", "email"], ["contact_messages", "email"], ["corporate_requests", "email"], ["email_log", "to_email"], ["blog_posts", "slug"], ["blog_tags", "slug"], ["media", "sha"], ["testimonials", "first_name"], ["availability_blocks", "reason"], ["system_settings", "setting_key"]]) {
    await pool.query(`DELETE FROM \`${table}\` WHERE \`${col}\` LIKE ?`, like);
  }
  await pool.query(`DELETE FROM stripe_events WHERE event_id LIKE ?`, [`evt_${prefix}%`]);
  return { users: 0, leads: 0, messages: 0, content: 0, emails: [] };
}

export const isClean = (l: Leftovers) => !l.users && !l.leads && !l.messages && !l.content;
