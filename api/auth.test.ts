import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __testGetEmailDryRuns } from "./index";
import { json, lastEmailTo, setupTestApp, signIn, seedAdmin } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
beforeEach(() => {
  ctx = setupTestApp();
});
afterEach(() => {
});

describe("passwordless OTP auth", () => {
  it("creates the account on first request, emails a code and signs in", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const me = await agent.get("/api/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({ email: "ana@example.com", role: "customer" });
    expect(ctx.repo.state.otps[0].code_hash).toHaveLength(64);
    // The code itself is never stored.
    expect(JSON.stringify(ctx.repo.state.otps)).not.toContain(/^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1]);
  });

  it("normalizes email case", async () => {
    await signIn(ctx.app, "Ana@Example.COM");
    expect(ctx.repo.state.users.map((u) => u.email)).toEqual(["ana@example.com"]);
  });

  it("rejects a wrong code and locks after 5 attempts", async () => {
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const code = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) {
      const r = await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code: wrong, actor: "customer" });
      expect(r.status).toBe(400);
      expect(r.body.error).toBe("validation.otpInvalid");
    }
    const locked = await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code, actor: "customer" });
    expect(locked.status).toBe(429);
    expect(locked.body.error).toBe("errors.otpLocked");
  });

  it("a code works only once", async () => {
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const code = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code, actor: "customer" })).status).toBe(200);
    const again = await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code, actor: "customer" });
    expect(again.status).toBe(400);
    expect(again.body.error).toBe("validation.otpExpired");
  });

  it("limits how many codes can be requested", async () => {
    for (let i = 0; i < 5; i++) expect((await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" })).status).toBe(200);
    const r = await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    expect(r.status).toBe(429);
    expect(r.body.error).toBe("errors.tooManyCodes");
  });

  it("rejects invalid email and non-JSON posts", async () => {
    expect((await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "nope", actor: "customer" })).body.error).toBe("validation.email");
    const form = await request(ctx.app).post("/api/auth/otp/request").type("form").send("email=ana@example.com");
    expect(form.status).toBe(415);
  });

  it("silently ignores the honeypot", async () => {
    const r = await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "bot@example.com", actor: "customer", website: "http://spam" });
    expect(r.status).toBe(200);
    expect(ctx.repo.state.users).toHaveLength(0);
    expect(__testGetEmailDryRuns()).toHaveLength(0);
  });

  it("admin sign-in only for active staff in the admins table, without revealing who is staff", async () => {
    for (const email of ["intruso@example.com", "ex@example.com"]) {
      if (email === "ex@example.com") await seedAdmin(email, "admin", { active: false });
      const r = await json(request(ctx.app), "post", "/api/auth/otp/request", { email, actor: "admin" });
      expect(r.status).toBe(200);
      expect(r.body).toEqual({ sent: true });
      expect(lastEmailTo(email)).toBeUndefined();
      expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email, code: "123456", actor: "admin" })).body.error).toBe("validation.otpInvalid");
    }
    expect(ctx.repo.state.users).toHaveLength(0); // staff sign-in never creates customer rows

    const agent = await signIn(ctx.app, "silvia@example.com", "admin");
    expect((await agent.get("/api/auth/me?actor=admin")).body.user).toMatchObject({ email: "silvia@example.com", role: "owner" });
    expect((await agent.get("/api/admin/stats")).status).toBe(200);
  });

  it("customer sessions can't reach admin routes", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await agent.get("/api/admin/stats")).status).toBe(401);
    expect((await request(ctx.app).get("/api/admin/stats")).status).toBe(401);
  });

  it("logout ends the session", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/auth/logout", { actor: "customer" });
    expect((await agent.get("/api/auth/me")).status).toBe(401);
  });

  it("profile update validates phone and names", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await json(agent, "patch", "/api/me/profile", { first_name: "Ana", last_name: "", phone: "" })).body.error).toBe("validation.nameRequired");
    expect((await json(agent, "patch", "/api/me/profile", { first_name: "Ana", last_name: "López", phone: "123" })).body.error).toBe("validation.phone");
    const ok = await json(agent, "patch", "/api/me/profile", { first_name: "Ana", last_name: "López", phone: "5512345678" });
    expect(ok.body.user).toMatchObject({ first_name: "Ana", phone: "+525512345678" });
  });
});
