import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { ADMIN_AREA_ROLES } from "../shared/adminAccess";
import { ADMIN_ROUTE_ROLES } from "./index";
import { json, lastEmailTo, seedAdmin, setupTestApp, signIn } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
beforeEach(() => {
  ctx = setupTestApp();
});

/** One representative request per admin area: [area, method, path, body?]. */
const AREA_PROBES: Array<[keyof typeof ADMIN_ROUTE_ROLES, "get" | "post" | "put" | "patch" | "delete", string, object?]> = [
  ["dashboard", "get", "/api/admin/stats"],
  ["orders", "get", "/api/admin/orders"],
  ["prices", "patch", "/api/admin/products/book-digital", { price_cents: 3900 }],
  ["coupons", "get", "/api/admin/coupons"],
  ["agenda", "get", "/api/admin/bookings"],
  ["agenda", "get", "/api/admin/availability"],
  ["messages", "get", "/api/admin/messages"],
  ["leads", "get", "/api/admin/leads"],
  ["blog", "get", "/api/admin/blog"],
  ["testimonials", "get", "/api/admin/testimonials"],
  ["settings", "get", "/api/admin/settings"],
  ["team", "get", "/api/admin/team"],
];

describe("roles", () => {
  it("client and API agree on who sees what", () => {
    expect(ADMIN_AREA_ROLES).toEqual(ADMIN_ROUTE_ROLES);
  });

  it.each(["owner", "admin", "content"] as const)("%s: allowed areas answer, the rest are 403", async (role) => {
    const agent = await signIn(ctx.app, `${role}@example.com`, "admin", role);
    for (const [area, method, path, body] of AREA_PROBES) {
      const r = body ? await json(agent, method as "patch", path, body) : await agent[method](path);
      const allowed = (ADMIN_ROUTE_ROLES[area] as readonly string[]).includes(role);
      expect(r.status, `${role} ${method} ${path}`).toBe(allowed ? 200 : 403);
      if (!allowed) expect(r.body.error).toBe("errors.forbidden");
    }
  });

  it("product list is readable by admins (coupon scope picker) but only owners change prices", async () => {
    const admin = await signIn(ctx.app, "ops@example.com", "admin", "admin");
    expect((await admin.get("/api/admin/products")).status).toBe(200);
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 3900 })).status).toBe(403);
  });

  it("no session → 401 everywhere; a customer cookie is not a staff cookie", async () => {
    const customer = await signIn(ctx.app, "ana@example.com");
    for (const [, method, path, body] of AREA_PROBES) {
      expect((await request(ctx.app)[method](path).set("Content-Type", "application/json").send(body ?? {})).status, path).toBe(401);
      expect((await customer[method](path).set("Content-Type", "application/json").send(body ?? {})).status, path).toBe(401);
    }
  });

  it("a role change applies on the next request (no re-login needed)", async () => {
    const agent = await signIn(ctx.app, "ops@example.com", "admin", "admin");
    expect((await agent.get("/api/admin/orders")).status).toBe(200);
    ctx.repo.state.admins[0].role = "content";
    expect((await agent.get("/api/admin/orders")).status).toBe(403);
    expect((await agent.get("/api/auth/me?actor=admin")).body.user.role).toBe("content");
  });
});

describe("staff sign-in", () => {
  it("customer codes and staff codes are separate: one never opens the other", async () => {
    await seedAdmin("silvia@example.com");
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "silvia@example.com", actor: "customer" });
    const customerCode = /^(\d{6})/.exec(lastEmailTo("silvia@example.com", "otp")!.subject)![1];
    const r = await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "silvia@example.com", code: customerCode, actor: "admin" });
    expect(r.status).toBe(400);
    expect(ctx.repo.state.adminSessions).toHaveLength(0);
  });

  it("wrong codes lock after max attempts; codes are rate limited per window", async () => {
    await seedAdmin("silvia@example.com");
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "silvia@example.com", actor: "admin" });
    for (let i = 0; i < 5; i++) await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "silvia@example.com", code: "000000", actor: "admin" });
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "silvia@example.com", code: "000000", actor: "admin" })).status).toBe(429);
    let last = 200;
    for (let i = 0; i < 10; i++) last = (await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "silvia@example.com", actor: "admin" })).status;
    expect(last).toBe(429);
  });

  it("staff email is case-insensitive; sign-in records last_login_at; logout ends only the staff session", async () => {
    await seedAdmin("silvia@example.com");
    const agent = await signIn(ctx.app, "Silvia@Example.com ", "admin");
    expect(ctx.repo.state.admins[0].last_login_at).toBeTruthy();
    await json(agent, "post", "/api/auth/logout", { actor: "admin" });
    expect((await agent.get("/api/auth/me?actor=admin")).status).toBe(401);
    expect(ctx.repo.state.adminSessions).toHaveLength(0);
  });

  it("expired staff sessions and forged cookies are rejected", async () => {
    const agent = await signIn(ctx.app, "silvia@example.com", "admin");
    ctx.repo.state.adminSessions[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await agent.get("/api/admin/stats")).status).toBe(401);
    expect((await request(ctx.app).get("/api/admin/stats").set("Cookie", "sm_admin_sid=forged")).status).toBe(401);
  });
});

describe("team (owners only)", () => {
  let owner: Awaited<ReturnType<typeof signIn>>;
  beforeEach(async () => {
    owner = await signIn(ctx.app, "silvia@example.com", "admin", "owner");
    await ctx.repo.updateAdmin(ctx.repo.state.admins[0].id, { first_name: "Silvia", last_name: "Mercado" });
  });

  it("invites a member: validated, unique, emailed, can sign in with that role", async () => {
    expect((await json(owner, "post", "/api/admin/team", { email: "nope", role: "admin" })).body.error).toBe("validation.email");
    expect((await json(owner, "post", "/api/admin/team", { email: "lu@example.com", role: "root" })).body.error).toBe("validation.role");
    expect((await json(owner, "post", "/api/admin/team", { email: "lu@example.com" })).body.error).toBe("validation.role");
    const r = await json(owner, "post", "/api/admin/team", { email: " Lu@Example.com ", first_name: "Lu", role: "content" });
    expect(r.status).toBe(201);
    expect(r.body.admin).toMatchObject({ email: "lu@example.com", first_name: "Lu", role: "content", active: true, last_login_at: null });
    expect(ctx.repo.state.admins.find((a) => a.email === "lu@example.com")!.created_by).toBe(ctx.repo.state.admins[0].id);
    const invite = lastEmailTo("lu@example.com", "admin_invite")!;
    expect(invite.html).toContain("Silvia Mercado te dio");
    expect(invite.html).toContain("Contenido");
    expect(invite.html).toContain("/admin/entrar");
    expect((await json(owner, "post", "/api/admin/team", { email: "lu@example.com", role: "admin" })).status).toBe(409);

    const lu = await signIn(ctx.app, "lu@example.com", "admin", "content");
    expect((await lu.get("/api/admin/blog")).status).toBe(200);
    expect((await lu.get("/api/admin/team")).status).toBe(403);
  });

  it("lists everyone, active first, owners first", async () => {
    await seedAdmin("z@example.com", "content");
    await seedAdmin("a@example.com", "admin", { active: false });
    await seedAdmin("b@example.com", "owner");
    const list = (await owner.get("/api/admin/team")).body.admins.map((a: any) => `${a.role}:${a.email}:${a.active}`);
    expect(list).toEqual(["owner:b@example.com:true", "owner:silvia@example.com:true", "content:z@example.com:true", "admin:a@example.com:false"]);
  });

  it("changes roles / names; deactivating signs that person out everywhere; reactivating restores sign-in", async () => {
    const id = (await json(owner, "post", "/api/admin/team", { email: "ops@example.com", role: "admin" })).body.admin.id;
    const ops = await signIn(ctx.app, "ops@example.com", "admin", "admin");
    expect((await json(owner, "patch", `/api/admin/team/${id}`, { role: "content", first_name: "  Ops  " })).body.admin).toMatchObject({ role: "content", first_name: "Ops" });
    expect((await json(owner, "patch", `/api/admin/team/${id}`, { active: "no" })).body.error).toBe("validation.invalid");
    expect((await json(owner, "patch", `/api/admin/team/${id}`, { role: "boss" })).body.error).toBe("validation.role");
    expect((await json(owner, "patch", `/api/admin/team/${id}`, { active: false })).body.admin.active).toBe(false);
    expect(ctx.repo.state.adminSessions.some((x) => x.admin_id === id)).toBe(false);
    expect((await ops.get("/api/admin/blog")).status).toBe(401);
    expect((await json(owner, "patch", `/api/admin/team/${id}`, { active: true })).body.admin.active).toBe(true);
    expect((await json(owner, "patch", "/api/admin/team/99999", { active: true })).status).toBe(404);
    expect((await json(owner, "patch", "/api/admin/team/abc", { active: true })).status).toBe(400);
  });

  it("the last active owner can't be demoted or deactivated (not even by themselves)", async () => {
    const me = ctx.repo.state.admins[0].id;
    for (const body of [{ role: "admin" }, { active: false }]) {
      const r = await json(owner, "patch", `/api/admin/team/${me}`, body);
      expect(r.status).toBe(409);
      expect(r.body.error).toBe("errors.lastOwner");
    }
    // An inactive owner doesn't count.
    await seedAdmin("old@example.com", "owner", { active: false });
    expect((await json(owner, "patch", `/api/admin/team/${me}`, { role: "admin" })).status).toBe(409);
    // With a second active owner it's allowed.
    await seedAdmin("b@example.com", "owner");
    expect((await json(owner, "patch", `/api/admin/team/${me}`, { role: "admin" })).body.admin.role).toBe("admin");
    expect((await owner.get("/api/admin/team")).status).toBe(403); // demoted themselves: team page closes
  });

  it("non-owners can't touch the team", async () => {
    const ops = await signIn(ctx.app, "ops@example.com", "admin", "admin");
    expect((await json(ops, "post", "/api/admin/team", { email: "x@example.com", role: "owner" })).status).toBe(403);
    expect((await json(ops, "patch", `/api/admin/team/${ctx.repo.state.admins[1].id}`, { role: "owner" })).status).toBe(403);
    expect(ctx.repo.state.admins.find((a) => a.email === "ops@example.com")!.role).toBe("admin");
  });
});
