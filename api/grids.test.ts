import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { GRID, gridInMemory, gridPlan, type GridEntity, type GridQuery } from "./index";
import { setupTestApp, signIn, blogWrite } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
let owner: Awaited<ReturnType<typeof signIn>>;
const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

beforeEach(async () => {
  ctx = setupTestApp();
  owner = await signIn(ctx.app, "silvia@example.com", "admin");
  const s = ctx.repo.state;
  // Leads: 30, mixed sources / statuses, spread over 30 days.
  for (let i = 0; i < 30; i++) {
    s.leads.push({ id: 1000 + i, email: `lead${String(i).padStart(2, "0")}@example.com`, first_name: i % 5 === 0 ? "María" : `Persona ${i}`, source: i % 2 ? "newsletter" : "free_chapter", status: i % 3 === 0 ? "pending" : "confirmed", nurture_step: i % 4, confirmed_at: null, created_at: ago(i), confirm_token_hash: "secret-hash", unsubscribe_token: "secret-unsub", nurture_last_at: null, unsubscribed_at: null } as any);
  }
  s.contact.push(
    { id: 1, name: "Ana", email: "ana@example.com", topic: "libro", message: "¿Hay versión 100% digital? usa_guion_bajo", status: "new", created_at: ago(1) },
    { id: 2, name: "Luis", email: "luis@example.com", topic: "consulta", message: "Quiero agendar", status: "replied", created_at: ago(2) },
  );
  s.corporate.push({ id: 3, company: "ACME", contact_name: "Paty", email: "p@acme.com", employees_range: "500+", format: "en_linea", topics: ["Ahorro"], city: "León", status: "new", created_at: ago(1) });
  s.posts.push(
    { ...blogWrite({ slug: "ahorro-101", title: "Ahorro 101", excerpt: "x", body_html: "<p>SECRET BODY</p>", published_at: ago(3) }), id: 1, body_md: "", updated_at: ago(3) },
    { ...blogWrite({ slug: "borrador", title: "Inversión para empezar", excerpt: "y", category: "inversion", status: "draft", published_at: null }), id: 2, body_md: "", updated_at: ago(1) },
  );
  s.coupons.push(
    { id: 1, code: "VERANO", description: "verano", discount_type: "percent", discount_value: 10, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true, uses_count: 3, created_at: ago(5) },
    { id: 2, code: "VIEJO", description: null, discount_type: "fixed", discount_value: 5000, applies_to: "all", product_skus: [], starts_at: null, expires_at: ago(1), max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true, uses_count: 0, created_at: ago(4) },
    { id: 3, code: "AGOTADO", description: null, discount_type: "percent", discount_value: 50, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: 2, once_per_customer: false, min_purchase_cents: null, active: true, uses_count: 2, created_at: ago(3) },
    { id: 4, code: "PAUSADO", description: null, discount_type: "percent", discount_value: 5, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: false, uses_count: 0, created_at: ago(2) },
  );
});

const get = (path: string) => owner.get(path);

describe("grid engine", () => {
  it("every spec: default sort exists; filters/sorts only from the whitelist", () => {
    for (const [entity, spec] of Object.entries(GRID) as Array<[GridEntity, (typeof GRID)[GridEntity]]>) {
      const plan = gridPlan(entity, { q: "", filters: {}, sort: "", dir: "desc", limit: 25, offset: 0, now: new Date().toISOString() });
      expect(spec.sorts[plan.sort], entity).toBeTruthy();
      const junk = gridPlan(entity, { q: "", filters: { nope: "x", ...Object.fromEntries(Object.keys(spec.filters).map((k) => [k, "'; DROP TABLE x; --"])) }, sort: "id; DROP", dir: "asc", limit: 25, offset: 0, now: new Date().toISOString() });
      expect(Object.values(junk.filters).includes("'; DROP TABLE x; --"), entity).toBe(false);
      expect(spec.sorts[junk.sort], entity).toBeTruthy();
    }
  });

  it("every filter's SQL has exactly one value per ? placeholder (and every sort/search column is plain SQL)", () => {
    const now = new Date().toISOString();
    for (const [entity, spec] of Object.entries(GRID) as Array<[GridEntity, (typeof GRID)[GridEntity]]>) {
      for (const [k, f] of Object.entries(spec.filters)) {
        for (const v of f.values.length ? f.values : ["2030-01-10"]) {
          const [clause, args] = f.sql(v, now);
          expect((clause.match(/\?/g) ?? []).length, `${entity}.${k}=${v}`).toBe(args.length);
          expect(clause, `${entity}.${k}`).not.toContain(v === "2030-01-10" ? "2030" : `'${v}'; `); // values never inlined
        }
      }
      for (const [key, [col]] of Object.entries(spec.sorts)) expect(col, `${entity} sort ${key}`).toMatch(/^[\w.(),' *+-]+$/);
      for (const [col] of spec.search) expect(col, `${entity} search`).toMatch(/^[\w.]+$/);
    }
  });

  it("in-memory pages are stable and complete (no row lost or repeated across pages)", () => {
    const all = ctx.repo.state.leads;
    const q = (offset: number): GridQuery => ({ q: "", filters: {}, sort: "step", dir: "asc", limit: 7, offset, now: new Date().toISOString() });
    const seen = [0, 7, 14, 21, 28].flatMap((o) => gridInMemory("leads", all, q(o)).rows.map((r) => r.id));
    expect(seen).toHaveLength(30);
    expect(new Set(seen).size).toBe(30);
  });
});

describe("GET /api/admin/leads", () => {
  it("pages of 25 by default with total; page 2 has the rest; secrets never leave the server", async () => {
    const p1 = await get("/api/admin/leads");
    expect(p1.body).toMatchObject({ total: 30, page: 1, page_size: 25 });
    expect(p1.body.rows).toHaveLength(25);
    expect(p1.body.leads).toEqual(p1.body.rows); // legacy key
    expect(JSON.stringify(p1.body)).not.toContain("secret");
    expect((await get("/api/admin/leads?page=2")).body.rows).toHaveLength(5);
    expect((await get("/api/admin/leads?page=99")).body).toMatchObject({ rows: [], total: 30 });
  });

  it("newest first by default; sort + direction are honored; junk sort falls back", async () => {
    expect((await get("/api/admin/leads")).body.rows[0].email).toBe("lead00@example.com");
    expect((await get("/api/admin/leads?sort=created_at&dir=asc")).body.rows[0].email).toBe("lead29@example.com");
    expect((await get("/api/admin/leads?sort=email&dir=asc")).body.rows.slice(0, 2).map((r: any) => r.email)).toEqual(["lead00@example.com", "lead01@example.com"]);
    expect((await get("/api/admin/leads?sort=password&dir=asc")).body.rows[0].email).toBe("lead00@example.com"); // unknown sort → the default sort, entirely
  });

  it("filters combine with search (case/accents as typed)", async () => {
    const r = await get("/api/admin/leads?source=newsletter&status=confirmed&page_size=100");
    expect(r.body.rows.every((l: any) => l.source === "newsletter" && l.status === "confirmed")).toBe(true);
    expect(r.body.total).toBe(r.body.rows.length);
    const maria = await get("/api/admin/leads?q=MARÍA");
    expect(maria.body.total).toBe(6);
    expect((await get("/api/admin/leads?q=lead07")).body.rows.map((l: any) => l.email)).toEqual(["lead07@example.com"]);
    expect((await get("/api/admin/leads?source=hacker")).body.total).toBe(30); // invalid filter ignored
  });

  it("page_size is capped at 100 and garbage paging falls back", async () => {
    expect((await get("/api/admin/leads?page_size=100000")).body.page_size).toBe(100);
    expect((await get("/api/admin/leads?page=-3&page_size=abc")).body).toMatchObject({ page: 1, page_size: 25 });
  });

  it("CSV exports every matching row (not just the page), formula-safe, with BOM", async () => {
    ctx.repo.state.leads[0].first_name = "=HYPERLINK(1)";
    const r = await get("/api/admin/leads?format=csv&source=free_chapter&page=2");
    expect(r.headers["content-type"]).toContain("text/csv");
    expect(r.headers["content-disposition"]).toMatch(/leads-\d{4}-\d{2}-\d{2}\.csv/);
    const lines = r.text.replace(/^﻿/, "").split("\n");
    expect(lines[0]).toBe("email,nombre,origen,estado,correos_enviados,confirmado,creado");
    expect(lines).toHaveLength(16); // header + 15 free_chapter
    expect(r.text).toContain("'=HYPERLINK(1)");
    expect((await get("/api/admin/leads.csv?status=pending")).text.split("\n")).toHaveLength(11);
  });
});

describe("other lists", () => {
  it("messages: contact vs corporate, 'new' counts for the tab badges, LIKE wildcards are literal", async () => {
    const c = await get("/api/admin/messages");
    expect(c.body.rows.map((m: any) => m.name)).toEqual(["Ana", "Luis"]);
    expect(c.headers["x-new-contact"]).toBe("1");
    expect(c.headers["x-new-corporate"]).toBe("1");
    expect((await get("/api/admin/messages?type=corporate")).body.rows[0].company).toBe("ACME");
    expect((await get("/api/admin/messages?status=replied")).body.rows.map((m: any) => m.name)).toEqual(["Luis"]);
    expect((await get("/api/admin/messages?q=100%25")).body.total).toBe(1);
    expect((await get("/api/admin/messages?q=a_r")).body.total).toBe(0); // "_" is literal, not "any character" (would match "agendar")
    expect((await get("/api/admin/messages?q=n_b")).body.total).toBe(1);
  });

  it("blog: list never carries the post body; status + category filters; title search", async () => {
    const r = await get("/api/admin/blog");
    expect(r.body.rows.map((p: any) => p.slug)).toEqual(["borrador", "ahorro-101"]); // last edited first
    expect(JSON.stringify(r.body)).not.toContain("SECRET BODY");
    expect((await get("/api/admin/blog?status=draft")).body.rows.map((p: any) => p.slug)).toEqual(["borrador"]);
    expect((await get("/api/admin/blog?category=ahorro&q=101")).body.total).toBe(1);
  });

  it("coupons: live / expired / used up / paused states", async () => {
    const codes = async (state: string) => (await get(`/api/admin/coupons?state=${state}`)).body.rows.map((c: any) => c.code);
    expect(await codes("live")).toEqual(["VERANO"]);
    expect(await codes("expired")).toEqual(["VIEJO"]);
    expect(await codes("used_up")).toEqual(["AGOTADO"]);
    expect(await codes("inactive")).toEqual(["PAUSADO"]);
    expect((await get("/api/admin/coupons?sort=uses&dir=desc")).body.rows[0].code).toBe("VERANO");
  });

  it("team: search + role filter; deactivated people sort last", async () => {
    const lu = await ctx.repo.createAdmin({ email: "lu@example.com", first_name: "Lu", last_name: null, role: "content", created_by: null });
    await ctx.repo.updateAdmin(lu.id, { active: false });
    await ctx.repo.createAdmin({ email: "ops@example.com", first_name: null, last_name: null, role: "admin", created_by: null });
    expect((await get("/api/admin/team")).body.rows.map((a: any) => a.email)).toEqual(["silvia@example.com", "ops@example.com", "lu@example.com"]);
    expect((await get("/api/admin/team?role=admin")).body.rows.map((a: any) => a.email)).toEqual(["ops@example.com"]);
    expect((await get("/api/admin/team?active=no")).body.rows.map((a: any) => a.email)).toEqual(["lu@example.com"]);
    expect((await get("/api/admin/team?q=OPS")).body.total).toBe(1);
  });

  it("orders hide abandoned checkouts by default; 'all' shows them; date range is Mexico City days", async () => {
    const s = ctx.repo.state;
    const base = { user_id: 1, kind: "book", subtotal_cents: 2900, shipping_cents: 0, total_cents: 2900, coupon_id: null, coupon_code: null, discount_cents: 0, contact_email: "x@example.com", contact_phone: null, shipping: null, carrier: null, tracking_number: null, shipped_at: null, needs_invoice: false, invoice: null, invoice_sent_at: null, stripe_session_id: null, stripe_payment_intent: null, stripe_subscription_id: null, payment_method: "card", paid_at: null, notes: null } as const;
    s.orders.push(
      { ...base, id: 1, order_number: "SM-PAID", status: "fulfilled", contact_name: "Ana", created_at: "2030-01-10T15:00:00.000Z" } as any,
      { ...base, id: 2, order_number: "SM-ABAND", status: "expired", contact_name: "Beto", created_at: "2030-01-11T05:30:00.000Z" } as any, // 10 Jan 23:30 in CDMX
      { ...base, id: 3, order_number: "SM-SHIP", status: "paid", contact_name: "Caro", shipping: { street: "x" }, created_at: "2030-01-12T15:00:00.000Z" } as any,
    );
    const nums = async (qs: string) => (await get(`/api/admin/orders?${qs}`)).body.rows.map((o: any) => o.order_number);
    expect(await nums("")).toEqual(["SM-SHIP", "SM-PAID"]);
    expect(await nums("status=all")).toEqual(["SM-SHIP", "SM-ABAND", "SM-PAID"]);
    expect(await nums("status=to_ship")).toEqual(["SM-SHIP"]);
    expect(await nums("status=all&from=2030-01-10&to=2030-01-10")).toEqual(["SM-ABAND", "SM-PAID"]);
    expect(await nums("status=all&from=2030-02-30")).toHaveLength(3); // impossible date ignored
    expect(await nums("q=caro")).toEqual(["SM-SHIP"]);
    const csv = await get("/api/admin/orders?format=csv&status=all");
    expect(csv.text.split("\n")[0]).toContain("pedido,fecha,estado,cliente");
  });

  it("every grid needs the right role", async () => {
    const content = await signIn(ctx.app, "editor@example.com", "admin", "content");
    expect((await content.get("/api/admin/leads?format=csv")).status).toBe(403);
    expect((await content.get("/api/admin/blog?q=x")).status).toBe(200);
    expect((await request(ctx.app).get("/api/admin/orders?format=csv")).status).toBe(401);
  });
});
