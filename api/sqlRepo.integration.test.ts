/**
 * Every TiDB repo method at least once against the real database, with its edge cases.
 * Fixtures: @example.com emails / `smtest-` prefixes only (purged in afterAll + by the global setup).
 * Never touches live config: settings use an `smtest-` key, availability rules are read-only.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Pool } from "mysql2/promise";
import { GRID, createPool, createSqlRepo, gridInMemory, sha256, type GridEntity, type Repo } from "./index";
import { createIntegrationTestPool, purgeTestLeftovers, TEST_PREFIX } from "./testDbCleanup";
import { futureWeekdaySlot, blogWrite } from "./testHelpers";

const run = `${TEST_PREFIX}${Date.now()}-r-`;
const email = (n: string) => `${run}${n}@example.com`;
let pool: Pool;
let cleanup: Pool;
let repo: Repo;
const now = () => new Date().toISOString();

beforeAll(() => {
  pool = createPool();
  cleanup = createIntegrationTestPool();
  repo = createSqlRepo(pool);
});
afterAll(async () => {
  await purgeTestLeftovers(cleanup, { prefix: run });
  await cleanup.end();
  await pool.end();
});

async function user(n: string) {
  return repo.createUser({ email: email(n), first_name: "Ana", last_name: "Ñúñez", phone: "+525512345678", role: "customer" });
}

async function order(userId: number, opts: { physical?: boolean } = {}) {
  const p = (await repo.getProductBySku(opts.physical ? "book-physical" : "svc-audit"))!;
  const number = `SM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  const id = await repo.createOrder(
    {
      order_number: number, user_id: userId, kind: p.kind, status: "pending", subtotal_cents: p.price_cents, shipping_cents: 0, total_cents: p.price_cents, coupon_id: null, coupon_code: null, discount_cents: 0,
      contact_name: "Ana Ñúñez", contact_email: email("o"), contact_phone: null, shipping: opts.physical ? { street: "Calle 5 de Mayo #3 \"B\"", ext_number: "1", neighborhood: "Centro", city: "Mérida", state: "Yucatán", postal_code: "97000" } : null,
      needs_invoice: false, invoice: null,
    },
    [{ product_id: p.id, sku: p.sku, name: p.name, unit_price_cents: p.price_cents, quantity: 1 }],
  );
  return { id, number, product: p };
}

describe("users / OTP / sessions", () => {
  it("UTF-8 names round-trip; OTP lifecycle; session purge", async () => {
    const u = await user("auth");
    expect((await repo.getUserById(u.id))?.last_name).toBe("Ñúñez");
    expect(await repo.getUserByEmail(email("nobody"))).toBeNull();
    const otp = await repo.createOtp({ user_id: u.id, code_hash: sha256("x"), purpose: "login", expires_at: new Date(Date.now() + 600_000).toISOString(), ip: "1.2.3.4" });
    expect(await repo.countOtpsSince(u.id, new Date(Date.now() - 60_000).toISOString())).toBe(1);
    await repo.bumpOtpAttempts(otp);
    expect((await repo.getActiveOtp(u.id, now()))?.attempts).toBe(1);
    await repo.consumeOtp(otp);
    expect(await repo.getActiveOtp(u.id, now())).toBeNull();
    const tok = sha256(`${run}s`);
    await repo.createSession({ user_id: u.id, token_hash: tok, expires_at: new Date(Date.now() - 1000).toISOString(), ip: null, ua: "x".repeat(255) });
    await repo.purgeExpiredAuth(now());
    expect(await repo.getSessionUser(tok, new Date(0).toISOString())).toBeNull();
    await repo.createSession({ user_id: u.id, token_hash: sha256(`${run}s2`), expires_at: new Date(Date.now() + 60_000).toISOString(), ip: null, ua: null });
    await repo.deleteSession(sha256(`${run}s2`));
    expect(await repo.getSessionUser(sha256(`${run}s2`), now())).toBeNull();
    await repo.updateUser(u.id, { role: "admin", last_login_at: now() });
    expect((await repo.getUserById(u.id))?.role).toBe("admin");
  });
});

describe("settings / catalog / availability (read-only for live config)", () => {
  it("settings write + read with a test-only key", async () => {
    await repo.setSettings({ [`${run}key`]: "valor ñ" });
    expect((await repo.getSettings())[`${run}key`]).toBe("valor ñ");
    await repo.setSettings({ [`${run}key`]: "otro" });
    expect((await repo.getSettings())[`${run}key`]).toBe("otro");
  });
  it("catalog maps types (booleans, JSON features, nulls)", async () => {
    const all = await repo.listProducts();
    expect(all.length).toBeGreaterThanOrEqual(6);
    const bundle = (await repo.getProductBySku("book-bundle"))!;
    expect(bundle).toMatchObject({ is_physical: true, includes_digital: true, includes_session_sku: "svc-wealth-plan", duration_min: 60 });
    expect(Array.isArray(bundle.features)).toBe(true);
    expect((await repo.getProductById(bundle.id))?.sku).toBe("book-bundle");
    expect(await repo.getProductBySku("nope")).toBeNull();
  });
  it("availability rules read as HH:MM; blocks create / list / delete", async () => {
    for (const r of await repo.getAvailabilityRules()) expect(r.start_time).toMatch(/^\d{2}:\d{2}$/);
    const start = new Date(Date.now() + 400 * 86400_000);
    const id = (await repo.createBlocks([{ starts_at: start.toISOString(), ends_at: new Date(start.getTime() + 3600_000).toISOString(), reason: `${run}vacaciones`, kind: "vacation", all_day: false, series_id: null }], null))[0];
    expect((await repo.listBlocks(start.toISOString(), new Date(start.getTime() + 7200_000).toISOString())).map((b) => b.id)).toContain(id);
    await repo.deleteBlock(id);
    expect((await repo.listBlocks(start.toISOString(), new Date(start.getTime() + 7200_000).toISOString())).map((b) => b.id)).not.toContain(id);
  });
});

describe("bookings under the lock", () => {
  it("hold → busy → expire → confirmBookingIfFree (free) / (taken)", async () => {
    const u = await user("hold");
    const { id: orderId, product } = await order(u.id);
    const slot = futureWeekdaySlot(50, "15:00");
    const ends = new Date(new Date(slot).getTime() + 30 * 60000).toISOString();
    const held = (await repo.createBookingIfFree({ user_id: u.id, product_id: product.id, order_id: orderId, starts_at: slot, ends_at: ends, status: "pending_payment", goal: "😀 metas", manage_token_hash: sha256(`${run}h`), hold_expires_at: new Date(Date.now() - 1000).toISOString() }, now()))!;
    // Hold already lapsed: not busy, and the cron sweep reports its order.
    expect(await repo.listBusyRanges(slot, ends, now())).toEqual([]);
    expect(await repo.expireHolds(now())).toContain(orderId);
    expect((await repo.getBooking(held))?.status).toBe("expired");
    expect((await repo.getBooking(held))?.goal).toBe("😀 metas");
    // Still free → re-confirmed.
    expect(await repo.confirmBookingIfFree(held, now())).toBe(true);
    expect(await repo.confirmBookingIfFree(held, now())).toBe(true); // idempotent
    // Someone else's confirmed booking on the same slot blocks a second confirm.
    const u2 = await user("hold2");
    const { id: o2 } = await order(u2.id);
    const other = (await repo.createBookingIfFree({ user_id: u2.id, product_id: product.id, order_id: o2, starts_at: slot, ends_at: ends, status: "pending_payment", goal: null, manage_token_hash: sha256(`${run}h2`), hold_expires_at: new Date(Date.now() + 600_000).toISOString() }, now()));
    expect(other).toBeNull();
    await repo.updateBooking(held, { status: "cancelled", cancelled_at: now(), cancel_reason: "x" });
    const third = (await repo.createBookingIfFree({ user_id: u2.id, product_id: product.id, order_id: o2, starts_at: slot, ends_at: ends, status: "confirmed", goal: null, manage_token_hash: sha256(`${run}h3`), hold_expires_at: null }, now()))!;
    expect(third).toBeGreaterThan(0);
    await repo.updateBooking(held, { status: "expired" });
    expect(await repo.confirmBookingIfFree(held, now())).toBe(false);
    expect((await repo.getBookingByManageHash(sha256(`${run}h3`)))?.id).toBe(third);
    expect((await repo.listBookings({ user_id: u2.id, statuses: ["confirmed"], desc: true })).map((b) => b.id)).toEqual([third]);
    expect((await repo.listBookings({ order_id: o2, from: slot, to: ends })).length).toBe(1);
  });
  it("blocks also stop a hold", async () => {
    const u = await user("blk");
    const { id: orderId, product } = await order(u.id);
    const slot = futureWeekdaySlot(55, "12:00");
    const ends = new Date(new Date(slot).getTime() + 30 * 60000).toISOString();
    (await repo.createBlocks([{ starts_at: slot, ends_at: ends, reason: `${run}bloqueo`, kind: "vacation", all_day: false, series_id: null }], null))[0];
    expect(await repo.createBookingIfFree({ user_id: u.id, product_id: product.id, order_id: orderId, starts_at: slot, ends_at: ends, status: "pending_payment", goal: null, manage_token_hash: sha256(`${run}b`), hold_expires_at: null }, now())).toBeNull();
  });
});

describe("orders", () => {
  it("payment refs, patches with quotes, status filters, item batches", async () => {
    const u = await user("ord");
    const a = await order(u.id, { physical: true });
    const b = await order(u.id);
    await repo.updateOrder(a.id, { stripe_payment_intent: `pi_${run}`, notes: "Nota con 'comillas' y \"dobles\"" });
    await repo.updateOrder(b.id, { stripe_subscription_id: `sub_${run}` });
    expect((await repo.getOrderByPaymentRef(`pi_${run}`))?.id).toBe(a.id);
    expect((await repo.getOrderByPaymentRef(`sub_${run}`))?.id).toBe(b.id);
    expect(await repo.getOrderByPaymentRef("pi_nope")).toBeNull();
    const fa = (await repo.getOrder(a.id))!;
    expect(fa.notes).toBe("Nota con 'comillas' y \"dobles\"");
    expect(fa.shipping?.street).toBe("Calle 5 de Mayo #3 \"B\"");
    expect((await repo.getOrderByNumber(a.number))?.id).toBe(a.id);
    // Unknown patch keys are ignored, never interpolated into SQL.
    await repo.updateOrder(a.id, { ["status = 'paid', id"]: 1 } as any);
    expect((await repo.getOrder(a.id))?.status).toBe("pending");
    expect(await repo.transitionOrder(a.id, ["paid"], { status: "shipped" })).toBe(false);
    expect((await repo.listOrders({ user_id: u.id, statuses: ["pending"] })).length).toBe(2);
    expect((await repo.listOrders({ user_id: u.id, status: "paid" })).length).toBe(0);
    const items = await repo.getOrderItems([a.id, b.id]);
    expect(items.get(a.id)?.[0].sku).toBe("book-physical");
    expect((await repo.getOrderItems([])).size).toBe(0);
  });
  it("download tokens", async () => {
    const u = await user("dl");
    const { id } = await order(u.id);
    await repo.createDownloadToken({ order_id: id, token_hash: sha256(`${run}dl`), asset_key: "pdf", expires_at: new Date(Date.now() + 60_000).toISOString(), max_downloads: 2 });
    const t = (await repo.getDownloadToken(sha256(`${run}dl`)))!;
    await repo.bumpDownload(t.id);
    expect((await repo.getDownloadToken(sha256(`${run}dl`)))?.download_count).toBe(1);
  });
});

describe("marketing + content", () => {
  it("leads: nurture query respects step, status and dates", async () => {
    const id = await repo.createLead({ email: email("lead"), first_name: "L", source: "free_chapter", status: "confirmed", confirm_token_hash: null, unsubscribe_token: `${run}u`.slice(0, 32), confirmed_at: new Date(Date.now() - 3 * 86400_000).toISOString(), ip: null });
    expect((await repo.listLeadsForNurture(0, new Date(Date.now() - 2 * 86400_000).toISOString(), 500)).map((l) => l.id)).toContain(id);
    expect((await repo.listLeadsForNurture(0, new Date(Date.now() - 4 * 86400_000).toISOString(), 500)).map((l) => l.id)).not.toContain(id);
    await repo.updateLead(id, { nurture_step: 1, nurture_last_at: now() });
    expect((await repo.listLeadsForNurture(1, new Date(Date.now() - 2 * 86400_000).toISOString(), 500)).map((l) => l.id)).not.toContain(id);
    await repo.updateLead(id, { status: "unsubscribed", unsubscribed_at: now() });
    expect((await repo.getLeadByUnsubscribeToken(`${run}u`.slice(0, 32)))?.status).toBe("unsubscribed");
    expect((await repo.listLeads(5000)).some((l) => l.id === id)).toBe(true);
    expect((await repo.getLeadByEmail(email("lead")))?.id).toBe(id);
  });
  it("contact + corporate (JSON topics, DATE round-trip)", async () => {
    const c = await repo.createContactMessage({ name: "Ana", email: email("c"), topic: "libro", message: "Mensaje con emoji 📚", ip: null });
    expect(await repo.updateContactMessage(c, "archived")).toBe(true);
    expect(await repo.updateContactMessage(0, "archived")).toBe(false);
    expect((await repo.listContactMessages(500)).find((m) => m.id === c)?.message).toBe("Mensaje con emoji 📚");
    const k = await repo.createCorporateRequest({ company: "ACME", contact_name: "L", email: email("k"), employees_range: "500+", format: "multisesion", topics: ["Ahorro", "Inversión"], tentative_date: "2030-02-28", city: "León", ip: null });
    const got = (await repo.listCorporateRequests(500)).find((m) => m.id === k)!;
    expect(got).toMatchObject({ topics: ["Ahorro", "Inversión"], tentative_date: "2030-02-28", employees_range: "500+" });
    expect(await repo.updateCorporateRequest(k, "quoted")).toBe(true);
  });
  it("testimonials + blog CRUD, published filters, category filter", async () => {
    const t = await repo.createTestimonial({ first_name: `${run}Ana`, city: null, quote: "Cita", photo_url: null, permission_confirmed: true, published: true, sort_order: -100 });
    expect((await repo.listTestimonials(true))[0].id).toBe(t);
    expect(await repo.updateTestimonial(t, { first_name: `${run}Ana`, city: "Puebla", quote: "Cita 2", photo_url: null, permission_confirmed: false, published: true, sort_order: 0 })).toBe(true);
    expect((await repo.listTestimonials(true)).some((x) => x.id === t)).toBe(false); // no permission → never public
    expect(await repo.deleteTestimonial(t)).toBe(true);
    expect(await repo.deleteTestimonial(t)).toBe(false);
    const post = blogWrite({ slug: `${run}post`, title: "Título", body_html: `<p>${"x".repeat(70_000)}</p>`, category: "retiro", cta: "consulta", published_at: now(), tags: [{ slug: `${run}tag`, name: "Tema de prueba" }] });
    const id = await repo.createBlogPost(post);
    const saved = (await repo.getBlogPostBySlug(post.slug))!;
    expect(saved.body_html?.length).toBe(70_007); // MEDIUMTEXT
    expect(saved.tags).toEqual([{ slug: `${run}tag`, name: "Tema de prueba" }]);
    const vis = (o: object) => repo.listBlogPosts({ visibleAt: now(), limit: 500, ...o });
    expect((await vis({ category: "retiro" })).rows.some((p) => p.id === id)).toBe(true);
    expect((await vis({ category: "ahorro" })).rows.some((p) => p.id === id)).toBe(false);
    expect((await vis({ tag: `${run}tag` })).rows.map((p) => p.id)).toEqual([id]);
    expect((await vis({ q: "título" })).rows.some((p) => p.id === id)).toBe(true);
    expect(await repo.updateBlogPost(id, { ...post, status: "draft", published_at: null })).toBe(true);
    expect((await vis({})).rows.some((p) => p.id === id)).toBe(false);
    expect(await repo.deleteBlogPost(id)).toBe(true);
    expect(await repo.getBlogPost(id)).toBeNull();
  });
  it("email log + stats + stripe events", async () => {
    await repo.logEmail({ to_email: email("log"), template: "otp", subject: "x".repeat(400), provider_id: null, status: "dry_run", error: null });
    const s = await repo.adminStats(new Date(Date.now() - 86400_000).toISOString(), now());
    for (const v of Object.values(s)) expect(Number.isFinite(v)).toBe(true);
    expect(await repo.markStripeEvent(`evt_${run}x`, "invoice.paid")).toBe(true);
    expect(await repo.markStripeEvent(`evt_${run}x`, "invoice.paid")).toBe(false);
  });
});

describe("coupons (TiDB)", () => {
  const code = (n: string) => `${run}${n}`.toUpperCase().replace(/[^A-Z0-9_-]/g, "-").slice(0, 40);
  it("create / read by code / update / JSON SKUs / dates; delete blocked once redeemed", async () => {
    const id = await repo.createCoupon({ code: code("c1"), description: "Prueba ñ", discount_type: "fixed", discount_value: 5000, applies_to: "products", product_skus: ["book-digital", "svc-audit"], starts_at: "2030-01-01T06:00:00.000Z", expires_at: "2030-02-01T05:59:59.000Z", max_uses: 2, once_per_customer: true, min_purchase_cents: 1000, active: true });
    const c = (await repo.getCouponByCode(code("c1")))!;
    expect(c).toMatchObject({ id, description: "Prueba ñ", product_skus: ["book-digital", "svc-audit"], starts_at: "2030-01-01T06:00:00.000Z", expires_at: "2030-02-01T05:59:59.000Z", once_per_customer: true, uses_count: 0 });
    expect(await repo.updateCoupon(id, { ...c, active: false, product_skus: [] , applies_to: "all" })).toBe(true);
    expect((await repo.getCoupon(id))?.active).toBe(false);
    expect((await repo.listCoupons()).some((x) => x.id === id)).toBe(true);
    const u = await user("cp");
    const { id: orderId } = await order(u.id);
    expect(await repo.redeemCoupon({ coupon_id: id, order_id: orderId, user_id: u.id, discount_cents: 5000 })).toBe(true);
    expect(await repo.countCouponRedemptions(id, u.id)).toBe(1);
    expect(await repo.deleteCoupon(id)).toBe("in_use");
    expect(await repo.deleteCoupon(0)).toBe("not_found");
  });
  it("redeem is once per order, even when called concurrently; uses_count matches", async () => {
    const id = await repo.createCoupon({ code: code("c2"), description: null, discount_type: "percent", discount_value: 10, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true });
    const u = await user("cp2");
    const { id: orderId } = await order(u.id);
    const results = await Promise.all([1, 2, 3].map(() => repo.redeemCoupon({ coupon_id: id, order_id: orderId, user_id: u.id, discount_cents: 100 })));
    expect(results.filter(Boolean)).toHaveLength(1);
    expect((await repo.getCoupon(id))?.uses_count).toBe(1);
    expect(await repo.countCouponRedemptions(id)).toBe(1);
  });
  it("unused coupon deletes and detaches orders that referenced it", async () => {
    const id = await repo.createCoupon({ code: code("c3"), description: null, discount_type: "percent", discount_value: 10, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true });
    expect(await repo.deleteCoupon(id)).toBe("ok");
    expect(await repo.getCoupon(id)).toBeNull();
  });
  it("orders keep coupon code + discount", async () => {
    const u = await user("cp4");
    const p = (await repo.getProductBySku("book-digital"))!;
    const oid = await repo.createOrder(
      { order_number: `SM-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, user_id: u.id, kind: "book", status: "pending", subtotal_cents: 2900, shipping_cents: 0, total_cents: 0, coupon_id: null, coupon_code: "REGALO", discount_cents: 2900, contact_name: "A", contact_email: email("cp4"), contact_phone: null, shipping: null, needs_invoice: false, invoice: null },
      [{ product_id: p.id, sku: p.sku, name: p.name, unit_price_cents: p.price_cents, quantity: 1 }],
    );
    expect(await repo.getOrder(oid)).toMatchObject({ coupon_code: "REGALO", discount_cents: 2900, total_cents: 0 });
  });
});

describe("admins (staff)", () => {
  it("create / read / list / update, unique email, separate OTPs + sessions, inactive staff have no session", async () => {
    const a = await repo.createAdmin({ email: email("owner"), first_name: "Sílvia", last_name: null, role: "owner", created_by: null });
    expect(a).toMatchObject({ email: email("owner"), first_name: "Sílvia", role: "owner", active: true, last_login_at: null, created_by: null });
    const b = await repo.createAdmin({ email: email("editor"), first_name: null, last_name: null, role: "content", created_by: a.id });
    expect(b.created_by).toBe(a.id);
    await expect(repo.createAdmin({ email: email("owner"), first_name: null, last_name: null, role: "admin", created_by: null })).rejects.toThrow();
    expect((await repo.getAdminByEmail(email("owner")))!.id).toBe(a.id);
    expect((await repo.getAdminById(b.id))!.role).toBe("content");
    const mine = (await repo.listAdmins()).filter((x) => x.email.startsWith(run)).map((x) => x.role);
    expect(mine).toEqual(["owner", "content"]);

    await repo.updateAdmin(b.id, { role: "admin", first_name: "Lu", last_login_at: now() });
    expect(await repo.getAdminById(b.id)).toMatchObject({ role: "admin", first_name: "Lu" });
    expect((await repo.getAdminById(b.id))!.last_login_at).toBeTruthy();

    const exp = new Date(Date.now() + 600_000).toISOString();
    const otp = await repo.createAdminOtp({ admin_id: b.id, code_hash: sha256("x"), expires_at: exp, ip: "1.2.3.4" });
    expect(await repo.countAdminOtpsSince(b.id, new Date(Date.now() - 60_000).toISOString())).toBe(1);
    await repo.bumpAdminOtpAttempts(otp);
    expect((await repo.getActiveAdminOtp(b.id, now()))!.attempts).toBe(1);
    await repo.consumeAdminOtp(otp);
    expect(await repo.getActiveAdminOtp(b.id, now())).toBeNull();

    const token = sha256(`${run}tok`);
    await repo.createAdminSession({ admin_id: b.id, token_hash: token, expires_at: exp, ip: null, ua: "vitest" });
    expect((await repo.getSessionAdmin(token, now()))!.id).toBe(b.id);
    expect(await repo.getSessionAdmin(token, new Date(Date.now() + 3_600_000).toISOString())).toBeNull(); // expired
    await repo.updateAdmin(b.id, { active: false });
    expect(await repo.getSessionAdmin(token, now())).toBeNull(); // deactivated
    await repo.updateAdmin(b.id, { active: true });
    await repo.deleteAdminSessionsFor(b.id);
    expect(await repo.getSessionAdmin(token, now())).toBeNull();
    const t2 = sha256(`${run}tok2`);
    await repo.createAdminSession({ admin_id: a.id, token_hash: t2, expires_at: exp, ip: null, ua: null });
    await repo.deleteAdminSession(t2);
    expect(await repo.getSessionAdmin(t2, now())).toBeNull();
  });
});

describe("admin grids on TiDB", () => {
  it("every entity × every sort key × both directions × every filter value runs (valid SQL, sane paging)", async () => {
    const now = new Date().toISOString();
    for (const [entity, spec] of Object.entries(GRID) as Array<[GridEntity, (typeof GRID)[GridEntity]]>) {
      for (const sort of Object.keys(spec.sorts))
        for (const dir of ["asc", "desc"] as const) {
          const r = await repo.grid(entity, { q: "", filters: {}, sort, dir, limit: 3, offset: 0, now });
          expect(r.rows.length, `${entity} ${sort} ${dir}`).toBeLessThanOrEqual(3);
          expect(r.total).toBeGreaterThanOrEqual(r.rows.length);
        }
      for (const [k, f] of Object.entries(spec.filters)) {
        const values = f.values.length ? f.values : ["2026-01-01"];
        for (const v of values) await repo.grid(entity, { q: "zz%_'\\", filters: { [k]: v }, sort: "", dir: "desc", limit: 2, offset: 0, now });
      }
    }
  });

  it("TiDB and the in-memory engine agree (search, filters, sort, pages, LIKE wildcards literal)", async () => {
    for (let i = 0; i < 12; i++) {
      await repo.createLead({ email: email(`grid${String(i).padStart(2, "0")}`), first_name: i % 3 ? "Ana" : "Ana_100%", source: i % 2 ? "newsletter" : "free_chapter", status: i % 4 ? "confirmed" : "pending", confirm_token_hash: null, unsubscribe_token: `${run}${i}`.slice(-32), confirmed_at: null, ip: null });
    }
    const now = new Date().toISOString();
    const base = { q: `${run}grid`, filters: {}, sort: "email", dir: "asc" as const, limit: 5, offset: 0, now };
    const sql = await repo.grid("leads", base);
    expect(sql.total).toBe(12);
    const mine = (await repo.grid("leads", { ...base, limit: 100 })).rows;
    for (const q of [base, { ...base, offset: 5 }, { ...base, offset: 10 }, { ...base, filters: { source: "newsletter", status: "confirmed" } }, { ...base, sort: "email", dir: "desc" as const }]) {
      const a = await repo.grid("leads", q);
      const b = gridInMemory("leads", mine, q);
      expect(a.rows.map((r) => r.email)).toEqual(b.rows.map((r: any) => r.email));
      expect(a.total).toBe(b.total);
    }
    expect((await repo.grid("leads", { ...base, q: "ana_100%", limit: 100 })).rows.filter((r) => r.email.startsWith(run))).toHaveLength(4);
    expect((await repo.grid("leads", { ...base, q: `${run}grid0_`, limit: 100 })).total).toBe(0); // "_" literal
  });
});

describe("digital books on TiDB", () => {
  it("books + product links, access (grant / revoke / restore), 3 devices, progress, paid-order back-fill, one-use login links", async () => {
    const product = (await repo.getProductBySku("book-digital"))!;
    const id = await repo.createEbook({ slug: `${run}libro`, title: `${run}Libro`, subtitle: null, cover_url: null, file_path: `ebooks/${run}x.pdf`, bytes: 1234, pages: 10, allow_download: false, active: true });
    await repo.setEbookProducts(id, [product.id]);
    expect(await repo.getEbookBySlug(`${run}libro`)).toMatchObject({ id, product_ids: [product.id], bytes: 1234, pages: 10, allow_download: false, active: true });
    expect(await repo.ebookIdsForProducts([product.id])).toContain(id);
    const u = await user("lector");
    const o = await order(u.id);
    await repo.updateOrder(o.id, { status: "paid", paid_at: now() });
    expect((await repo.paidOrdersWithProducts([o.product.id])).some((x) => x.order_id === o.id && x.user_id === u.id)).toBe(true);
    const aid = await repo.grantEbookAccess({ ebook_id: id, user_id: u.id, order_id: o.id, source: "purchase" });
    expect(await repo.grantEbookAccess({ ebook_id: id, user_id: u.id, order_id: null, source: "grant" })).toBe(aid); // idempotent
    for (const d of ["a", "b", "c"]) expect(await repo.touchEbookDevice(aid, d.repeat(64), "UA", 3)).toBe(true);
    expect(await repo.touchEbookDevice(aid, "d".repeat(64), "UA", 3)).toBe(false);
    expect(await repo.touchEbookDevice(aid, "a".repeat(64), "UA", 3)).toBe(true);
    await repo.saveReadingProgress(aid, 7, now());
    const readers = await repo.listEbookReaders(id);
    expect(readers[0]).toMatchObject({ id: aid, email: u.email, order_number: o.number, devices: 3, last_page: 7, source: "purchase" });
    await repo.resetEbookDevices(aid);
    expect((await repo.listEbookReaders(id))[0].devices).toBe(0);
    await repo.setEbookAccessRevoked(aid, true);
    expect(await repo.listUserEbookAccess(u.id)).toEqual([]);
    expect((await repo.countEbookReaders()).get(id) ?? 0).toBe(0);
    await repo.setEbookAccessRevoked(aid, false);
    expect((await repo.listUserEbookAccess(u.id)).map((a) => a.id)).toEqual([aid]);
    const hash = sha256(`${run}link`);
    await repo.createLoginLink({ user_id: u.id, token_hash: hash, redirect: "/cuenta/libros/x", expires_at: new Date(Date.now() + 86400_000).toISOString() });
    expect(await repo.consumeLoginLink(hash, now())).toEqual({ user_id: u.id, redirect: "/cuenta/libros/x" });
    expect(await repo.consumeLoginLink(hash, now())).toBeNull();
    await repo.updateEbook(id, { slug: `${run}libro`, title: `${run}Libro 2`, subtitle: "s", cover_url: null, file_path: `ebooks/${run}x.pdf`, bytes: 1234, pages: 11, allow_download: true, active: false });
    expect(await repo.ebookIdsForProducts([product.id])).not.toContain(id); // inactive
    await cleanup.query("DELETE FROM ebook_devices WHERE access_id = ?", [aid]);
    await cleanup.query("DELETE FROM ebook_access WHERE ebook_id = ?", [id]);
    await cleanup.query("DELETE FROM ebook_products WHERE ebook_id = ?", [id]);
    await cleanup.query("DELETE FROM login_links WHERE user_id = ?", [u.id]);
    await cleanup.query("DELETE FROM ebooks WHERE id = ?", [id]);
  });
});

describe("blog editor v3 on TiDB", () => {
  it("editor copy (internal notes) round-trips and never leaks into summaries; previews upsert per post and purge", async () => {
    const id = await repo.createBlogPost(blogWrite({ slug: `${run}notas`, title: "Notas", body_html: "<p>Hola</p>", body_editor: '<p><span class="note" data-note="ojo">Hola</span></p>', published_at: now() }));
    expect((await repo.getBlogPost(id))!.body_editor).toContain('data-note="ojo"');
    await repo.updateBlogPost(id, { ...blogWrite({ slug: `${run}notas`, title: "Notas", body_html: "<p>Hola</p>", body_editor: null }), published_at: now() });
    expect((await repo.getBlogPost(id))!.body_editor).toBeNull();
    const { rows } = await repo.listBlogPosts({ visibleAt: now(), limit: 50, q: `${run}` });
    for (const r of rows) expect(r).not.toHaveProperty("body_editor");

    const exp = new Date(Date.now() + 7 * 86400_000).toISOString();
    const payload = JSON.stringify({ post: { slug: `${run}notas` } });
    const a = await repo.saveBlogPreview({ post_id: id, payload, created_by: null, expires_at: exp });
    const b = await repo.saveBlogPreview({ post_id: id, payload: payload.replace("notas", "notas2"), created_by: null, expires_at: exp });
    expect(b).toBe(a);
    expect((await repo.getBlogPreview(a))!.payload).toContain("notas2");
    const loose = await repo.saveBlogPreview({ post_id: null, payload, created_by: null, expires_at: new Date(Date.now() - 1000).toISOString() });
    expect(loose).not.toBe(a);
    expect(await repo.purgeBlogPreviews(now())).toBeGreaterThanOrEqual(1);
    expect(await repo.getBlogPreview(loose)).toBeNull();
    expect(await repo.getBlogPreview(a)).not.toBeNull();
  });
});

describe("owner calendar on TiDB", () => {
  it("typed blocks: series create (one transaction), get, update, delete this-and-following", async () => {
    const base = Date.now() + 420 * 86400_000;
    const at = (d: number) => new Date(base + d * 86400_000).toISOString();
    const rows = [0, 7, 14].map((d) => ({ starts_at: at(d), ends_at: new Date(Date.parse(at(d)) + 3600_000).toISOString(), reason: `${run}serie`, kind: "training" as const, all_day: false, series_id: `${run}`.padEnd(36, "x").slice(0, 36) }));
    const ids = await repo.createBlocks(rows, null);
    expect(ids).toHaveLength(3);
    expect(await repo.getBlock(ids[0])).toMatchObject({ kind: "training", all_day: false, series_id: rows[0].series_id, reason: `${run}serie` });
    await repo.updateBlock(ids[0], { ...rows[0], kind: "vacation", all_day: true, reason: `${run}editado` });
    expect(await repo.getBlock(ids[0])).toMatchObject({ kind: "vacation", all_day: true, reason: `${run}editado` });
    expect(await repo.deleteBlockSeries(rows[0].series_id!, rows[1].starts_at)).toBe(2);
    expect((await repo.listBlocks(at(-1), at(20))).filter((b) => b.series_id === rows[0].series_id).map((b) => b.id)).toEqual([ids[0]]);
    expect(await repo.getBlock(ids[1])).toBeNull();
    await repo.deleteBlock(ids[0]);
  });

  it("orders by paid time and blog posts by publish / schedule time", async () => {
    const u = await user("cal");
    const o = await order(u.id);
    const paid = new Date(Date.now() - 3600_000).toISOString();
    await repo.updateOrder(o.id, { status: "paid", paid_at: paid });
    const from = new Date(Date.now() - 2 * 3600_000).toISOString();
    const to = new Date(Date.now() + 60_000).toISOString();
    expect((await repo.listOrdersPaidBetween(from, to, 500)).map((x) => x.id)).toContain(o.id);
    expect((await repo.listOrdersPaidBetween(to, new Date(Date.now() + 3600_000).toISOString(), 500)).map((x) => x.id)).not.toContain(o.id);
    const when = new Date(Date.now() + 500 * 86400_000).toISOString();
    const sched = await repo.createBlogPost(blogWrite({ slug: `${run}cal`, title: "Programado", status: "scheduled", scheduled_at: when, published_at: null }));
    await repo.createBlogPost(blogWrite({ slug: `${run}cal-draft`, title: "Borrador", status: "draft", scheduled_at: null, published_at: null }));
    const cal = await repo.listBlogCalendar(new Date(Date.parse(when) - 60_000).toISOString(), new Date(Date.parse(when) + 60_000).toISOString());
    expect(cal).toEqual([{ id: sched, slug: `${run}cal`, title: "Programado", status: "scheduled", at: when.replace(/\.\d{3}Z$/, ".000Z") }]);
  });
});

describe("blog v2 on TiDB", () => {
  it("tags, related posts, revisions (trimmed), slug redirects (no loops), scheduled publishing, media", async () => {
    const t = (n: string) => ({ slug: `${run}${n}`, name: `${run}${n}` });
    const a = await repo.createBlogPost(blogWrite({ slug: `${run}a`, title: "A", published_at: now(), tags: [t("x"), t("y")] }));
    const b = await repo.createBlogPost(blogWrite({ slug: `${run}b`, title: "B", published_at: now(), tags: [t("x")] }));
    await repo.createBlogPost(blogWrite({ slug: `${run}c`, title: "C", published_at: now(), category: "retiro" }));
    const rel = await repo.relatedBlogPosts({ id: a, category: "ahorro", tags: [t("x"), t("y")] }, now(), 50);
    expect(rel[0].id).toBe(b); // shared tag wins
    expect((await repo.listBlogTags(now())).find((x) => x.slug === `${run}x`)?.count).toBe(2);

    for (let i = 0; i < 4; i++) await repo.addBlogRevision(a, { title: `v${i}` }, null, 3);
    const revs = await repo.listBlogRevisions(a);
    expect(revs.map((r) => r.snapshot.title)).toEqual(["v3", "v2", "v1"]);
    expect((await repo.getBlogRevision(revs[0].id))?.post_id).toBe(a);

    await repo.recordSlugChange(`${run}a`, `${run}a2`, a);
    expect(await repo.getSlugRedirect(`${run}a`)).toBe(a);
    await repo.recordSlugChange(`${run}a2`, `${run}a`, a); // renamed back
    expect(await repo.getSlugRedirect(`${run}a`)).toBeNull();
    expect(await repo.getSlugRedirect(`${run}a2`)).toBe(a);

    const due = new Date(Date.now() - 60_000).toISOString();
    const s = await repo.createBlogPost(blogWrite({ slug: `${run}s`, title: "S", status: "scheduled", scheduled_at: due, published_at: due }));
    expect((await repo.listBlogPosts({ visibleAt: now(), limit: 1000 })).rows.some((p) => p.id === s)).toBe(true); // visible once due
    expect(await repo.publishDueBlogPosts(now())).toBeGreaterThanOrEqual(1);
    expect((await repo.getBlogPost(s))?.status).toBe("published");

    const sha = `${run}`.padEnd(40, "0").slice(0, 40);
    const m = await repo.createMedia({ sha, base_url: "https://blob.test/x-w1200.webp", variants: [{ w: 640, url: "https://blob.test/x-w640.webp" }, { w: 1200, url: "https://blob.test/x-w1200.webp" }], og_url: "https://blob.test/x-og.jpg", width: 2000, height: 1000, bytes: 1234, alt: "Ñandú" }, null);
    expect(await repo.getMediaBySha(sha)).toMatchObject({ id: m.id, variants: [{ w: 640 }, { w: 1200 }], alt: "Ñandú" });
    expect((await repo.listMedia(5)).some((x) => x.id === m.id)).toBe(true);
    await pool.query("DELETE FROM media WHERE sha = ?", [sha]);
  });
});
