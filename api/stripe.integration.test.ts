/**
 * Real Stripe TEST-mode API (slow lane, DB_TESTS=1): the gateway against Stripe itself.
 * Uses the shared sandbox key from .env; every object it creates is canceled in afterAll.
 * Skips (passes) when there's no sk_test_ key, and refuses live keys.
 */
import Stripe from "stripe";
import { afterAll, describe, expect, it } from "vitest";
import { __test, type PaymentRef } from "./index";

const key = process.env.STRIPE_SECRET_KEY || "";
const enabled = key.startsWith("sk_test_");
const created: PaymentRef[] = [];
const base = { orderId: 999999, orderNumber: "SM-TEST00", sku: "book-digital", email: "smtest-stripe@example.com", name: "Prueba Stripe", description: "Prueba automatizada", amountCents: 2900 };

afterAll(async () => {
  for (const ref of created) await __test.stripePayments.cancelPayment(ref);
});

describe.skipIf(!enabled)("Stripe gateway (test mode)", () => {
  const gw = __test.stripePayments;
  const stripe = new Stripe(key);

  it("book PaymentIntent: MXN, card + oxxo explicitly, metadata, 3-day voucher", async () => {
    const { ref, clientSecret } = await gw.createPayment({ ...base, mode: "payment", methods: ["card", "oxxo"] });
    created.push(ref);
    expect(ref.kind).toBe("payment_intent");
    expect(clientSecret).toMatch(/^pi_.+_secret_/);
    const pi = await stripe.paymentIntents.retrieve(ref.id);
    expect(pi).toMatchObject({ amount: 2900, currency: "mxn", metadata: { order_number: "SM-TEST00", sku: "book-digital" } });
    expect(pi.payment_method_types.sort()).toEqual(["card", "oxxo"]);
    expect(pi.payment_method_options?.oxxo?.expires_after_days).toBe(3);
    expect((await gw.retrievePayment(ref)).status).toBe("requires_payment");
  });

  it("consultation PaymentIntent: card only; paying with a test card → paid; cancel after paid is a no-op", async () => {
    const { ref } = await gw.createPayment({ ...base, sku: "svc-audit", amountCents: 29700, mode: "payment", methods: ["card"] });
    expect((await stripe.paymentIntents.retrieve(ref.id)).payment_method_types).toEqual(["card"]);
    await stripe.paymentIntents.confirm(ref.id, { payment_method: "pm_card_visa" });
    expect(await gw.retrievePayment(ref)).toMatchObject({ status: "paid", payment_method: "card", payment_intent: ref.id });
    await gw.cancelPayment(ref); // must not throw
    expect((await gw.retrievePayment(ref)).status).toBe("paid");
  });

  it("declined card leaves it payable (retry in the form)", async () => {
    const { ref } = await gw.createPayment({ ...base, mode: "payment", methods: ["card"] });
    created.push(ref);
    await stripe.paymentIntents.confirm(ref.id, { payment_method: "pm_card_chargeDeclined" }).catch(() => undefined);
    expect((await gw.retrievePayment(ref)).status).toBe("requires_payment");
  });

  it("cancel → canceled", async () => {
    const { ref } = await gw.createPayment({ ...base, mode: "payment", methods: ["card"] });
    await gw.cancelPayment(ref);
    expect((await gw.retrievePayment(ref)).status).toBe("canceled");
  });

  it("VIP subscription: incomplete until the first invoice is paid; product reused", async () => {
    const { ref, clientSecret } = await gw.createPayment({ ...base, sku: "svc-vip", amountCents: 199700, mode: "subscription", methods: ["card"], description: "Coaching VIP" });
    created.push(ref);
    expect(ref.kind).toBe("subscription");
    expect(clientSecret).toMatch(/_secret_/);
    expect((await gw.retrievePayment(ref)).status).toBe("requires_payment");
    const sub = await stripe.subscriptions.retrieve(ref.id);
    expect(sub.items.data[0].price).toMatchObject({ unit_amount: 199700, currency: "mxn", recurring: { interval: "month" }, product: "sm_svc-vip" });
    const again = await gw.createPayment({ ...base, sku: "svc-vip", amountCents: 199700, mode: "subscription", methods: ["card"], description: "Coaching VIP" });
    created.push(again.ref);
    expect((await stripe.subscriptions.retrieve(again.ref.id)).items.data[0].price.product).toBe("sm_svc-vip");
  });
});
