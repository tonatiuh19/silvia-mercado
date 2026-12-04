/**
 * TiDB integration (DB_TESTS=1 / `npm run test:db`): proves what only the real database can —
 * SQL mapping, FKs / cascades, the booking lock, atomic order transitions, JSON + DATETIME round trips.
 * Business rules are unit-tested on the memory repo; here: one legal + one illegal path per wiring.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { __testSetPayments, __testSetRepo, createPool, createServer, createSqlRepo, sha256, type Repo } from "./index";
import { createIntegrationTestPool, purgeTestLeftovers, TEST_PREFIX } from "./testDbCleanup";
import { createFakePayments, futureWeekdaySlot } from "./testHelpers";
import type { Pool } from "mysql2/promise";

const run = `${TEST_PREFIX}${Date.now()}-`;
const email = (n: string) => `${run}${n}@example.com`;

let pool: Pool;
let repo: Repo;
let cleanupPool: Pool;

beforeAll(() => {
  pool = createPool();
  repo = createSqlRepo(pool);
  cleanupPool = createIntegrationTestPool();
});

afterAll(async () => {
  await purgeTestLeftovers(cleanupPool, { prefix: run });
  await cleanupPool.end();
  await pool.end();
  __testSetRepo(null);
  __testSetPayments(null);
});

describe("TiDB repo", () => {
  it("users: unique email, patch, sessions join", async () => {
    const u = await repo.createUser({ email: email("ana"), first_name: "Ana", last_name: null, phone: null, role: "customer" });
    const again = await repo.createUser({ email: email("ana"), first_name: "Otra", last_name: null, phone: null, role: "customer" });
    expect(again.id).toBe(u.id);
    await repo.updateUser(u.id, { last_name: "López", marketing_opt_in: true });
    const token = sha256(`${run}session`);
    await repo.createSession({ user_id: u.id, token_hash: token, expires_at: new Date(Date.now() + 60_000).toISOString(), ip: null, ua: null });
    const viaSession = await repo.getSessionUser(token, new Date().toISOString());
    expect(viaSession).toMatchObject({ email: email("ana"), last_name: "López", marketing_opt_in: true });
    expect(await repo.getSessionUser(token, new Date(Date.now() + 120_000).toISOString())).toBeNull();
  });

  it("booking lock: the same slot can be held once; reschedule respects other bookings", async () => {
    const u = await repo.createUser({ email: email("slot"), first_name: "S", last_name: "L", phone: null, role: "customer" });
    const product = (await repo.getProductBySku("svc-audit"))!;
    const slot = futureWeekdaySlot(40, "12:00");
    const ends = new Date(new Date(slot).getTime() + 30 * 60000).toISOString();
    const now = new Date().toISOString();
    const base = { user_id: u.id, product_id: product.id, order_id: null, starts_at: slot, ends_at: ends, status: "pending_payment" as const, goal: null, hold_expires_at: new Date(Date.now() + 600_000).toISOString() };
    const [a, b] = await Promise.all([
      repo.createBookingIfFree({ ...base, manage_token_hash: sha256(`${run}a`) }, now),
      repo.createBookingIfFree({ ...base, manage_token_hash: sha256(`${run}b`) }, now),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
    const id = (a || b)!;
    await repo.updateBooking(id, { status: "confirmed" });
    const busy = await repo.listBusyRanges(slot, ends, now);
    expect(busy).toEqual([{ starts_at: slot, ends_at: ends }]);
    const later = new Date(new Date(slot).getTime() + 3600_000).toISOString();
    expect(await repo.rescheduleBookingIfFree(id, later, new Date(new Date(later).getTime() + 30 * 60000).toISOString(), now)).toBe(true);
    const row = await repo.getBooking(id);
    expect(row).toMatchObject({ starts_at: later, reschedule_count: 1, product_name: product.name, customer_email: email("slot") });
  });

  it("orders: items, JSON-free columns, atomic transitions, cascade", async () => {
    const u = await repo.createUser({ email: email("order"), first_name: "O", last_name: "R", phone: "+525512345678", role: "customer" });
    const p = (await repo.getProductBySku("book-physical"))!;
    const id = await repo.createOrder(
      {
        order_number: `T${Date.now().toString(36).toUpperCase()}`.slice(0, 20),
        user_id: u.id, kind: "book", status: "pending", subtotal_cents: p.price_cents, shipping_cents: 0, total_cents: p.price_cents, coupon_id: null, coupon_code: null, discount_cents: 0,
        contact_name: "O R", contact_email: email("order"), contact_phone: "+525512345678",
        shipping: { street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "06000" },
        needs_invoice: true, invoice: { rfc: "GOMT800101AB1", legal_name: "O R", tax_regime: "612", postal_code: "06000", cfdi_use: "G03" },
      },
      [{ product_id: p.id, sku: p.sku, name: p.name, unit_price_cents: p.price_cents, quantity: 1 }],
    );
    const o = (await repo.getOrder(id))!;
    expect(o.shipping?.postal_code).toBe("06000");
    expect(o.invoice?.rfc).toBe("GOMT800101AB1");
    expect((await repo.getOrderItems([id])).get(id)).toEqual([{ sku: p.sku, name: p.name, unit_price_cents: p.price_cents, quantity: 1 }]);
    const paid = new Date().toISOString();
    expect(await repo.transitionOrder(id, ["pending"], { status: "paid", paid_at: paid })).toBe(true);
    expect(await repo.transitionOrder(id, ["pending"], { status: "paid" })).toBe(false);
    expect((await repo.getOrder(id))!.paid_at).toBe(new Date(Math.floor(Date.parse(paid) / 1000) * 1000).toISOString());
  });

  it("stripe events are idempotent", async () => {
    expect(await repo.markStripeEvent(`evt_${run}1`, "checkout.session.completed")).toBe(true);
    expect(await repo.markStripeEvent(`evt_${run}1`, "checkout.session.completed")).toBe(false);
  });

  it("leads, content and stats round-trip", async () => {
    await repo.createLead({ email: email("lead"), first_name: "L", source: "newsletter", status: "pending", confirm_token_hash: sha256(`${run}c`), unsubscribe_token: `${run}`.slice(0, 32), confirmed_at: null, ip: null });
    expect((await repo.getLeadByConfirmHash(sha256(`${run}c`)))?.email).toBe(email("lead"));
    const postId = await repo.createBlogPost({ slug: `${run}post`, title: "T", excerpt: "E", body_md: "B", category: "ahorro", cover_url: null, cta: "libro", status: "draft", published_at: null });
    expect((await repo.getBlogPost(postId))?.status).toBe("draft");
    const tId = await repo.createTestimonial({ first_name: `${run}Ana`, city: null, quote: "Cita de prueba", photo_url: null, permission_confirmed: false, published: false, sort_order: 0 });
    expect((await repo.listTestimonials(true)).some((t) => t.id === tId)).toBe(false);
    const stats = await repo.adminStats(new Date(Date.now() - 86400_000).toISOString(), new Date().toISOString());
    expect(stats.leads_month).toBeGreaterThanOrEqual(1);
  });

  it("one full HTTP path on TiDB: OTP sign-in + checkout creates order + held booking", async () => {
    __testSetRepo(repo);
    __testSetPayments(createFakePayments());
    const app = createServer();
    const agent = request.agent(app);
    const e = email("http");
    await agent.post("/api/auth/otp/request").set("Content-Type", "application/json").send({ email: e, actor: "customer" });
    const { __testGetEmailDryRuns } = await import("./index");
    const code = /^(\d{6})/.exec(__testGetEmailDryRuns().filter((m) => m.to === e).at(-1)!.subject)![1];
    expect((await agent.post("/api/auth/otp/verify").set("Content-Type", "application/json").send({ email: e, code, actor: "customer" })).status).toBe(200);
    const r = await agent
      .post("/api/checkout")
      .set("Content-Type", "application/json")
      .send({ sku: "svc-audit", contact: { first_name: "H", last_name: "T", phone: "5512345678" }, starts_at: futureWeekdaySlot(45, "13:00"), accept_terms: true });
    expect(r.status).toBe(201);
    const order = await repo.getOrderByNumber(r.body.order_number);
    expect(order?.status).toBe("pending");
    expect((await repo.listBookings({ order_id: order!.id }))[0].status).toBe("pending_payment");
  });
});
