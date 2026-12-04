/**
 * The real Stripe gateway's webhook parsing, offline: payloads are signed with Stripe's own SDK
 * (generateTestHeaderString), so signature checks and the event → PaymentRef mapping run for real.
 */
import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __test } from "./index";

const SECRET = "whsec_test_offline";
const sign = (payload: object, secret = SECRET) => {
  const raw = JSON.stringify(payload);
  return { raw: Buffer.from(raw), sig: Stripe.webhooks.generateTestHeaderString({ payload: raw, secret }) };
};
const event = (type: string, object: object) => ({ id: `evt_${type}`, object: "event", type, data: { object } });

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  process.env.STRIPE_SECRET_KEY ||= "sk_test_offline";
});
afterEach(() => {
  delete process.env.STRIPE_WEBHOOK_SECRET;
});

describe("stripePayments.parseWebhook", () => {
  const gw = () => __test.stripePayments;

  it("payment_intent events → PaymentIntent ref + status", () => {
    const { raw, sig } = sign(event("payment_intent.succeeded", { id: "pi_1", object: "payment_intent", status: "succeeded", payment_method: "pm_1" }));
    const e = gw().parseWebhook(raw, sig);
    expect(e).toMatchObject({ id: "evt_payment_intent.succeeded", type: "payment_intent.succeeded", ref: { kind: "payment_intent", id: "pi_1" }, info: { status: "paid", payment_method: null } });
  });

  it("OXXO voucher displayed → processing", () => {
    const { raw, sig } = sign(event("payment_intent.requires_action", { id: "pi_2", object: "payment_intent", status: "requires_action", next_action: { type: "oxxo_display_details" } }));
    expect(gw().parseWebhook(raw, sig).info?.status).toBe("processing");
  });

  it("subscription events → Subscription ref (active = paid, canceled = canceled)", () => {
    let s = sign(event("customer.subscription.updated", { id: "sub_1", object: "subscription", status: "active" }));
    expect(gw().parseWebhook(s.raw, s.sig)).toMatchObject({ ref: { kind: "subscription", id: "sub_1" }, info: { status: "paid" } });
    s = sign(event("customer.subscription.deleted", { id: "sub_1", object: "subscription", status: "canceled" }));
    expect(gw().parseWebhook(s.raw, s.sig).info?.status).toBe("canceled");
    s = sign(event("customer.subscription.updated", { id: "sub_1", object: "subscription", status: "past_due" }));
    expect(gw().parseWebhook(s.raw, s.sig).info?.status).toBe("requires_payment");
  });

  it("invoice.paid finds the subscription in the new (parent) and legacy shapes", () => {
    let s = sign(event("invoice.paid", { id: "in_1", object: "invoice", status: "paid", parent: { subscription_details: { subscription: "sub_9" } } }));
    expect(gw().parseWebhook(s.raw, s.sig)).toMatchObject({ ref: { kind: "subscription", id: "sub_9" }, info: { status: "paid" } });
    s = sign(event("invoice.paid", { id: "in_2", object: "invoice", status: "paid", subscription: "sub_8" }));
    expect(gw().parseWebhook(s.raw, s.sig).ref).toEqual({ kind: "subscription", id: "sub_8" });
    s = sign(event("invoice.paid", { id: "in_3", object: "invoice", status: "paid" }));
    expect(gw().parseWebhook(s.raw, s.sig).ref).toBeNull();
  });

  it("other objects → no ref", () => {
    const { raw, sig } = sign(event("charge.refunded", { id: "ch_1", object: "charge" }));
    expect(gw().parseWebhook(raw, sig)).toMatchObject({ ref: null, info: null });
  });

  it("rejects a wrong secret, a tampered body and a stale timestamp", () => {
    const good = sign(event("payment_intent.succeeded", { id: "pi_1", object: "payment_intent", status: "succeeded" }));
    const bad = sign(event("payment_intent.succeeded", { id: "pi_1", object: "payment_intent", status: "succeeded" }), "whsec_other");
    expect(() => gw().parseWebhook(bad.raw, bad.sig)).toThrow();
    expect(() => gw().parseWebhook(Buffer.from(good.raw.toString().replace("pi_1", "pi_X")), good.sig)).toThrow();
    const raw = good.raw.toString();
    const old = Stripe.webhooks.generateTestHeaderString({ payload: raw, secret: SECRET, timestamp: Math.floor(Date.now() / 1000) - 3600 });
    expect(() => gw().parseWebhook(good.raw, old)).toThrow();
  });

  it("missing secret → 503-tagged error (Stripe retries)", () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    const { raw, sig } = sign(event("payment_intent.succeeded", { id: "pi_1", object: "payment_intent" }));
    try {
      gw().parseWebhook(raw, sig);
      throw new Error("should throw");
    } catch (e: any) {
      expect(e.status).toBe(503);
    }
  });

  it("missing secret key → createPayment fails with errors.paymentsUnavailable", async () => {
    const key = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    await expect(gw().createPayment({ orderId: 1, orderNumber: "SM-AAAAAA", sku: "x", email: "a@example.com", name: "A", description: "d", amountCents: 1000, mode: "payment", methods: ["card"] })).rejects.toMatchObject({ status: 503, key: "errors.paymentsUnavailable" });
    process.env.STRIPE_SECRET_KEY = key;
  });
});
