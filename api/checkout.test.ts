import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { __testGetEmailDryRuns } from "./index";
import { futureWeekdaySlot, json, lastEmailTo, confirmUrl, lastPaymentRef, setupTestApp, signIn } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };
const shipping = { street: "Av. Reforma", ext_number: "100", neighborhood: "Juárez", city: "Ciudad de México", state: "CDMX", postal_code: "06600" };

beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ asset_pdf_url: "https://files.example.com/libro.pdf", meeting_url: "https://meet.example.com/silvia", admin_notify_email: "silvia@example.com" });
});

describe("book checkout", () => {
  it("requires a signed-in (email-verified) customer", async () => {
    const r = await json(request(ctx.app), "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    expect(r.status).toBe(401);
  });

  it("digital: pay → confirm → download links, fulfilled, admin notified", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const r = await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ client_secret: expect.stringMatching(/^pi_test_\d+_secret_/), amount_cents: 2900, methods: ["card", "oxxo"], hold_expires_at: null });
    const input = ctx.payments.created[0];
    expect(input).toMatchObject({ amountCents: 2900, mode: "payment", methods: ["card", "oxxo"], email: "ana@example.com", name: "Ana López" });

    const payRef = lastPaymentRef(ctx.repo);
    // Not paid yet: confirm leaves it pending.
    const pending = await agent.get(confirmUrl(ctx.repo, payRef!));
    expect(pending.body.order.status).toBe("pending");

    ctx.payments.pay(payRef);
    const done = await agent.get(confirmUrl(ctx.repo, payRef!));
    expect(done.status).toBe(200);
    expect(done.body.order.status).toBe("fulfilled");
    expect(done.body.order.downloads).toEqual([
      { format: "pdf", available: true },
      { format: "epub", available: false },
      { format: "mobi", available: false },
    ]);
    const mail = lastEmailTo("ana@example.com", "order_confirmation")!;
    expect(mail.html).toContain("/api/downloads/");
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.subject).toContain("Nueva compra");

    // Download link redirects to the asset and counts.
    const token = /\/api\/downloads\/([A-Za-z0-9_-]+)/.exec(mail.html)![1];
    const dl = await request(ctx.app).get(`/api/downloads/${token}`);
    expect(dl.status).toBe(302);
    expect(dl.headers.location).toBe("https://files.example.com/libro.pdf");
    expect(ctx.repo.state.downloads[0].download_count).toBe(1);

    // Customer account lists it.
    const mine = await agent.get("/api/me/orders");
    expect(mine.body.orders).toHaveLength(1);
    const own = await agent.get(`/api/me/orders/${done.body.order.id}/download/pdf`);
    expect(own.headers.location).toBe("https://files.example.com/libro.pdf");
  });

  it("fulfillment runs exactly once (webhook + success page race)", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const payRef = lastPaymentRef(ctx.repo);
    ctx.payments.pay(payRef);
    ctx.payments.webhook({ id: "evt_1", type: "payment_intent.succeeded", ref: payRef });
    const hook = () => request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    await Promise.all([hook(), agent.get(confirmUrl(ctx.repo, payRef!))]);
    const dup = await hook();
    expect(dup.body.duplicate).toBe(true);
    expect(__testGetEmailDryRuns().filter((e) => e.template === "order_confirmation")).toHaveLength(1);
  });

  it("webhook rejects a bad signature", async () => {
    const r = await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "forged").send({ id: "evt_x" });
    expect(r.status).toBe(400);
  });

  it("physical: requires shipping, stays 'paid' until shipped, admin ships with tracking", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const missing = await json(agent, "post", "/api/checkout", { sku: "book-physical", contact, accept_terms: true });
    expect(missing.body.error).toBe("validation.shippingRequired");
    const r = await json(agent, "post", "/api/checkout", { sku: "book-physical", contact, shipping, accept_terms: true, needs_invoice: true, invoice: { rfc: "GOMT800101AB1", legal_name: "Ana López", tax_regime: "612", postal_code: "06600", cfdi_use: "G03" } });
    expect(r.status).toBe(201);
    const order = ctx.repo.state.orders[0];
    ctx.payments.pay((order.stripe_payment_intent || order.stripe_subscription_id)!);
    const done = await agent.get(confirmUrl(ctx.repo, order.stripe_payment_intent!));
    expect(done.body.order.status).toBe("paid");
    expect(done.body.order.invoice.rfc).toBe("GOMT800101AB1");
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.html).toContain("GOMT800101AB1");

    process.env.ADMIN_EMAILS = "silvia@example.com";
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const noTracking = await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "shipped" });
    expect(noTracking.body.error).toBe("validation.trackingRequired");
    const shipped = await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "shipped", carrier: "Estafeta", tracking_number: "EST123", invoice_sent: true });
    expect(shipped.body.order).toMatchObject({ status: "shipped", carrier: "Estafeta", tracking_number: "EST123" });
    expect(shipped.body.order.invoice_sent_at).toBeTruthy();
    expect(lastEmailTo("ana@example.com", "order_shipped")!.html).toContain("EST123");
    const back = await json(admin, "patch", `/api/admin/orders/${order.id}`, { status: "pending" });
    expect(back.body.error).toBe("errors.invalidTransition");
    delete process.env.ADMIN_EMAILS;
  });

  it("a canceled PaymentIntent (e.g. OXXO voucher expired) cancels the order", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const payRef = lastPaymentRef(ctx.repo);
    ctx.payments.webhook({ id: "evt_exp", type: "payment_intent.canceled", ref: payRef });
    await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    expect(ctx.repo.state.orders[0]).toMatchObject({ status: "cancelled" });
  });

  it("unknown or inactive products are 404", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await json(agent, "post", "/api/checkout", { sku: "nope", contact, accept_terms: true })).status).toBe(404);
    ctx.repo.state.products.find((p) => p.sku === "book-digital")!.active = false;
    expect((await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true })).status).toBe(404);
  });

  it("another customer can't read my checkout", async () => {
    const ana = await signIn(ctx.app, "ana@example.com");
    await json(ana, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const payRef = lastPaymentRef(ctx.repo);
    const luis = await signIn(ctx.app, "luis@example.com");
    expect((await luis.get(confirmUrl(ctx.repo, payRef!))).status).toBe(404);
  });

  it("marketing opt-in creates a confirmed lead", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true, marketing_opt_in: true });
    expect(ctx.repo.state.leads[0]).toMatchObject({ email: "ana@example.com", status: "confirmed", source: "checkout" });
  });
});

describe("consultation checkout", () => {
  it("holds the slot, card only, confirms on payment with ICS + meeting link", async () => {
    const slot = futureWeekdaySlot();
    const agent = await signIn(ctx.app, "ana@example.com");
    const avail = await request(ctx.app).get(`/api/availability?sku=svc-wealth-plan&from=${slot.slice(0, 10)}&days=3`);
    expect(avail.status).toBe(200);
    expect(avail.body.duration_min).toBe(60);

    const r = await json(agent, "post", "/api/checkout", { sku: "svc-wealth-plan", contact, starts_at: slot, goal: "Quiero invertir", accept_terms: true });
    expect(r.status).toBe(201);
    expect(ctx.payments.created[0].methods).toEqual(["card"]);
    expect(r.body.hold_expires_at).toBeTruthy();
    expect(ctx.repo.state.bookings[0]).toMatchObject({ status: "pending_payment", starts_at: slot });

    // The held slot disappears for everyone else.
    const after = await request(ctx.app).get(`/api/availability?sku=svc-audit&from=${slot.slice(0, 10)}&days=3`);
    expect(after.body.days.flatMap((d: any) => d.slots)).not.toContain(slot);
    const luis = await signIn(ctx.app, "luis@example.com");
    const clash = await json(luis, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    expect(clash.status).toBe(409);
    expect(clash.body.error).toBe("errors.slotTaken");

    const payRef = lastPaymentRef(ctx.repo);
    ctx.payments.pay(payRef);
    const done = await agent.get(confirmUrl(ctx.repo, payRef!));
    expect(done.body.order.status).toBe("fulfilled");
    expect(done.body.order.booking).toMatchObject({ status: "confirmed", meeting_url: "https://meet.example.com/silvia" });
    const mail = lastEmailTo("ana@example.com", "order_confirmation")!;
    expect(mail.attachments?.[0].content).toContain("BEGIN:VEVENT");
    expect(mail.html).toContain("/reserva/");
  });

  it("rejects slots outside availability", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const sunday = new Date(futureWeekdaySlot());
    while (sunday.getUTCDay() !== 0) sunday.setUTCDate(sunday.getUTCDate() + 1);
    const r = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: sunday.toISOString(), accept_terms: true });
    expect(r.status).toBe(409);
  });

  it("VIP coaching is a monthly subscription", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-vip", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    expect(ctx.payments.created[0]).toMatchObject({ mode: "subscription", amountCents: 199700 });
  });

  it("bundle includes a 60-minute session and shipping", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    const r = await json(agent, "post", "/api/checkout", { sku: "book-bundle", contact, shipping, starts_at: futureWeekdaySlot(), accept_terms: true });
    expect(r.status).toBe(201);
    const b = ctx.repo.state.bookings[0];
    expect((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000).toBe(60);
  });
});

describe("Payment Element specifics", () => {
  it("OXXO voucher issued: confirm reports processing and keeps the order pending", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.setStatus(ref, "processing");
    const r = await agent.get(confirmUrl(ctx.repo, ref));
    expect(r.body).toMatchObject({ payment_status: "processing", order: { status: "pending" } });
    // Paid in store days later → webhook fulfills.
    ctx.payments.pay(ref, "oxxo");
    ctx.payments.webhook({ id: "evt_oxxo", type: "payment_intent.succeeded", ref });
    await request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    expect(ctx.repo.state.orders[0]).toMatchObject({ status: "fulfilled", payment_method: "oxxo" });
  });

  it("Stripe failure releases the held slot and returns a friendly error", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    ctx.payments.failNext = true;
    const slot = futureWeekdaySlot();
    const r = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    expect(r.status).toBe(502);
    expect(r.body.error).toBe("errors.paymentsUnavailable");
    expect(ctx.repo.state.bookings[0].status).toBe("expired");
    expect(ctx.repo.state.orders[0].status).toBe("cancelled");
  });

  it("cron expires a lapsed hold and cancels its PaymentIntent", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.repo.state.bookings[0].hold_expires_at = new Date(Date.now() - 1000).toISOString();
    process.env.CRON_SECRET = "s3cret";
    const c = await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer s3cret");
    delete process.env.CRON_SECRET;
    expect(c.body.expired).toBe(1);
    expect(ctx.payments.canceled).toEqual([ref]);
    expect(ctx.repo.state.orders[0].status).toBe("expired");
  });

  it("paid after the hold lapsed: confirms the slot if still free", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.repo.state.bookings[0].status = "expired";
    ctx.payments.pay(ref);
    const r = await agent.get(confirmUrl(ctx.repo, ref));
    expect(r.body.order.booking.status).toBe("confirmed");
  });

  it("paid after the hold lapsed and someone took the slot: order paid, Silvia warned", async () => {
    const slot = futureWeekdaySlot();
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.repo.state.bookings[0].status = "expired";
    const luis = await signIn(ctx.app, "luis@example.com");
    await json(luis, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    ctx.payments.pay(ref);
    const r = await agent.get(confirmUrl(ctx.repo, ref));
    expect(r.body.order.status).toBe("fulfilled");
    expect(r.body.order.booking.status).toBe("expired");
    expect(r.body.order.notes).toContain("reagendar");
    expect(lastEmailTo("silvia@example.com", "admin_notice")!.html).toContain("se ocupó");
  });

  it("VIP subscription: invoice.paid webhook fulfills; cancellation notifies Silvia", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    await json(agent, "post", "/api/checkout", { sku: "svc-vip", contact, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    expect(ref).toMatch(/^sub_test_/);
    ctx.payments.pay(ref);
    ctx.payments.webhook({ id: "evt_inv", type: "invoice.paid", ref });
    const hook = () => request(ctx.app).post("/api/webhooks/stripe").set("Content-Type", "application/json").set("stripe-signature", "valid-signature").send({});
    await hook();
    expect(ctx.repo.state.orders[0].status).toBe("fulfilled");
    ctx.payments.webhook({ id: "evt_del", type: "customer.subscription.deleted", ref });
    await hook();
    expect(ctx.repo.state.orders[0].notes).toContain("cancelada");
  });

  it("confirm rejects malformed order numbers", async () => {
    const agent = await signIn(ctx.app, "ana@example.com");
    expect((await agent.get("/api/checkout/confirm?order=nope")).status).toBe(400);
  });

  it("'Cambiar algo' releases the order + held slot and cancels the payment, never a paid one", async () => {
    const slot = futureWeekdaySlot();
    const agent = await signIn(ctx.app, "ana@example.com");
    const first = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    const c = await json(agent, "post", "/api/checkout/cancel", { order: first.body.order_number });
    expect(c.body.status).toBe("cancelled");
    expect(ctx.payments.canceled).toEqual([ref]);
    // Same slot is free again for the same client.
    const again = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
    expect(again.status).toBe(201);
    ctx.payments.pay(lastPaymentRef(ctx.repo));
    expect((await json(agent, "post", "/api/checkout/cancel", { order: again.body.order_number })).body.error).toBe("errors.alreadyPaid");
    const luis = await signIn(ctx.app, "luis@example.com");
    expect((await json(luis, "post", "/api/checkout/cancel", { order: again.body.order_number })).status).toBe(404);
  });
});
