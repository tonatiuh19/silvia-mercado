import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __testGetEmailDryRuns, runNurture } from "./index";
import { json, lastEmailTo, setupTestApp } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ free_chapter_url: "https://files.example.com/capitulo-1.pdf", admin_notify_email: "silvia@example.com" });
});
afterEach(() => {
  delete process.env.ADMIN_EMAILS;
});

describe("free chapter funnel (double opt-in)", () => {
  it("pending → confirm link → chapter email → nurture → unsubscribe", async () => {
    const r = await json(request(ctx.app), "post", "/api/leads", { email: "Ana@Example.com", first_name: "Ana", source: "free_chapter" });
    expect(r.status).toBe(202);
    expect(r.body.status).toBe("pending");
    // Nothing is delivered until the email is confirmed.
    expect(lastEmailTo("ana@example.com", "free_chapter")).toBeUndefined();

    const confirm = lastEmailTo("ana@example.com", "lead_confirm")!;
    const token = /token=([A-Za-z0-9_-]+)/.exec(confirm.html)![1];
    const c = await request(ctx.app).get(`/api/leads/confirm?token=${token}`);
    expect(c.status).toBe(302);
    expect(c.headers.location).toBe("/confirmacion?estado=ok&origen=free_chapter");
    expect(lastEmailTo("ana@example.com", "free_chapter")!.html).toContain("capitulo-1.pdf");

    // Re-using the link is harmless.
    const again = await request(ctx.app).get(`/api/leads/confirm?token=${token}`);
    expect(again.headers.location).toBe("/confirmacion?estado=invalido");

    // Nurture: step 1 after 2 days, then nothing until the next gap.
    const lead = ctx.repo.state.leads[0];
    lead.confirmed_at = new Date(Date.now() - 3 * 86400_000).toISOString();
    expect(await runNurture(new Date())).toBe(1);
    expect(await runNurture(new Date())).toBe(0);
    expect(lastEmailTo("ana@example.com", "nurture_1")).toBeTruthy();

    const unsub = /unsubscribe\?token=([A-Za-z0-9_-]+)/.exec(lastEmailTo("ana@example.com", "nurture_1")!.html)![1];
    const u = await request(ctx.app).get(`/api/leads/unsubscribe?token=${unsub}`);
    expect(u.headers.location).toBe("/confirmacion?estado=baja");
    lead.nurture_last_at = new Date(Date.now() - 30 * 86400_000).toISOString();
    expect(await runNurture(new Date())).toBe(0);
  });

  it("confirmed contacts get the chapter immediately", async () => {
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "free_chapter" });
    ctx.repo.state.leads[0].status = "confirmed";
    const r = await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "free_chapter" });
    expect(r.body.status).toBe("confirmed");
    expect(lastEmailTo("ana@example.com", "free_chapter")).toBeTruthy();
  });

  it("validates email and ignores bots", async () => {
    expect((await json(request(ctx.app), "post", "/api/leads", { email: "x", source: "newsletter" })).status).toBe(400);
    await json(request(ctx.app), "post", "/api/leads", { email: "bot@example.com", source: "newsletter", website: "spam" });
    expect(ctx.repo.state.leads).toHaveLength(0);
  });
});

describe("contact + corporate", () => {
  it("stores the message, auto-replies and notifies Silvia", async () => {
    const r = await json(request(ctx.app), "post", "/api/contact", { name: "Ana", email: "ana@example.com", topic: "consulta", message: "Quiero una asesoría para mi familia" });
    expect(r.status).toBe(201);
    expect(ctx.repo.state.contact[0]).toMatchObject({ topic: "consulta", status: "new" });
    expect(lastEmailTo("ana@example.com", "contact_autoreply")).toBeTruthy();
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.html).toContain("Quiero una asesoría");
  });

  it("corporate request with validation", async () => {
    const bad = await json(request(ctx.app), "post", "/api/corporate", { company: "ACME" });
    expect(bad.status).toBe(400);
    const ok = await json(request(ctx.app), "post", "/api/corporate", {
      company: "ACME", contact_name: "Luis", email: "luis@example.com", employees_range: "201-500", format: "presencial", topics: ["Ahorro"], city: "Monterrey", tentative_date: "2027-05-10",
    });
    expect(ok.status).toBe(201);
    expect(ctx.repo.state.corporate[0]).toMatchObject({ company: "ACME", tentative_date: "2027-05-10" });
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.subject).toContain("ACME");
  });

  it("escapes HTML in admin notifications", async () => {
    await json(request(ctx.app), "post", "/api/contact", { name: "<script>x</script>", email: "ana@example.com", topic: "otro", message: "<img src=x onerror=alert(1)>" });
    const html = lastEmailTo("silvia@example.com", "admin_notice")!.html;
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x");
  });
});

describe("public content", () => {
  it("site payload only exposes active products, published testimonials and public settings", async () => {
    await ctx.repo.setSettings({ whatsapp_number: "+52 1 55 1234 5678", asset_pdf_url: "https://secret.example.com/libro.pdf" });
    await ctx.repo.createTestimonial({ first_name: "Ana", city: "CDMX", quote: "Gran experiencia con Silvia", photo_url: null, permission_confirmed: true, published: true, sort_order: 0 });
    await ctx.repo.createTestimonial({ first_name: "Draft", city: null, quote: "Borrador sin permiso", photo_url: null, permission_confirmed: false, published: false, sort_order: 1 });
    ctx.repo.state.products.find((p) => p.sku === "svc-vip")!.active = false;
    const r = await request(ctx.app).get("/api/public/site");
    expect(r.body.products.map((p: any) => p.sku)).not.toContain("svc-vip");
    expect(r.body.testimonials.map((t: any) => t.first_name)).toEqual(["Ana"]);
    expect(r.body.settings.whatsapp_number).toBe("5215512345678");
    expect(JSON.stringify(r.body)).not.toContain("secret.example.com");
  });

  it("blog: drafts are hidden, sitemap lists published posts", async () => {
    await ctx.repo.createBlogPost({ slug: "ahorro-101", title: "Ahorro 101", excerpt: "x", body_md: "y", category: "ahorro", cover_url: null, cta: "libro", status: "published", published_at: new Date().toISOString() });
    await ctx.repo.createBlogPost({ slug: "borrador", title: "Borrador", excerpt: "x", body_md: "y", category: "ahorro", cover_url: null, cta: "libro", status: "draft", published_at: null });
    expect((await request(ctx.app).get("/api/public/blog")).body.posts.map((p: any) => p.slug)).toEqual(["ahorro-101"]);
    expect((await request(ctx.app).get("/api/public/blog/borrador")).status).toBe(404);
    expect((await request(ctx.app).get("/api/public/blog/ahorro-101")).body.post.body_md).toBe("y");
    const sm = await request(ctx.app).get("/sitemap.xml");
    expect(sm.text).toContain("/blog/ahorro-101");
    expect(sm.text).not.toContain("borrador");
  });

  it("unknown API routes are JSON 404s", async () => {
    const r = await request(ctx.app).get("/api/nope");
    expect(r.status).toBe(404);
    expect(r.body.error).toBe("errors.notFound");
    expect(__testGetEmailDryRuns()).toHaveLength(0);
  });
});
