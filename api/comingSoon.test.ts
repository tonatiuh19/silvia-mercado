import { randomUUID } from "crypto";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as shared from "../shared/comingSoon";
import { __testSetComingSoonPage, __testSetDistHtml, isComingSoonAllowed, runNurture, signPreviewToken, verifyPreviewToken } from "./index";
import { json, lastEmailTo, setupTestApp } from "./testHelpers";

const TEASER = "<!doctype html><html><head><meta name=\"sm-coming-soon\" content=\"1\" /></head><body><h1>Próximamente</h1></body></html>";
const ENV_KEYS = ["COMING_SOON", "COMING_SOON_PASSWORD", "COMING_SOON_SECRET"] as const;
let ctx: ReturnType<typeof setupTestApp>;

/** Generated per run: no credential-looking literals in the repo (secret scanners). */
const PREVIEW_PW = `t-${randomUUID()}`;
const lock = (password = PREVIEW_PW) => {
  process.env.COMING_SOON = "true";
  process.env.COMING_SOON_PASSWORD = password;
};
const previewCookie = (res: request.Response) => (res.headers["set-cookie"] as unknown as string[] | undefined)?.find((c) => c.startsWith("sm_preview="));
const cookieValue = (c: string) => c.split(";")[0];

beforeEach(() => {
  ctx = setupTestApp();
  __testSetComingSoonPage(TEASER);
});
afterEach(() => {
  for (const k of ENV_KEYS) delete process.env[k];
  __testSetComingSoonPage(null);
});

const PAGE = "<!doctype html><html><head><title>Libro</title></head><body><h1>Finanzas Felices</h1></body></html>";

describe("pages (served by the function: no edge middleware needed)", () => {
  beforeEach(() => {
    __testSetDistHtml("libro/index.html", PAGE);
    __testSetDistHtml("index.html", PAGE);
    __testSetDistHtml("app.html", "<html>app</html>");
  });
  afterEach(() => {
    for (const n of ["libro/index.html", "index.html", "app.html"]) __testSetDistHtml(n, null);
  });

  it("locked: every page is the teaser (503, noindex, never cached); the real HTML never leaks", async () => {
    lock();
    for (const path of ["/", "/libro", "/admin", "/cuenta/pedidos", "/no-existe", "/libro/comprar"]) {
      const r = await request(ctx.app).get(path);
      expect(r.status, path).toBe(503);
      expect(r.text).toContain("Próximamente");
      expect(r.text).not.toContain("Finanzas Felices</h1>");
      expect(r.headers["cache-control"]).toBe("no-store");
    }
  });

  it("locked + preview cookie: real page, but private (the CDN must not cache it for everyone)", async () => {
    lock();
    const r = await request(ctx.app).get("/libro").set("Cookie", `sm_preview=${signPreviewToken()}`);
    expect(r.status).toBe(200);
    expect(r.text).toContain("Finanzas Felices</h1>");
    expect(r.headers["cache-control"]).toBe("private, no-store");
  });

  it("unlocked: public pages cached at the edge, private ones noindex + no-store", async () => {
    const pub = await request(ctx.app).get("/libro");
    expect(pub.status).toBe(200);
    expect(pub.headers["cache-control"]).toContain("s-maxage=600");
    expect(pub.headers["x-robots-tag"]).toBeUndefined();
    const priv = await request(ctx.app).get("/cuenta/pedidos");
    expect(priv.text).toBe("<html>app</html>");
    expect(priv.headers["x-robots-tag"]).toContain("noindex");
    expect(priv.headers["cache-control"]).toContain("no-store");
  });
});

describe("flag", () => {
  it.each(["true", "TRUE", "1", "on", "yes", " true "])("COMING_SOON=%j locks", async (v) => {
    process.env.COMING_SOON = v;
    expect((await request(ctx.app).get("/api/public/site")).status).toBe(503);
  });
  it.each(["", "false", "0", "off", "nope"])("COMING_SOON=%j leaves the site open", async (v) => {
    process.env.COMING_SOON = v;
    expect((await request(ctx.app).get("/api/public/site")).status).toBe(200);
    expect((await request(ctx.app).get("/api/coming-soon/status")).body).toEqual({ enabled: false, unlocked: false });
    expect((await request(ctx.app).get("/api/coming-soon/page")).headers.location).toBe("/");
    expect((await json(request(ctx.app), "post", "/api/coming-soon/unlock", { password: "x" })).status).toBe(200);
  });
});

describe("while locked", () => {
  beforeEach(() => lock());

  it("APIs answer 503 errors.comingSoon (temporary, not indexed)", async () => {
    for (const path of ["/api/public/site", "/api/public/blog", "/api/auth/me", "/api/admin/orders"]) {
      const r = await request(ctx.app).get(path);
      expect(r.status, path).toBe(503);
      expect(r.body.error).toBe("errors.comingSoon");
      expect(r.headers["retry-after"]).toBe("86400");
    }
    // Sign-in and checkout too: nobody buys or books on a locked site.
    expect((await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "a@b.com" })).status).toBe(503);
    expect((await json(request(ctx.app), "post", "/api/checkout", { sku: "book-digital" })).status).toBe(503);
  });

  it("server-rendered pages (blog, sitemap) show the teaser with 503 + noindex", async () => {
    for (const path of ["/blog", "/blog/ahorro-101", "/sitemap.xml"]) {
      const r = await request(ctx.app).get(path);
      expect(r.status, path).toBe(503);
      expect(r.text).toContain("Próximamente");
      expect(r.headers["x-robots-tag"]).toContain("noindex");
      expect(r.headers["cache-control"]).toBe("no-store");
    }
    expect((await request(ctx.app).get("/api/coming-soon/page")).status).toBe(503);
  });

  it("falls back to a branded page if proximamente.html wasn't bundled", async () => {
    __testSetComingSoonPage(null);
    const r = await request(ctx.app).get("/blog");
    expect(r.status).toBe(503);
    expect(r.text).toContain("<h1");
    expect(r.text).toContain("noindex");
  });

  it("keeps the plumbing open: health, Stripe webhooks, crons", async () => {
    expect((await request(ctx.app).get("/api/health")).status).toBe(200);
    expect((await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").send("{}")).status).not.toBe(503);
    expect((await request(ctx.app).get("/api/cron/daily")).status).not.toBe(503);
  });

  it("wrong / empty / non-string passwords are rejected without a cookie", async () => {
    for (const password of ["mal", "", PREVIEW_PW.toUpperCase(), 123, null, [PREVIEW_PW]]) {
      const r = await json(request(ctx.app), "post", "/api/coming-soon/unlock", { password });
      expect(r.status, JSON.stringify(password)).toBe(401);
      expect(r.body.error).toBe("errors.previewPassword");
      expect(previewCookie(r)).toBeUndefined();
    }
  });

  it("no password configured → unlocking is impossible (fails closed)", async () => {
    delete process.env.COMING_SOON_PASSWORD;
    const r = await json(request(ctx.app), "post", "/api/coming-soon/unlock", { password: "" });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe("errors.previewNotConfigured");
    expect((await request(ctx.app).get("/api/public/site")).status).toBe(503);
  });

  it("right password → 30-day HttpOnly cookie → whole site works; lock clears it", async () => {
    const agent = request.agent(ctx.app);
    const r = await agent.post("/api/coming-soon/unlock").set("Content-Type", "application/json").send({ password: `  ${PREVIEW_PW} ` });
    expect(r.status).toBe(200);
    const c = previewCookie(r)!;
    expect(c).toMatch(/HttpOnly/);
    expect(c).toMatch(/SameSite=Lax/);
    expect(c).toMatch(/Max-Age=2592000/);
    expect((await agent.get("/api/public/site")).status).toBe(200);
    expect((await agent.get("/api/coming-soon/status")).body).toEqual({ enabled: true, unlocked: true });
    expect((await agent.get("/blog")).status).toBe(200);

    const out = await agent.post("/api/coming-soon/lock").set("Content-Type", "application/json").send({});
    expect(previewCookie(out)).toMatch(/Max-Age=0/);
    expect((await agent.get("/api/public/site")).status).toBe(503);
  });

  it("forged, tampered and expired cookies don't pass", async () => {
    const good = signPreviewToken()!;
    const [exp, sig] = good.split(".");
    const flip = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    const expired = signPreviewToken(Date.now() - 31 * 86400_000)!;
    for (const token of ["1", "x.y", `${exp}.${flip}`, `${Number(exp) + 999}.${sig}`, expired, `${good}x`, ""]) {
      const r = await request(ctx.app).get("/api/public/site").set("Cookie", `sm_preview=${token}`);
      expect(r.status, token).toBe(503);
    }
    expect((await request(ctx.app).get("/api/public/site").set("Cookie", `other=1; sm_preview=${good}`)).status).toBe(200);
  });

  it("changing the password (or the secret) revokes every preview cookie", async () => {
    const token = signPreviewToken()!;
    expect(verifyPreviewToken(token)).toBe(true);
    process.env.COMING_SOON_PASSWORD = `${PREVIEW_PW}-2`;
    expect(verifyPreviewToken(token)).toBe(false);
    process.env.COMING_SOON_PASSWORD = PREVIEW_PW;
    process.env.COMING_SOON_SECRET = `${PREVIEW_PW}-rotated`;
    expect(verifyPreviewToken(token)).toBe(false);
  });

  it("old email links still work while locked and land on the teaser; nurture waits for launch", async () => {
    delete process.env.COMING_SOON;
    await json(request(ctx.app), "post", "/api/leads", { email: "lu@example.com", first_name: "Lu" });
    lock();
    const token = /token=([A-Za-z0-9_-]+)/.exec(lastEmailTo("lu@example.com", "lead_confirm")!.html)![1];
    expect((await request(ctx.app).get(`/api/leads/confirm?token=${token}`)).headers.location).toBe("/");
    expect(lastEmailTo("lu@example.com", "free_chapter")).toBeTruthy();
    ctx.repo.state.leads[0].confirmed_at = new Date(Date.now() - 30 * 86400_000).toISOString();
    expect(await runNurture(new Date())).toBe(0);
    delete process.env.COMING_SOON;
    expect(await runNurture(new Date())).toBe(1);
    lock();
    expect((await request(ctx.app).get(`/api/leads/unsubscribe?token=${ctx.repo.state.leads[0].unsubscribe_token}`)).headers.location).toBe("/");
    expect((await request(ctx.app).get("/api/leads/confirm?token=nope")).headers.location).toBe("/confirmacion?estado=invalido");
  });

  it("no forms on the teaser: new sign-ups are locked too", async () => {
    expect((await json(request(ctx.app), "post", "/api/leads", { email: "x@example.com" })).status).toBe(503);
  });
});

describe("dev-server gate (shared/comingSoon.ts) ↔ API stay in lockstep", () => {
  const env = () => process.env as Record<string, string | undefined>;
  beforeEach(() => lock());

  it("tokens signed by either side verify on the other", async () => {
    const fromEdge = (await shared.signPreviewToken(env()))!;
    expect(verifyPreviewToken(fromEdge)).toBe(true);
    expect(await shared.verifyPreviewToken(env(), signPreviewToken()!)).toBe(true);
    expect(await shared.verifyPreviewToken(env(), fromEdge, Date.now() + 31 * 86400_000)).toBe(false);
  });

  it.each([
    "/", "/libro", "/admin", "/cuenta/pedidos", "/blog/x", "/sitemap.xml", "/robots.txt", "/favicon.svg", "/favicon.ico", "/apple-touch-icon.png", "/icon-512.png", "/site.webmanifest",
    "/assets/index-abc.js", "/images/og-libro.jpg", "/api/health", "/api/healthz", "/api/leads", "/api/leads/confirm", "/api/leads/unsubscribe", "/api/leads/export",
    "/api/webhooks/stripe", "/api/cron/daily", "/api/coming-soon/unlock", "/api/public/site", "/api/admin/leads", "/proximamente.html", "/index.html", "/app.html",
  ])("same allowlist for %s", (p) => {
    expect(shared.isComingSoonAllowed(p)).toBe(isComingSoonAllowed(p));
  });

  it("the allowlist never opens real content", () => {
    for (const p of ["/", "/libro", "/admin", "/blog", "/sitemap.xml", "/api/public/site", "/api/leads", "/api/leads/export", "/api/admin/leads", "/index.html", "/app.html", "/libro/index.html"]) expect(shared.isComingSoonAllowed(p), p).toBe(false);
  });

  it("decision helper", async () => {
    expect(await shared.comingSoonDecision(env(), "/admin", null)).toBe("page");
    expect(await shared.comingSoonDecision(env(), "/api/admin/leads", "")).toBe("api");
    expect(await shared.comingSoonDecision({ COMING_SOON: "true" }, "/", `sm_preview=${await shared.signPreviewToken(env())}`)).toBe("page"); // no password configured
  });
});
