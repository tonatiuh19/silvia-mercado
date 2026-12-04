import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { json, setupTestApp, signIn } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
let admin: Awaited<ReturnType<typeof signIn>>;

beforeAll(() => {
  process.env.ADMIN_EMAILS = "silvia@example.com";
});
afterAll(() => {
  delete process.env.ADMIN_EMAILS;
});
beforeEach(async () => {
  ctx = setupTestApp();
  admin = await signIn(ctx.app, "silvia@example.com", "admin");
});

describe("admin: products", () => {
  it("updates price with Stripe's MXN minimum", async () => {
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 500 })).body.error).toBe("validation.price");
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 29.5 })).body.error).toBe("validation.price");
    const ok = await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 3900, features: ["PDF", "", "EPUB"], active: false });
    expect(ok.body.product).toMatchObject({ price_cents: 3900, features: ["PDF", "EPUB"], active: false });
    expect((await json(admin, "patch", "/api/admin/products/nope", { price_cents: 3900 })).status).toBe(404);
  });
});

describe("admin: settings", () => {
  it("validates URLs, emails, numbers and normalizes WhatsApp", async () => {
    expect((await json(admin, "put", "/api/admin/settings", { meeting_url: "http://insecure" })).body.error).toBe("validation.url");
    expect((await json(admin, "put", "/api/admin/settings", { contact_email: "nope" })).body.error).toBe("validation.email");
    expect((await json(admin, "put", "/api/admin/settings", { booking_min_notice_hours: "abc" })).body.error).toBe("validation.number");
    const ok = await json(admin, "put", "/api/admin/settings", { whatsapp_number: "+52 1 55 1234 5678", meeting_url: "https://meet.google.com/abc", unknown_key: "x" });
    expect(ok.body.settings).toMatchObject({ whatsapp_number: "5215512345678", meeting_url: "https://meet.google.com/abc" });
    expect(ctx.repo.state.settings).not.toHaveProperty("unknown_key");
  });
});

describe("admin: blog", () => {
  it("creates, enforces unique slugs, keeps publish date, deletes", async () => {
    const body = { title: "Cómo ahorrar", excerpt: "Tips", body_md: "## Paso 1", category: "ahorro", status: "published" };
    const a = await json(admin, "post", "/api/admin/blog", body);
    expect(a.status).toBe(201);
    expect(a.body.post.slug).toBe("como-ahorrar");
    expect((await json(admin, "post", "/api/admin/blog", body)).body.error).toBe("errors.slugTaken");
    const firstPublished = a.body.post.published_at;
    const edited = await json(admin, "put", `/api/admin/blog/${a.body.post.id}`, { ...body, excerpt: "Nuevo" });
    expect(edited.body.post).toMatchObject({ excerpt: "Nuevo", published_at: firstPublished });
    const draft = await json(admin, "put", `/api/admin/blog/${a.body.post.id}`, { ...body, status: "draft" });
    expect(draft.body.post.published_at).toBeNull();
    expect((await json(admin, "delete", `/api/admin/blog/${a.body.post.id}`)).status).toBe(200);
    expect((await json(admin, "delete", `/api/admin/blog/${a.body.post.id}`)).status).toBe(404);
  });
});

describe("admin: testimonials", () => {
  it("only real, permitted testimonials can be published", async () => {
    expect((await json(admin, "post", "/api/admin/testimonials", { first_name: "Ana", quote: "Excelente asesoría", published: true })).body.error).toBe("validation.testimonialPermission");
    const ok = await json(admin, "post", "/api/admin/testimonials", { first_name: "Ana", city: "CDMX", quote: "Excelente asesoría", published: true, permission_confirmed: true });
    expect(ok.status).toBe(201);
    expect((await request(ctx.app).get("/api/public/site")).body.testimonials).toHaveLength(1);
  });
});

describe("admin: leads + messages", () => {
  it("exports leads as CSV with formula injection neutralized", async () => {
    await ctx.repo.createLead({ email: "=cmd@example.com", first_name: "=HYPERLINK(\"x\")", source: "newsletter", status: "confirmed", confirm_token_hash: null, unsubscribe_token: "u1", confirmed_at: new Date().toISOString(), ip: null });
    const csv = await admin.get("/api/admin/leads.csv");
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain("'=cmd@example.com");
    expect(csv.text).toContain(`"'=HYPERLINK(""x"")"`);
    const leads = await admin.get("/api/admin/leads");
    expect(leads.body.leads[0]).not.toHaveProperty("unsubscribe_token");
  });

  it("updates message status with validation", async () => {
    const id = await ctx.repo.createContactMessage({ name: "Ana", email: "ana@example.com", topic: "libro", message: "Hola Silvia, una duda", ip: null });
    expect((await json(admin, "patch", `/api/admin/contact/${id}`, { status: "spam" })).status).toBe(400);
    expect((await json(admin, "patch", `/api/admin/contact/${id}`, { status: "replied" })).status).toBe(200);
    expect((await json(admin, "patch", `/api/admin/contact/abc`, { status: "replied" })).body.error).toBe("errors.invalidId");
    const m = await admin.get("/api/admin/messages");
    expect(m.body.contact[0].status).toBe("replied");
  });

  it("stats count the month's paid orders", async () => {
    const r = await admin.get("/api/admin/stats");
    expect(r.body.stats).toMatchObject({ revenue_month_cents: 0, orders_paid_month: 0, messages_new: 0 });
  });
});
