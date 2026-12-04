/**
 * Coupons: pure pricing rules, admin CRUD + validation, the customer preview, checkout (paid, free, VIP),
 * use counting (only when paid, once per order) and the races around it.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Coupon, Product } from "../shared/api";
import { __testGetEmailDryRuns, couponAppliesTo, normalizeCouponCode, priceWithCoupon, STRIPE_MIN_CENTS, validateCouponInput } from "./index";
import { confirmUrl, futureWeekdaySlot, json, lastEmailTo, lastPaymentRef, setupTestApp, signIn } from "./testHelpers";

const now = new Date("2030-06-15T18:00:00Z");
const coupon = (over: Partial<Coupon> = {}): Coupon => ({
  id: 1, code: "HOLA20", description: null, discount_type: "percent", discount_value: 20, applies_to: "all", product_skus: [], starts_at: null, expires_at: null,
  max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true, uses_count: 0, created_at: "2030-01-01T00:00:00Z", ...over,
});
const product = (over: Partial<Product> = {}): Product => ({
  id: 1, sku: "svc-wealth-plan", kind: "service", name: "Plan", description: null, price_cents: 59700, compare_at_cents: null, billing: "one_time", duration_min: 60,
  is_physical: false, includes_digital: false, includes_session_sku: null, features: [], popular: false, active: true, sort_order: 1, ...over,
});
const price = (c: Coupon | null, p = product(), customerUses = 0, at = now) => priceWithCoupon({ coupon: c, product: p, now: at, customerUses });

describe("priceWithCoupon (pure)", () => {
  it("percent and fixed discounts, rounded to the centavo", () => {
    expect(price(coupon())).toMatchObject({ ok: true, value: { subtotal_cents: 59700, discount_cents: 11940, total_cents: 47760, free: false } });
    expect(price(coupon({ discount_value: 33 }), product({ price_cents: 2900 }))).toMatchObject({ value: { discount_cents: 957, total_cents: 1943 } });
    expect(price(coupon({ discount_type: "fixed", discount_value: 10000 }))).toMatchObject({ value: { discount_cents: 10000, total_cents: 49700 } });
  });
  it("fixed discount larger than the price → free, never negative", () => {
    expect(price(coupon({ discount_type: "fixed", discount_value: 99_999_00 }))).toMatchObject({ value: { discount_cents: 59700, total_cents: 0, free: true } });
  });
  it("100% → free; totals between $0.01 and $9.99 rise to Stripe's $10 minimum", () => {
    expect(price(coupon({ discount_value: 100 }))).toMatchObject({ value: { total_cents: 0, free: true, min_charge_applied: false } });
    const r = price(coupon({ discount_value: 99 }), product({ price_cents: 2900 }));
    expect(r).toMatchObject({ value: { total_cents: STRIPE_MIN_CENTS, discount_cents: 1900, min_charge_applied: true, free: false } });
    expect(price(coupon({ discount_type: "fixed", discount_value: 2899 }), product({ price_cents: 2900 }))).toMatchObject({ value: { total_cents: 1000 } });
  });
  it("monthly (VIP): first month only, never free, never under $10", () => {
    const vip = product({ sku: "svc-vip", billing: "monthly", price_cents: 199700 });
    expect(price(coupon({ discount_value: 50 }), vip)).toMatchObject({ value: { total_cents: 99850, first_month_only: true } });
    expect(price(coupon({ discount_value: 100 }), vip)).toMatchObject({ value: { total_cents: 1000, discount_cents: 198700, free: false, min_charge_applied: true } });
  });
  it("every rejection, in the order customers see them", () => {
    expect(price(null)).toEqual({ ok: false, error: "errors.couponNotFound" });
    expect(price(coupon({ active: false }))).toEqual({ ok: false, error: "errors.couponNotFound" });
    expect(price(coupon({ starts_at: "2030-06-16T06:00:00Z" }))).toEqual({ ok: false, error: "errors.couponNotStarted" });
    expect(price(coupon({ expires_at: "2030-06-15T17:59:59Z" }))).toEqual({ ok: false, error: "errors.couponExpired" });
    expect(price(coupon({ max_uses: 3, uses_count: 3 }))).toEqual({ ok: false, error: "errors.couponUsedUp" });
    expect(price(coupon({ once_per_customer: true }), product(), 1)).toEqual({ ok: false, error: "errors.couponAlreadyUsed" });
    expect(price(coupon({ applies_to: "books" }))).toEqual({ ok: false, error: "errors.couponNotApplicable" });
    expect(price(coupon({ min_purchase_cents: 60000 }))).toEqual({ ok: false, error: "errors.couponMinPurchase" });
  });
  it("boundaries: exactly at start / expiry / min purchase / last use", () => {
    expect(price(coupon({ starts_at: now.toISOString() })).ok).toBe(true);
    expect(price(coupon({ expires_at: now.toISOString() })).ok).toBe(true);
    expect(price(coupon({ min_purchase_cents: 59700 })).ok).toBe(true);
    expect(price(coupon({ max_uses: 3, uses_count: 2 })).ok).toBe(true);
    expect(price(coupon({ once_per_customer: false }), product(), 5).ok).toBe(true);
  });
  it("scope", () => {
    const book = product({ kind: "book", sku: "book-digital" });
    expect(couponAppliesTo(coupon({ applies_to: "books" }), book)).toBe(true);
    expect(couponAppliesTo(coupon({ applies_to: "services" }), book)).toBe(false);
    expect(couponAppliesTo(coupon({ applies_to: "products", product_skus: ["book-bundle"] }), book)).toBe(false);
    expect(couponAppliesTo(coupon({ applies_to: "products", product_skus: ["book-digital"] }), book)).toBe(true);
  });
  it("code normalization", () => {
    expect(normalizeCouponCode("  hola 20 ")).toBe("HOLA20");
    expect(normalizeCouponCode(undefined)).toBe("");
  });
});

describe("validateCouponInput (admin form)", () => {
  const skus = ["book-digital", "svc-audit"];
  const ok = { code: "hola-20", discount_type: "percent", discount_value: 20, applies_to: "all" };
  it("normalizes and fills defaults", () => {
    expect(validateCouponInput(ok, skus)).toEqual({ ok: true, value: { code: "HOLA-20", description: null, discount_type: "percent", discount_value: 20, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true } });
  });
  it.each([
    [{ code: "ab" }, "validation.couponCode"],
    [{ code: "ÑOÑO!" }, "validation.couponCode"],
    [{ code: "A".repeat(41) }, "validation.couponCode"],
    [{ discount_type: "bogo" }, "validation.couponValue"],
    [{ discount_value: 0 }, "validation.couponValue"],
    [{ discount_value: 101 }, "validation.couponValue"],
    [{ discount_value: 12.5 }, "validation.couponValue"],
    [{ discount_type: "fixed", discount_value: 99 }, "validation.couponValue"],
    [{ applies_to: "everything" }, "validation.couponProducts"],
    [{ applies_to: "products", product_skus: [] }, "validation.couponProducts"],
    [{ applies_to: "products", product_skus: ["nope"] }, "validation.couponProducts"],
    [{ starts_at: "2030-02-01", expires_at: "2030-01-01" }, "validation.couponDates"],
    [{ starts_at: "2030-01-01", expires_at: "2030-01-01" }, "validation.couponDates"],
    [{ expires_at: "mañana" }, "validation.couponDates"],
    [{ max_uses: 0 }, "validation.couponMaxUses"],
    [{ max_uses: 1.5 }, "validation.couponMaxUses"],
    [{ min_purchase_cents: -1 }, "validation.price"],
  ])("%o → %s", (patch, error) => {
    expect(validateCouponInput({ ...ok, ...patch }, skus)).toEqual({ ok: false, error });
  });
  it("dedupes product SKUs and keeps them only for applies_to=products", () => {
    expect((validateCouponInput({ ...ok, applies_to: "products", product_skus: ["svc-audit", "svc-audit"] }, skus) as any).value.product_skus).toEqual(["svc-audit"]);
    expect((validateCouponInput({ ...ok, applies_to: "books", product_skus: ["svc-audit"] }, skus) as any).value.product_skus).toEqual([]);
  });
});

// ── HTTP ─────────────────────────────────────────────────────────────────────

let ctx: ReturnType<typeof setupTestApp>;
let admin: Awaited<ReturnType<typeof signIn>>;
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };
const shipping = { street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "06000" };

beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ asset_pdf_url: "https://files.example.com/libro.pdf", admin_notify_email: "silvia@example.com" });
  process.env.ADMIN_EMAILS = "silvia@example.com";
  admin = await signIn(ctx.app, "silvia@example.com", "admin");
});
afterEach(() => {
  delete process.env.ADMIN_EMAILS;
  delete process.env.CRON_SECRET;
});

const create = (body: object) => json(admin, "post", "/api/admin/coupons", { discount_type: "percent", discount_value: 20, applies_to: "all", ...body });
const preview = (agent: any, sku: string, code: string) => json(agent, "post", "/api/checkout/coupon", { sku, code });

describe("admin coupons API", () => {
  it("CRUD with unique codes (case-insensitive), 404s, used coupons can't be deleted", async () => {
    const a = await create({ code: "lanzamiento" });
    expect(a.status).toBe(201);
    expect(a.body.coupon).toMatchObject({ code: "LANZAMIENTO", uses_count: 0, active: true });
    expect((await create({ code: "Lanzamiento" })).body.error).toBe("errors.couponCodeTaken");
    const b = await create({ code: "OTRO" });
    expect((await json(admin, "put", `/api/admin/coupons/${b.body.coupon.id}`, { code: "LANZAMIENTO", discount_type: "percent", discount_value: 5, applies_to: "all" })).body.error).toBe("errors.couponCodeTaken");
    expect((await json(admin, "put", `/api/admin/coupons/${a.body.coupon.id}`, { code: "LANZAMIENTO", discount_type: "fixed", discount_value: 5000, applies_to: "books" })).body.coupon).toMatchObject({ discount_type: "fixed", applies_to: "books" });
    expect((await json(admin, "put", "/api/admin/coupons/999", { code: "NUEVO", discount_type: "percent", discount_value: 5, applies_to: "all" })).status).toBe(404);
    expect((await admin.get("/api/admin/coupons")).body.coupons).toHaveLength(2);
    expect((await json(admin, "delete", `/api/admin/coupons/${b.body.coupon.id}`)).status).toBe(200);
    expect((await json(admin, "delete", `/api/admin/coupons/${b.body.coupon.id}`)).status).toBe(404);
    // Use it once, then deleting is refused.
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "lanzamiento" });
    ctx.payments.pay(lastPaymentRef(ctx.repo));
    await ana.get(confirmUrl(ctx.repo, lastPaymentRef(ctx.repo)));
    expect((await json(admin, "delete", `/api/admin/coupons/${a.body.coupon.id}`)).body.error).toBe("errors.couponInUse");
  });
  it("products scope only accepts real SKUs", async () => {
    expect((await create({ code: "SOLO", applies_to: "products", product_skus: ["inventado"] })).body.error).toBe("validation.couponProducts");
    expect((await create({ code: "SOLO", applies_to: "products", product_skus: ["book-bundle"] })).status).toBe(201);
  });
  it("customers can't reach admin coupon routes", async () => {
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await ana.get("/api/admin/coupons")).status).toBe(401);
    expect((await json(ana, "post", "/api/admin/coupons", { code: "HACK", discount_type: "percent", discount_value: 100, applies_to: "all" })).status).toBe(401);
  });
});

describe("customer coupon preview", () => {
  it("needs a session; unknown product 404; malformed / unknown code 400 without revealing why", async () => {
    await create({ code: "HOLA20" });
    expect((await json(request(ctx.app), "post", "/api/checkout/coupon", { sku: "book-digital", code: "HOLA20" })).status).toBe(401);
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await preview(ana, "nope", "HOLA20")).status).toBe(404);
    expect((await preview(ana, "book-digital", "x")).body.error).toBe("errors.couponNotFound");
    expect((await preview(ana, "book-digital", "NOEXISTE")).body.error).toBe("errors.couponNotFound");
    expect((await preview(ana, "book-digital", " hola 20 ")).body.preview).toMatchObject({ code: "HOLA20", total_cents: 2320 });
  });
});

describe("checkout with coupons", () => {
  it("paid order: Stripe charged the discounted amount; use counted only after payment; email shows the discount", async () => {
    await create({ code: "HOLA20" });
    const ana = await signIn(ctx.app, "ana@example.com");
    const r = await json(ana, "post", "/api/checkout", { sku: "svc-wealth-plan", contact, starts_at: futureWeekdaySlot(), accept_terms: true, coupon_code: "hola20" });
    expect(r.body).toMatchObject({ free: false, amount_cents: 47760 });
    expect(ctx.payments.created[0].amountCents).toBe(47760);
    expect(ctx.repo.state.orders[0]).toMatchObject({ subtotal_cents: 59700, discount_cents: 11940, total_cents: 47760, coupon_code: "HOLA20" });
    expect(ctx.repo.state.coupons[0].uses_count).toBe(0); // not paid yet
    ctx.payments.pay(lastPaymentRef(ctx.repo));
    const done = await ana.get(confirmUrl(ctx.repo, lastPaymentRef(ctx.repo)));
    expect(done.body.order).toMatchObject({ discount_cents: 11940, coupon_code: "HOLA20", total_cents: 47760 });
    expect(ctx.repo.state.coupons[0].uses_count).toBe(1);
    expect(lastEmailTo("ana@example.com", "order_confirmation")!.html).toContain("HOLA20 · −$119.40 MXN");
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.html).toContain("HOLA20");
  });

  it("abandoned / expired / cancelled checkouts never burn a use", async () => {
    await create({ code: "UNO", max_uses: 1 });
    const ana = await signIn(ctx.app, "ana@example.com");
    const c = await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "UNO" });
    await json(ana, "post", "/api/checkout/cancel", { order: c.body.order_number });
    ctx.payments.webhook({ id: "evt_c", type: "payment_intent.canceled", ref: lastPaymentRef(ctx.repo) });
    await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    expect(ctx.repo.state.coupons[0].uses_count).toBe(0);
    expect((await preview(ana, "book-digital", "UNO")).status).toBe(200);
  });

  it("100% coupon: free order fulfilled immediately, no Stripe, downloads + emails, use counted", async () => {
    await create({ code: "PRENSA", discount_value: 100, applies_to: "books" });
    const ana = await signIn(ctx.app, "ana@example.com");
    const r = await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "PRENSA" });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ free: true, client_secret: "", amount_cents: 0 });
    expect(ctx.payments.created).toHaveLength(0);
    expect(ctx.repo.state.orders[0]).toMatchObject({ status: "fulfilled", total_cents: 0, payment_method: "coupon" });
    expect(ctx.repo.state.coupons[0].uses_count).toBe(1);
    expect(lastEmailTo("ana@example.com", "order_confirmation")!.html).toContain("/api/downloads/");
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.html).toContain("sin cobro");
    const thanks = await ana.get(`/api/checkout/confirm?order=${r.body.order_number}`);
    expect(thanks.body.order.status).toBe("fulfilled");
  });

  it("free physical book still needs shipping and stays 'paid' until shipped", async () => {
    await create({ code: "REGALO", discount_value: 100 });
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await json(ana, "post", "/api/checkout", { sku: "book-physical", contact, accept_terms: true, coupon_code: "REGALO" })).body.error).toBe("validation.shippingRequired");
    await json(ana, "post", "/api/checkout", { sku: "book-physical", contact, shipping, accept_terms: true, coupon_code: "REGALO" });
    expect(ctx.repo.state.orders[0].status).toBe("paid");
  });

  it("free consultation confirms the slot right away (no hold, no payment)", async () => {
    await create({ code: "CORTESIA", discount_value: 100, applies_to: "services" });
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(ana, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true, coupon_code: "CORTESIA" });
    expect(ctx.repo.state.bookings[0].status).toBe("confirmed");
    expect(lastEmailTo("ana@example.com", "order_confirmation")!.attachments?.[0].content).toContain("BEGIN:VEVENT");
  });

  it("VIP: first invoice discounted through Stripe, full monthly price after; can't be free", async () => {
    await create({ code: "VIPMITAD", discount_value: 100, applies_to: "products", product_skus: ["svc-vip"] });
    const ana = await signIn(ctx.app, "ana@example.com");
    const r = await json(ana, "post", "/api/checkout", { sku: "svc-vip", contact, starts_at: futureWeekdaySlot(), accept_terms: true, coupon_code: "VIPMITAD" });
    expect(r.body).toMatchObject({ free: false, amount_cents: 1000 });
    expect(ctx.payments.created[0]).toMatchObject({ mode: "subscription", amountCents: 199700, firstPeriodDiscountCents: 198700 });
  });

  it("once per customer: second paid use refused; another customer can use it", async () => {
    await create({ code: "BIENVENIDA", once_per_customer: true });
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "BIENVENIDA" });
    ctx.payments.pay(lastPaymentRef(ctx.repo));
    await ana.get(confirmUrl(ctx.repo, lastPaymentRef(ctx.repo)));
    expect((await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "BIENVENIDA" })).body.error).toBe("errors.couponAlreadyUsed");
    const luis = await signIn(ctx.app, "luis@example.com");
    expect((await json(luis, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "BIENVENIDA" })).status).toBe(201);
  });

  it("coupon becomes invalid between preview and payment (used up): checkout refuses, nothing created", async () => {
    await create({ code: "ULTIMO", max_uses: 1 });
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await preview(ana, "book-digital", "ULTIMO")).status).toBe(200);
    ctx.repo.state.coupons[0].uses_count = 1;
    const r = await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "ULTIMO" });
    expect(r.body.error).toBe("errors.couponUsedUp");
    expect(ctx.repo.state.orders).toHaveLength(0);
    expect(ctx.payments.created).toHaveLength(0);
  });

  it("race at the cap: two buyers pay with the last use → both honored (they paid), counted, Silvia sees uses over cap", async () => {
    await create({ code: "FLASH", max_uses: 1 });
    const ana = await signIn(ctx.app, "ana@example.com");
    const luis = await signIn(ctx.app, "luis@example.com");
    await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "FLASH" });
    const refA = lastPaymentRef(ctx.repo);
    await json(luis, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "FLASH" });
    const refL = lastPaymentRef(ctx.repo);
    ctx.payments.pay(refA);
    ctx.payments.pay(refL);
    await Promise.all([ana.get(confirmUrl(ctx.repo, refA)), luis.get(confirmUrl(ctx.repo, refL))]);
    expect(ctx.repo.state.orders.every((o) => o.status === "fulfilled" && o.total_cents === 2320)).toBe(true);
    expect(ctx.repo.state.coupons[0].uses_count).toBe(2);
  });

  it("each paid order counts exactly once even with webhook + confirm + retries", async () => {
    await create({ code: "UNAVEZ" });
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "UNAVEZ" });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref);
    ctx.payments.webhook({ id: "evt_u", type: "payment_intent.succeeded", ref });
    const hook = () => request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    await Promise.all([hook(), hook(), ana.get(confirmUrl(ctx.repo, ref)), ana.get(confirmUrl(ctx.repo, ref))]);
    expect(ctx.repo.state.coupons[0].uses_count).toBe(1);
    expect(ctx.repo.state.redemptions).toHaveLength(1);
  });

  it("a price change after preview: checkout uses the current catalog price", async () => {
    await create({ code: "DIEZ", discount_type: "fixed", discount_value: 1000 });
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await preview(ana, "book-digital", "DIEZ")).body.preview.total_cents).toBe(1900);
    ctx.repo.state.products.find((p) => p.sku === "book-digital")!.price_cents = 3900;
    const r = await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, coupon_code: "DIEZ" });
    expect(r.body.amount_cents).toBe(2900);
  });

  it("a client-sent discount or total is ignored", async () => {
    const ana = await signIn(ctx.app, "ana@example.com");
    const r = await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, discount_cents: 2900, total_cents: 0, free: true });
    expect(r.body).toMatchObject({ free: false, amount_cents: 2900 });
  });

  it("a deleted (unused) coupon stops working; an inactive one too", async () => {
    const c = await create({ code: "TEMPORAL" });
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(admin, "put", `/api/admin/coupons/${c.body.coupon.id}`, { code: "TEMPORAL", discount_type: "percent", discount_value: 20, applies_to: "all", active: false });
    expect((await preview(ana, "book-digital", "TEMPORAL")).body.error).toBe("errors.couponNotFound");
    await json(admin, "delete", `/api/admin/coupons/${c.body.coupon.id}`);
    expect((await preview(ana, "book-digital", "TEMPORAL")).body.error).toBe("errors.couponNotFound");
  });

  it("no emails leak the coupon to other customers; dry-runs only under test", () => {
    expect(__testGetEmailDryRuns().every((e) => e.to.endsWith("@example.com"))).toBe(true);
  });
});
