/**
 * Edge cases and failure paths across the API: races, expired / abused links, outages, malformed input,
 * permission boundaries and every admin 404 / validation branch. Memory repo + fake Stripe (fast).
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __test, __testFailNextEmails, __testGetEmailDryRuns, __testSetRepo, createServer, paymentInfoFromIntent, sha256 } from "./index";
import { confirmUrl, futureWeekdaySlot, json, lastEmailTo, lastPaymentRef, setupTestApp, signIn, seedAdmin } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };
const shipping = { street: "Av. Reforma", ext_number: "100", neighborhood: "Juárez", city: "CDMX", state: "CDMX", postal_code: "06600" };
const hook = () => request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});

beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ asset_pdf_url: "https://files.example.com/libro.pdf", admin_notify_email: "silvia@example.com", meeting_url: "https://meet.example.com/x" });
});
afterEach(() => {
  delete process.env.CRON_SECRET;
  __testFailNextEmails(0);
});

async function paidDigitalOrder() {
  const agent = await signIn(ctx.app, "ana@example.com");
  await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
  const ref = lastPaymentRef(ctx.repo);
  ctx.payments.pay(ref);
  const r = await agent.get(confirmUrl(ctx.repo, ref));
  return { agent, ref, order: r.body.order };
}

describe("payment races", () => {
  it("'Cambiar algo' while the card payment is settling: the money still fulfills the order", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const c = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    // Stripe hadn't settled when the client clicked "Cambiar algo"…
    await json(agent, "post", "/api/checkout/cancel", { order: c.body.order_number });
    expect(ctx.repo.state.orders[0].status).toBe("cancelled");
    // …but the charge went through: the webhook revives the order and re-confirms the (still free) slot.
    ctx.payments.pay(ref);
    ctx.payments.webhook({ id: "evt_late", type: "payment_intent.succeeded", ref });
    await hook();
    expect(ctx.repo.state.orders[0].status).toBe("fulfilled");
    expect(ctx.repo.state.bookings[0].status).toBe("confirmed");
    expect(lastEmailTo("ana@example.com", "order_confirmation")).toBeTruthy();
  });

  it("a refunded / admin-cancelled order that was paid is never revived by a later event", async () => {
    const { ref, order } = await paidDigitalOrder();
    ctx.repo.state.orders[0].status = "cancelled";
    ctx.payments.webhook({ id: "evt_again", type: "payment_intent.succeeded", ref });
    await hook();
    expect(ctx.repo.state.orders[0].status).toBe("cancelled");
    expect(__testGetEmailDryRuns().filter((e) => e.template === "order_confirmation")).toHaveLength(1);
    expect(order.status).toBe("fulfilled");
  });

  it("cron and payment race: hold expired by cron, then paid → order fulfilled, slot confirmed", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.repo.state.bookings[0].hold_expires_at = new Date(Date.now() - 1000).toISOString();
    process.env.CRON_SECRET = "s";
    await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer s");
    expect(ctx.repo.state.orders[0].status).toBe("expired");
    ctx.payments.pay(ref); // the cancel lost the race at Stripe
    const r = await agent.get(confirmUrl(ctx.repo, ref));
    expect(r.body.order.status).toBe("fulfilled");
    expect(r.body.order.booking.status).toBe("confirmed");
  });

  it("two clients racing for the same slot: exactly one gets it", async () => {
    const slot = futureWeekdaySlot();
    const a = await signIn(ctx.app, "ana@example.com");
    const b = await signIn(ctx.app, "luis@example.com");
    const results = await Promise.all([a, b].map((ag) => json(ag, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(ctx.repo.state.bookings.filter((x) => x.status === "pending_payment")).toHaveLength(1);
  });

  it("webhook + confirm + duplicate webhook in parallel: one fulfillment, one email, one admin notice", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-physical", contact, shipping, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref);
    ctx.payments.webhook({ id: "evt_p", type: "payment_intent.succeeded", ref });
    await Promise.all([hook(), hook(), agent.get(confirmUrl(ctx.repo, ref)), agent.get(confirmUrl(ctx.repo, ref))]);
    expect(__testGetEmailDryRuns().filter((e) => e.template === "order_confirmation")).toHaveLength(1);
    expect(__testGetEmailDryRuns().filter((e) => e.template === "admin_notice")).toHaveLength(1);
    expect(ctx.repo.state.orders[0].status).toBe("paid");
  });
});

describe("webhook edge cases", () => {
  it("missing signature header or raw body → 400", async () => {
    expect((await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").send({})).status).toBe(400);
  });

  it("secret not configured → 503 (Stripe retries later)", async () => {
    ctx.payments.parseWebhook = () => {
      throw Object.assign(new Error("no secret"), { status: 503 });
    };
    expect((await hook()).status).toBe(503);
  });

  it("unrelated event types and unknown payments are acknowledged without side effects", async () => {
    ctx.payments.nextWebhook = { id: "evt_x", type: "charge.refunded", ref: null, info: null };
    expect((await hook()).body).toEqual({ received: true });
    ctx.payments.nextWebhook = { id: "evt_y", type: "payment_intent.succeeded", ref: { kind: "payment_intent", id: "pi_unknown" }, info: { status: "paid", payment_intent: "pi_unknown", subscription: null, payment_method: "card" } };
    expect((await hook()).body).toEqual({ received: true });
    expect(ctx.repo.state.orders).toHaveLength(0);
  });

  it("payment_failed keeps the order pending (client retries in the card form)", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.webhook({ id: "evt_f", type: "payment_intent.payment_failed", ref });
    await hook();
    expect(ctx.repo.state.orders[0].status).toBe("pending");
  });

  it("webhook payloads without a method type get it from Stripe", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref, "oxxo");
    ctx.payments.webhook({ id: "evt_m", type: "payment_intent.succeeded", ref });
    ctx.payments.nextWebhook!.info!.payment_method = null;
    await hook();
    expect(ctx.repo.state.orders[0].payment_method).toBe("oxxo");
  });

  it("subscription deleted before it was ever paid: no notice", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-vip", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.webhook({ id: "evt_d", type: "customer.subscription.deleted", ref });
    await hook();
    expect(lastEmailTo("silvia@example.com", "admin_notice")).toBeUndefined();
  });
});

describe("paymentInfoFromIntent", () => {
  it.each([
    [{ id: "pi", status: "succeeded" }, "paid"],
    [{ id: "pi", status: "processing" }, "processing"],
    [{ id: "pi", status: "requires_action", next_action: { type: "oxxo_display_details" } }, "processing"],
    [{ id: "pi", status: "requires_action", next_action: { type: "use_stripe_sdk" } }, "requires_payment"],
    [{ id: "pi", status: "requires_payment_method" }, "requires_payment"],
    [{ id: "pi", status: "canceled" }, "canceled"],
  ])("%o → %s", (pi, status) => {
    expect(paymentInfoFromIntent(pi).status).toBe(status);
  });
  it("reads the method type only from an expanded payment method", () => {
    expect(paymentInfoFromIntent({ id: "pi", status: "succeeded", payment_method: { type: "card" } }).payment_method).toBe("card");
    expect(paymentInfoFromIntent({ id: "pi", status: "succeeded", payment_method: "pm_123" }).payment_method).toBeNull();
  });
});

describe("checkout edge cases", () => {
  it("bundle requires a slot and shipping", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await json(agent, "post", "/api/checkout", { sku: "book-bundle", contact, shipping, accept_terms: true })).body.error).toBe("validation.slotRequired");
    expect((await json(agent, "post", "/api/checkout", { sku: "book-bundle", contact, starts_at: futureWeekdaySlot(), accept_terms: true })).body.error).toBe("validation.shippingRequired");
  });

  it("garbage slot strings and past slots are rejected", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: "mañana", accept_terms: true })).body.error).toBe("validation.slotRequired");
    expect((await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: "2020-01-06T17:00:00.000Z", accept_terms: true })).status).toBe(409);
    // Off-grid minute inside opening hours
    const odd = new Date(new Date(futureWeekdaySlot()).getTime() + 7 * 60000).toISOString();
    expect((await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: odd, accept_terms: true })).status).toBe(409);
  });

  it("a slot inside an admin block can't be bought", async () => {
    const slot = futureWeekdaySlot();
    (await ctx.repo.createBlocks([{ starts_at: new Date(new Date(slot).getTime() - 3600_000).toISOString(), ends_at: new Date(new Date(slot).getTime() + 3600_000).toISOString(), reason: "Vacaciones", kind: "vacation", all_day: false, series_id: null }], null))[0];
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true })).status).toBe(409);
  });

  it("price is always taken from the catalog, never from the client", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, price_cents: 1, total_cents: 1 });
    expect(ctx.payments.created[0].amountCents).toBe(2900);
    expect(ctx.repo.state.orders[0].total_cents).toBe(2900);
  });

  it("over-long fields are clamped, not stored raw", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact: { ...contact, first_name: "A".repeat(500) }, starts_at: futureWeekdaySlot(), goal: "x".repeat(5000), accept_terms: true });
    expect(ctx.repo.state.users[0].first_name).toHaveLength(80);
    expect(ctx.repo.state.bookings[0].goal).toHaveLength(1000);
  });

  it("cancel: bad number 400, already-closed order returns its status", async () => {
    const { agent, order } = await paidDigitalOrder();
    expect((await json(agent, "post", "/api/checkout/cancel", { order: "x" })).status).toBe(400);
    expect((await json(agent, "post", "/api/checkout/cancel", { order: order.order_number })).body).toEqual({ ok: true, status: "fulfilled" });
  });

  it("confirm on an already-final order doesn't call Stripe again", async () => {
    const { agent, ref } = await paidDigitalOrder();
    ctx.payments.retrievePayment = () => {
      throw new Error("must not be called");
    };
    expect((await agent.get(confirmUrl(ctx.repo, ref))).status).toBe(200);
  });

  it("Stripe not configured → 503 and nothing held", async () => {
    ctx.payments.createPayment = () => Promise.reject(Object.assign(new Error("payments not configured"), { status: 503, key: "errors.paymentsUnavailable" }));
    const agent = await signIn(ctx.app, "ana@example.com");
    const r = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    expect(r.status).toBe(503);
    expect(r.body.error).toBe("errors.paymentsUnavailable");
    expect(ctx.repo.state.bookings[0].status).toBe("expired");
  });

  it("order confirmation email outage doesn't undo the payment (downloads stay in the account)", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref);
    __testFailNextEmails(5);
    const r = await agent.get(confirmUrl(ctx.repo, ref));
    expect(r.body.order.status).toBe("fulfilled");
    expect(ctx.repo.state.emails.some((e) => e.status === "failed")).toBe(true);
    expect((await agent.get("/api/me/orders")).body.orders[0].downloads[0]).toEqual({ format: "pdf", available: true });
  });
});

describe("downloads", () => {
  async function token() {
    await paidDigitalOrder();
    return /\/api\/downloads\/([A-Za-z0-9_-]+)/.exec(lastEmailTo("ana@example.com", "order_confirmation")!.html)![1];
  }
  it("expired link", async () => {
    const t = await token();
    ctx.repo.state.downloads[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await request(ctx.app).get(`/api/downloads/${t}`)).headers.location).toBe("/cuenta/pedidos?descarga=vencida");
  });
  it("download limit reached", async () => {
    const t = await token();
    ctx.repo.state.downloads[0].download_count = 10;
    expect((await request(ctx.app).get(`/api/downloads/${t}`)).headers.location).toBe("/cuenta/pedidos?descarga=vencida");
  });
  it("refunded order", async () => {
    const t = await token();
    ctx.repo.state.orders[0].status = "refunded";
    expect((await request(ctx.app).get(`/api/downloads/${t}`)).headers.location).toBe("/cuenta/pedidos?descarga=vencida");
  });
  it("file removed from settings", async () => {
    const t = await token();
    await ctx.repo.setSettings({ asset_pdf_url: "" });
    expect((await request(ctx.app).get(`/api/downloads/${t}`)).headers.location).toBe("/cuenta/pedidos?descarga=pendiente");
  });
  it("forged token", async () => {
    expect((await request(ctx.app).get(`/api/downloads/not-a-token`)).headers.location).toBe("/cuenta/pedidos?descarga=vencida");
  });
  it("signed-in download: someone else's order, bad format, unpaid, file pending", async () => {
    const { order } = await paidDigitalOrder();
    const luis = await signIn(ctx.app, "luis@example.com");
    expect((await luis.get(`/api/me/orders/${order.id}/download/pdf`)).status).toBe(404);
    const ana = await signIn(ctx.app, "ana@example.com");
    expect((await ana.get(`/api/me/orders/${order.id}/download/exe`)).status).toBe(404);
    expect((await ana.get(`/api/me/orders/abc/download/pdf`)).status).toBe(400);
    expect((await ana.get(`/api/me/orders/${order.id}/download/epub`)).status).toBe(302);
    expect((await ana.get(`/api/me/orders/${order.id}/download/epub`)).headers.location).toBe("/cuenta/pedidos?descarga=pendiente");
  });
  it("no download links are issued when no file is configured", async () => {
    await ctx.repo.setSettings({ asset_pdf_url: "" });
    await paidDigitalOrder();
    expect(ctx.repo.state.downloads).toHaveLength(0);
    expect(lastEmailTo("ana@example.com", "order_confirmation")!.html).toContain("muy pronto");
  });
});

describe("auth edge cases", () => {
  it("verify: unknown email, malformed code, admin actor for a customer", async () => {
    await signIn(ctx.app, "ana@example.com");
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "nadie@example.com", code: "123456", actor: "customer" })).body.error).toBe("validation.otpInvalid");
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code: "12", actor: "customer" })).body.error).toBe("validation.otpInvalid");
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code: "123456", actor: "admin" })).body.error).toBe("validation.otpInvalid");
  });

  it("expired code", async () => {
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const code = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    ctx.repo.state.otps[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code, actor: "customer" })).body.error).toBe("validation.otpExpired");
  });

  it("only the latest code works", async () => {
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const first = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const second = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    if (first !== second) expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code: first, actor: "customer" })).status).toBe(400);
    expect((await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code: second, actor: "customer" })).status).toBe(200);
  });

  it("email outage: 502 and the unsent code can't be used", async () => {
    __testFailNextEmails(1);
    const r = await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe("errors.otpSendFailed");
    expect(ctx.repo.state.otps[0].consumed_at).toBeTruthy();
  });

  it("the same email can be a customer and staff: two separate identities", async () => {
    const customer = await signIn(ctx.app, "silvia@example.com");
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    expect((await admin.get("/api/auth/me?actor=admin")).body.user.role).toBe("owner");
    expect((await customer.get("/api/auth/me")).body.user.role).toBe("customer");
    expect((await customer.get("/api/admin/stats")).status).toBe(401);
  });

  it("customer and admin sessions are independent cookies", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    expect((await admin.get("/api/auth/me")).status).toBe(401);
    await json(admin, "post", "/api/auth/logout", { actor: "customer" });
    expect((await admin.get("/api/auth/me?actor=admin")).status).toBe(200);
  });

  it("expired session, tampered cookie, malformed cookie encoding", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    ctx.repo.state.sessions[0].expires_at = new Date(Date.now() - 1000).toISOString();
    expect((await agent.get("/api/auth/me")).status).toBe(401);
    expect((await request(ctx.app).get("/api/auth/me").set("Cookie", "sm_customer_sid=forged")).status).toBe(401);
    expect((await request(ctx.app).get("/api/auth/me").set("Cookie", "sm_customer_sid=%E0%A4%A")).status).toBe(401);
  });

  it("a deactivated staff member loses access immediately", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    ctx.repo.state.admins[0].active = false;
    expect((await admin.get("/api/admin/stats")).status).toBe(401);
  });

  it("session cookie is HttpOnly + SameSite=Lax (Secure in production)", async () => {
    await json(request(ctx.app), "post", "/api/auth/otp/request", { email: "ana@example.com", actor: "customer" });
    const code = /^(\d{6})/.exec(lastEmailTo("ana@example.com", "otp")!.subject)![1];
    process.env.VERCEL_ENV = "production";
    const r = await json(request(ctx.app), "post", "/api/auth/otp/verify", { email: "ana@example.com", code, actor: "customer" });
    delete process.env.VERCEL_ENV;
    const cookie = String(r.headers["set-cookie"]);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(cookie).toMatch(/Secure/);
    expect(cookie).not.toContain(code);
  });
});

describe("leads edge cases", () => {
  it("re-requesting while pending issues a new link and invalidates the old one", async () => {
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "free_chapter" });
    const old = /token=([A-Za-z0-9_-]+)/.exec(lastEmailTo("ana@example.com", "lead_confirm")!.html)![1];
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", first_name: "Ana", source: "free_chapter" });
    const fresh = /token=([A-Za-z0-9_-]+)/.exec(lastEmailTo("ana@example.com", "lead_confirm")!.html)![1];
    expect((await request(ctx.app).get(`/api/leads/confirm?token=${old}`)).headers.location).toBe("/confirmacion?estado=invalido");
    expect((await request(ctx.app).get(`/api/leads/confirm?token=${fresh}`)).headers.location).toContain("estado=ok");
    expect(ctx.repo.state.leads).toHaveLength(1);
    expect(ctx.repo.state.leads[0].first_name).toBe("Ana");
  });

  it("an unsubscribed contact who signs up again must re-confirm", async () => {
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "newsletter" });
    ctx.repo.state.leads[0].status = "unsubscribed";
    const r = await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "newsletter" });
    expect(r.body.status).toBe("pending");
  });

  it("unknown unsubscribe token / missing confirm token", async () => {
    expect((await request(ctx.app).get("/api/leads/unsubscribe?token=nope")).headers.location).toBe("/confirmacion?estado=invalido");
    expect((await request(ctx.app).get("/api/leads/confirm")).headers.location).toBe("/confirmacion?estado=invalido");
  });

  it("nurture walks all 3 steps with the right gaps and stops", async () => {
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "free_chapter" });
    const l = ctx.repo.state.leads[0];
    Object.assign(l, { status: "confirmed", confirmed_at: new Date(Date.now() - 30 * 86400_000).toISOString() });
    const { runNurture } = await import("./index");
    for (const step of [1, 2, 3]) {
      expect(await runNurture(new Date())).toBe(1);
      expect(l.nurture_step).toBe(step);
      l.nurture_last_at = new Date(Date.now() - 30 * 86400_000).toISOString();
    }
    expect(await runNurture(new Date())).toBe(0);
  });

  it("nurture email outage: retried next day, step not skipped", async () => {
    await json(request(ctx.app), "post", "/api/leads", { email: "ana@example.com", source: "free_chapter" });
    Object.assign(ctx.repo.state.leads[0], { status: "confirmed", confirmed_at: new Date(Date.now() - 3 * 86400_000).toISOString() });
    const { runNurture } = await import("./index");
    __testFailNextEmails(1);
    expect(await runNurture(new Date())).toBe(0);
    expect(ctx.repo.state.leads[0].nurture_step).toBe(0);
    expect(await runNurture(new Date())).toBe(1);
  });

  it("honeypot on contact + corporate", async () => {
    expect((await json(request(ctx.app), "post", "/api/contact", { website: "x" })).status).toBe(201);
    expect((await json(request(ctx.app), "post", "/api/corporate", { website: "x" })).status).toBe(201);
    expect(ctx.repo.state.contact).toHaveLength(0);
    expect(ctx.repo.state.corporate).toHaveLength(0);
  });
});

describe("booking management edge cases", () => {
  async function confirmed() {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref);
    await agent.get(confirmUrl(ctx.repo, ref));
    return /\/reserva\/([A-Za-z0-9_.-]+)/.exec(lastEmailTo("ana@example.com", "order_confirmation")!.html)![1];
  }
  it("reschedule: garbage date, unavailable slot, onto another client's slot", async () => {
    const token = await confirmed();
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/reschedule`, { starts_at: "nope" })).body.error).toBe("validation.slotRequired");
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/reschedule`, { starts_at: "2020-01-06T17:00:00.000Z" })).status).toBe(409);
    const other = futureWeekdaySlot(5);
    const luis = await signIn(ctx.app, "luis@example.com");
    await json(luis, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: other, accept_terms: true });
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/reschedule`, { starts_at: other })).body.error).toBe("errors.slotTaken");
  });
  it("cancelled bookings can't be rescheduled", async () => {
    const token = await confirmed();
    await json(request(ctx.app), "post", `/api/bookings/manage/${token}/cancel`, {});
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/reschedule`, { starts_at: futureWeekdaySlot(6) })).body.error).toBe("errors.tooLateToChange");
  });
  it("the manage link is stable: confirmation, reminder and account page all give the same, still-valid link", async () => {
    const token = await confirmed();
    expect(token).toMatch(/^\d+\.[A-Za-z0-9_-]{32}$/);
    const b = ctx.repo.state.bookings[0];
    b.starts_at = new Date(Date.now() + 24 * 3600_000).toISOString();
    const { runBookingReminders } = await import("./index");
    await runBookingReminders(new Date());
    const fromReminder = /\/reserva\/([A-Za-z0-9_.-]+)/.exec(lastEmailTo("ana@example.com", "booking_reminder")!.html)![1];
    expect(fromReminder).toBe(token);
    expect((await request(ctx.app).get(`/api/bookings/manage/${token}`)).status).toBe(200);
  });

  it("forged, tampered or legacy-unknown manage tokens are 404", async () => {
    const token = await confirmed();
    const [id, sig] = token.split(".");
    const flip = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    for (const bad of [`${id}.${flip}`, `${Number(id) + 1}.${sig}`, `${id}.short`, "nope", `${id}`]) {
      expect((await request(ctx.app).get(`/api/bookings/manage/${encodeURIComponent(bad)}`)).status, bad).toBe(404);
    }
  });

  it("links sent before the stable format (random token, stored hash) keep working", async () => {
    await confirmed();
    const legacy = "legacyRandomToken1234567890abcdef";
    ctx.repo.state.bookings[0].manage_token_hash = sha256(legacy);
    expect((await request(ctx.app).get(`/api/bookings/manage/${legacy}`)).status).toBe(200);
  });

  it("reminder email outage: retried on the next cron run", async () => {
    await confirmed();
    ctx.repo.state.bookings[0].starts_at = new Date(Date.now() + 24 * 3600_000).toISOString();
    const { runBookingReminders } = await import("./index");
    __testFailNextEmails(1);
    expect(await runBookingReminders(new Date())).toBe(0);
    expect(await runBookingReminders(new Date())).toBe(1);
  });
});

describe("availability edge cases", () => {
  it("unknown / inactive / unschedulable products", async () => {
    expect((await request(ctx.app).get("/api/availability")).status).toBe(404);
    expect((await request(ctx.app).get("/api/availability?sku=book-digital")).body.error).toBe("errors.noScheduling");
    ctx.repo.state.products.find((p) => p.sku === "svc-audit")!.active = false;
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit")).status).toBe(404);
  });
  it("days are clamped to 1..31 and bad dates fall back to today", async () => {
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit&days=999")).body.days).toHaveLength(31);
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit&days=-3")).body.days).toHaveLength(14);
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit&days=0")).body.days).toHaveLength(14);
    const today = (await request(ctx.app).get("/api/availability?sku=svc-audit&days=1")).body.days[0].date;
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit&days=1&from=2027-13-99")).body.days[0].date).toBe(today);
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit&days=1&from=2027-02-30")).body.days[0].date).toBe(today);
  });
  it("respects admin notice / horizon settings", async () => {
    await ctx.repo.setSettings({ booking_max_days_ahead: "0" });
    const r = await request(ctx.app).get("/api/availability?sku=svc-audit&days=31");
    expect(r.body.days.flatMap((d: any) => d.slots)).toEqual([]);
  });
  it("the bundle's slots use its 60-minute session", async () => {
    expect((await request(ctx.app).get("/api/availability?sku=book-bundle")).body.duration_min).toBe(60);
  });
});

describe("admin: every not-found and validation branch", () => {
  let admin: Awaited<ReturnType<typeof signIn>>;
  beforeEach(async () => {
    admin = await signIn(ctx.app, "silvia@example.com", "admin");
  });

  it("orders", async () => {
    expect((await admin.get("/api/admin/orders/999")).status).toBe(404);
    expect((await json(admin, "patch", "/api/admin/orders/999", { notes: "x" })).status).toBe(404);
    const { order } = await paidDigitalOrder();
    expect((await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "shipped", carrier: "DHL", tracking_number: "1" })).body.error).toBe("errors.notPhysical");
    expect((await admin.get("/api/admin/orders?status=fulfilled")).body.orders).toHaveLength(1);
    expect((await admin.get("/api/admin/orders?status=bogus")).body.orders).toHaveLength(1);
    const notes = await json(admin, "patch", `/api/admin/orders/${order.id}`, { notes: "  Llamar  " });
    expect(notes.body.order.notes).toBe("Llamar");
    expect((await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "refunded" })).body.order.status).toBe("refunded");
    expect((await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "paid" })).body.error).toBe("errors.invalidTransition");
  });

  it("bookings", async () => {
    expect((await json(admin, "patch", "/api/admin/bookings/999", { status: "completed" })).status).toBe(404);
    expect((await admin.get("/api/admin/bookings?scope=past")).body.bookings).toEqual([]);
  });

  it("availability blocks delete + overlapping rules", async () => {
    const b = await json(admin, "post", "/api/admin/availability/blocks", { kind: "other", all_day: true, start_date: "2030-01-01", end_date: "2030-01-01" });
    expect((await json(admin, "delete", `/api/admin/availability/blocks/${b.body.blocks[0].id}`)).status).toBe(200);
    expect((await json(admin, "put", "/api/admin/availability", { rules: [{ weekday: 1, start_time: "10:00", end_time: "14:00" }, { weekday: 1, start_time: "12:00", end_time: "16:00" }] })).body.error).toBe("validation.overlappingRules");
    expect((await json(admin, "put", "/api/admin/availability", { rules: [] })).body.rules).toEqual([]);
    expect((await request(ctx.app).get("/api/availability?sku=svc-audit")).body.days.flatMap((d: any) => d.slots)).toEqual([]);
  });

  it("messages", async () => {
    expect((await json(admin, "patch", "/api/admin/contact/999", { status: "replied" })).status).toBe(404);
    expect((await json(admin, "patch", "/api/admin/corporate/999", { status: "won" })).status).toBe(404);
    const id = await ctx.repo.createCorporateRequest({ company: "ACME", contact_name: "L", email: "l@example.com", employees_range: "1-50", format: "platica", topics: [], city: "X", ip: null });
    expect((await json(admin, "patch", `/api/admin/corporate/${id}`, { status: "nope" })).status).toBe(400);
    expect((await json(admin, "patch", `/api/admin/corporate/${id}`, { status: "won" })).status).toBe(200);
  });

  it("products", async () => {
    expect((await admin.get("/api/admin/products")).body.products.length).toBe(6);
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { name: "   " })).body.error).toBe("validation.nameRequired");
    const r = await json(admin, "patch", "/api/admin/products/book-digital", { name: "Digital", description: "", compare_at_cents: -5, features: "not-an-array" });
    expect(r.body.product).toMatchObject({ name: "Digital", description: null, compare_at_cents: 0, features: [] });
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { compare_at_cents: null })).body.product.compare_at_cents).toBeNull();
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 99_999_999 })).body.error).toBe("validation.price");
  });

  it("settings", async () => {
    expect((await admin.get("/api/admin/settings")).body.settings.booking_min_notice_hours).toBe("24");
    expect((await json(admin, "put", "/api/admin/settings", { whatsapp_number: "123" })).body.error).toBe("validation.phone");
    expect((await json(admin, "put", "/api/admin/settings", { admin_notify_email: "a@example.com, b@example.com" })).status).toBe(200);
    expect((await json(admin, "put", "/api/admin/settings", { admin_notify_email: "a@example.com, nope" })).body.error).toBe("validation.email");
    expect((await json(admin, "put", "/api/admin/settings", { social_instagram: "instagram.com/x" })).body.error).toBe("validation.url");
    expect((await json(admin, "put", "/api/admin/settings", { whatsapp_number: "" })).body.settings.whatsapp_number).toBe("");
  });

  it("notifications go to every admin_notify_email address, else the active owners", async () => {
    await seedAdmin("silvia@example.com", "owner");
    await seedAdmin("editor@example.com", "content");
    await seedAdmin("old@example.com", "owner", { active: false });
    await ctx.repo.setSettings({ admin_notify_email: "" });
    await json(request(ctx.app), "post", "/api/contact", { name: "Ana", email: "ana@example.com", topic: "otro", message: "Una pregunta larga" });
    expect(lastEmailTo("silvia@example.com", "admin_notice")).toBeTruthy();
    expect(lastEmailTo("editor@example.com", "admin_notice")).toBeUndefined();
    expect(lastEmailTo("old@example.com", "admin_notice")).toBeUndefined();
    await ctx.repo.setSettings({ admin_notify_email: "a@example.com,b@example.com" });
    await json(request(ctx.app), "post", "/api/contact", { name: "Ana", email: "ana@example.com", topic: "otro", message: "Otra pregunta larga" });
    expect(lastEmailTo("a@example.com", "admin_notice")).toBeTruthy();
    expect(lastEmailTo("b@example.com", "admin_notice")).toBeTruthy();
  });

  it("testimonials", async () => {
    expect((await admin.get("/api/admin/testimonials")).body.testimonials).toEqual([]);
    const body = { first_name: "Ana", quote: "Excelente asesoría", permission_confirmed: true, published: true };
    expect((await json(admin, "put", "/api/admin/testimonials/999", body)).status).toBe(404);
    expect((await json(admin, "delete", "/api/admin/testimonials/999")).status).toBe(404);
    const c = await json(admin, "post", "/api/admin/testimonials", body);
    expect((await json(admin, "put", `/api/admin/testimonials/${c.body.testimonial.id}`, { ...body, quote: "x" })).body.error).toBe("validation.messageShort");
    expect((await json(admin, "put", `/api/admin/testimonials/${c.body.testimonial.id}`, { ...body, published: false })).body.testimonial.published).toBe(false);
    expect((await request(ctx.app).get("/api/public/site")).body.testimonials).toEqual([]);
    expect((await json(admin, "delete", `/api/admin/testimonials/${c.body.testimonial.id}`)).status).toBe(200);
  });

  it("blog", async () => {
    const words = `<p>${"palabra ".repeat(40)}</p>`;
    const live = { title: "T", excerpt: "E", body_html: words, category: "ahorro", status: "published" };
    expect((await admin.get("/api/admin/blog/999")).status).toBe(404);
    expect((await json(admin, "put", "/api/admin/blog/999", live)).status).toBe(404);
    expect((await json(admin, "post", "/api/admin/blog", { ...live, title: "" })).body.error).toBe("validation.titleRequired");
    expect((await json(admin, "post", "/api/admin/blog", { ...live, excerpt: "" })).body.error).toBe("validation.excerptRequired");
    expect((await json(admin, "post", "/api/admin/blog", { ...live, body_html: "<p> </p>" })).body.error).toBe("validation.bodyRequired");
    // Drafts may be incomplete (that's what autosave saves).
    expect((await json(admin, "post", "/api/admin/blog", { title: "Idea", excerpt: "", body_html: "", category: "ahorro", status: "draft" })).status).toBe(201);
    const a = await json(admin, "post", "/api/admin/blog", { ...live, title: "Uno", slug: "Mi Slug!!" });
    expect(a.body.post.slug).toBe("mi-slug");
    const b = await json(admin, "post", "/api/admin/blog", { ...live, title: "Dos" });
    expect((await json(admin, "put", `/api/admin/blog/${b.body.post.id}`, { ...live, title: "Dos", slug: "mi-slug" })).body.error).toBe("errors.slugTaken");
    // Saving a post with its own slug is fine.
    expect((await json(admin, "put", `/api/admin/blog/${a.body.post.id}`, { ...live, title: "Uno", slug: "mi-slug", excerpt: "E2" })).status).toBe(200);
    expect((await admin.get(`/api/admin/blog/${a.body.post.id}`)).body.post.excerpt).toBe("E2");
    expect((await admin.get("/api/admin/blog")).body.total).toBe(3);
  });

  it("CSV export headers", async () => {
    const r = await admin.get("/api/admin/leads.csv");
    expect(r.headers["content-disposition"]).toMatch(/attachment; filename="leads-\d{4}-\d{2}-\d{2}\.csv"/);
    expect(r.text.startsWith("﻿email,")).toBe(true);
  });
});

describe("HTTP hardening", () => {
  it("malformed JSON → 400 errors.invalidJson; huge body → 413", async () => {
    const r = await request(ctx.app).post("/api/contact").set("Content-Type", "application/json").send('{"name":');
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("errors.invalidJson");
    const big = await request(ctx.app).post("/api/contact").set("Content-Type", "application/json").send(JSON.stringify({ message: "x".repeat(1_100_000) }));
    expect(big.status).toBe(413);
    expect(big.body.error).toBe("errors.tooLarge");
  });

  it("unexpected errors are a generic 500 without internals", async () => {
    const broken = setupTestApp();
    broken.repo.listProducts = () => Promise.reject(new Error("ER_ACCESS_DENIED: password for root@10.0.0.1"));
    const r = await request(broken.app).get("/api/public/site");
    expect(r.status).toBe(500);
    expect(r.body).toEqual({ error: "errors.server" });
    expect(JSON.stringify(r.body)).not.toContain("root");
  });

  it("every write needs JSON (CSRF guard) except the Stripe webhook", async () => {
    for (const path of ["/api/contact", "/api/checkout", "/api/admin/settings", "/api/auth/logout"]) {
      expect((await request(ctx.app).post(path).type("form").send("a=1")).status).toBe(415);
    }
    expect((await request(ctx.app).post("/api/webhooks/stripe").type("text").send("x")).status).not.toBe(415);
  });

  it("CORS only allows the site origin; no X-Powered-By; API responses are no-store", async () => {
    const r = await request(ctx.app).get("/api/health").set("Origin", "https://evil.example.com");
    expect(r.headers["access-control-allow-origin"]).toBe("https://silviamercadofinanzas.com");
    expect(r.headers["x-powered-by"]).toBeUndefined();
    expect(r.headers["cache-control"]).toBe("no-store");
  });

  it("public site data is cacheable at the edge", async () => {
    expect((await request(ctx.app).get("/api/public/site")).headers["cache-control"]).toContain("s-maxage=300");
  });

  it("cron daily: auth + purge + nurture", async () => {
    expect((await request(ctx.app).get("/api/cron/daily")).status).toBe(401);
    process.env.CRON_SECRET = "s";
    await signIn(ctx.app, "ana@example.com");
    ctx.repo.state.sessions[0].expires_at = new Date(Date.now() - 1000).toISOString();
    const r = await request(ctx.app).get("/api/cron/daily").set("Authorization", "Bearer s");
    expect(r.body).toEqual({ ok: true, nurture: 0 });
    expect(ctx.repo.state.sessions).toHaveLength(0);
  });

  it("cron without CRON_SECRET configured is closed, not open", async () => {
    expect((await request(ctx.app).get("/api/cron/daily").set("Authorization", "Bearer undefined")).status).toBe(401);
  });

  it("settings are re-read on every request under test (no stale cache between tests)", async () => {
    await ctx.repo.setSettings({ whatsapp_number: "5215511111111" });
    expect((await __test.readSettings()).whatsapp_number).toBe("5215511111111");
  });

  it("the default export handles a request (Vercel entry)", async () => {
    __testSetRepo(ctx.repo);
    const mod = await import("./index");
    const r = await request((req: any, res: any) => mod.default(req, res)).get("/api/health");
    expect(r.body.ok).toBe(true);
    expect(createServer).toBeTypeOf("function");
  });
});
