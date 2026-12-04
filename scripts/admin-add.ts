/**
 * Add (or update) a staff member straight in TiDB — the way to create the first owner, or to get back in
 * if every owner is locked out. Everyone else is managed from Admin → Equipo.
 *
 *   npm run admin:add -- silvia@example.com owner ["Silvia" "Mercado"]
 *   npm run admin:add -- --list
 *
 * Roles: owner (everything incl. team, prices, settings) · admin (operations) · content (blog + testimonials).
 * Re-running for an existing email updates the role and re-activates the account. No email is sent.
 */
import "dotenv/config";
import type { AdminRole } from "../shared/api";

const ROLES: AdminRole[] = ["owner", "admin", "content"];
const args = process.argv.slice(2);

async function main() {
  const { createPool, createSqlRepo } = await import("../api/index");
  const pool = createPool();
  const repo = createSqlRepo(pool);
  try {
    if (args[0] === "--list" || !args.length) {
      const all = await repo.listAdmins();
      if (!all.length) console.log("No staff yet. Add the first owner:\n  npm run admin:add -- email@domain.com owner");
      for (const a of all) console.log(`${a.active ? "✅" : "⛔"} ${a.role.padEnd(7)} ${a.email}${a.last_login_at ? `  (last login ${a.last_login_at.slice(0, 10)})` : ""}`);
      return;
    }
    const [rawEmail, rawRole = "owner", first, last] = args;
    const email = String(rawEmail).trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) throw new Error(`Not a valid email: ${rawEmail}`);
    const role = rawRole as AdminRole;
    if (!ROLES.includes(role)) throw new Error(`Role must be one of: ${ROLES.join(", ")}`);
    const existing = await repo.getAdminByEmail(email);
    if (existing) {
      await repo.updateAdmin(existing.id, { role, active: true, ...(first ? { first_name: first } : {}), ...(last ? { last_name: last } : {}) });
      console.log(`✅ Updated ${email}: ${role}, active.`);
    } else {
      await repo.createAdmin({ email, first_name: first || null, last_name: last || null, role, created_by: null });
      console.log(`✅ Added ${email} as ${role}. Sign in at /admin/entrar with this email (6-digit code, no password).`);
    }
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(`❌ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
