/**
 * Shared test harness: the real Express app on the in-memory repo + a fake Stripe.
 * Never touches the network: emails are dry-runs (notifySandbox under VITEST), payments are faked.
 */
import type { AdminRole } from "../shared/api";
import type { BlogWrite } from "./index";
import request from "supertest";
import type { Express } from "express";
import {
  __testClearEmailDryRuns,
  __testGetEmailDryRuns,
  __testSetPayments,
  __testSetRepo,
  createServer,
  localDate,
  addDaysToDate,
  weekdayOf,
  zonedToUtc,
  type CreatePaymentInput,
  type PaymentInfo,
  type PaymentRef,
  type PaymentsApi,
  type WebhookEvent,
} from "./index";
import { createMemoryRepo } from "./testMemoryRepo";

/** Fake Stripe: PaymentIntents (pi_test_N) and subscriptions (sub_test_N) held in memory. */
export type FakePayments = PaymentsApi & {
  created: CreatePaymentInput[];
  payments: Map<string, PaymentInfo>;
  canceled: string[];
  failNext: boolean;
  pay(id: string, method?: string): void;
  setStatus(id: string, status: PaymentInfo["status"]): void;
  webhook(event: { id: string; type: string; ref: string }): void;
  nextWebhook: WebhookEvent | null;
};

export function createFakePayments(): FakePayments {
  let n = 0;
  const fake: FakePayments = {
    created: [],
    payments: new Map(),
    canceled: [],
    failNext: false,
    nextWebhook: null,
    async createPayment(input) {
      if (fake.failNext) {
        fake.failNext = false;
        throw new Error("stripe down");
      }
      fake.created.push(input);
      const kind = input.mode === "subscription" ? "subscription" : "payment_intent";
      const id = `${kind === "subscription" ? "sub" : "pi"}_test_${++n}`;
      fake.payments.set(id, { status: "requires_payment", payment_intent: kind === "payment_intent" ? id : null, subscription: kind === "subscription" ? id : null, payment_method: null });
      return { ref: { kind, id } as PaymentRef, clientSecret: `${id}_secret_x` };
    },
    async retrievePayment(ref) {
      const p = fake.payments.get(ref.id);
      if (!p) throw new Error("no such payment");
      return { ...p };
    },
    async cancelPayment(ref) {
      fake.canceled.push(ref.id);
      const p = fake.payments.get(ref.id);
      if (p) p.status = "canceled";
    },
    parseWebhook(_raw, signature) {
      if (signature !== "valid-signature" || !fake.nextWebhook) throw new Error("bad signature");
      return fake.nextWebhook;
    },
    pay(id, method = "card") {
      fake.payments.set(id, { ...fake.payments.get(id)!, status: "paid", payment_method: method });
    },
    setStatus(id, status) {
      fake.payments.set(id, { ...fake.payments.get(id)!, status });
    },
    webhook({ id, type, ref }) {
      const info = fake.payments.get(ref)!;
      fake.nextWebhook = { id, type, ref: { kind: ref.startsWith("sub_") ? "subscription" : "payment_intent", id: ref } as PaymentRef, info: { ...info } };
    },
  };
  return fake;
}

/** /api/checkout/confirm URL for the order that owns a Stripe id. */
export const confirmUrl = (repo: ReturnType<typeof createMemoryRepo>, ref: string) =>
  `/api/checkout/confirm?order=${repo.state.orders.find((o) => o.stripe_payment_intent === ref || o.stripe_subscription_id === ref)!.order_number}`;

/** The Stripe id stored on the latest order (PaymentIntent or Subscription). */
export const lastPaymentRef = (repo: ReturnType<typeof createMemoryRepo>) => {
  const o = repo.state.orders.at(-1)!;
  return (o.stripe_subscription_id || o.stripe_payment_intent)!;
};

let currentRepo: ReturnType<typeof createMemoryRepo> | null = null;

export function setupTestApp(): { app: Express; repo: ReturnType<typeof createMemoryRepo>; payments: FakePayments } {
  const repo = createMemoryRepo();
  currentRepo = repo;
  const payments = createFakePayments();
  __testSetRepo(repo);
  __testSetPayments(payments);
  __testClearEmailDryRuns();
  return { app: createServer(), repo, payments };
}

export function lastEmailTo(to: string, template?: string) {
  const list = __testGetEmailDryRuns().filter((e) => e.to === to && (!template || e.template === template));
  return list[list.length - 1];
}

/** Adds a staff member to the current in-memory repo (staff come from the `admins` table, never env). */
export async function seedAdmin(email: string, role: AdminRole = "owner", over: { active?: boolean } = {}) {
  const repo = currentRepo!;
  const e = email.trim().toLowerCase();
  const existing = await repo.getAdminByEmail(e);
  const a = existing ?? (await repo.createAdmin({ email: e, first_name: null, last_name: null, role, created_by: null }));
  await repo.updateAdmin(a.id, { role, ...over });
  return (await repo.getAdminById(a.id))!;
}

/**
 * Passwordless sign-in through the real routes; returns an agent carrying the session cookie.
 * actor "admin": the email is seeded as staff first (owner unless `role` says otherwise).
 */
export async function signIn(app: Express, email: string, actor: "customer" | "admin" = "customer", role: AdminRole = "owner") {
  if (actor === "admin") await seedAdmin(email, role);
  const agent = request.agent(app);
  const r1 = await agent.post("/api/auth/otp/request").set("Content-Type", "application/json").send({ email, actor });
  if (r1.status !== 200) throw new Error(`otp request ${r1.status} ${JSON.stringify(r1.body)}`);
  const code = /^(\d{6})/.exec(lastEmailTo(email.trim().toLowerCase(), "otp")?.subject || "")?.[1];
  if (!code) throw new Error("no OTP email captured");
  const r2 = await agent.post("/api/auth/otp/verify").set("Content-Type", "application/json").send({ email, code, actor });
  if (r2.status !== 200) throw new Error(`otp verify ${r2.status} ${JSON.stringify(r2.body)}`);
  return agent;
}

/** A weekday slot (Mexico City 11:00) at least `minDaysAhead` days out. */
export function futureWeekdaySlot(minDaysAhead = 3, time = "11:00"): string {
  let date = addDaysToDate(localDate(new Date()), minDaysAhead);
  while ([0, 6].includes(weekdayOf(date))) date = addDaysToDate(date, 1);
  return zonedToUtc(date, time).toISOString();
}

export const json = (agent: ReturnType<typeof request.agent> | ReturnType<typeof request>, method: "post" | "put" | "patch" | "delete", url: string, body?: unknown) =>
  (agent as any)[method](url).set("Content-Type", "application/json").send(body ?? {});

/** A complete post as the repo stores it (override what the test cares about). */
export function blogWrite(over: Partial<BlogWrite & { published_at: string | null }> = {}): BlogWrite & { published_at: string | null } {
  return {
    slug: "ahorro-101", title: "Ahorro 101", excerpt: "Empieza hoy a ahorrar con un método simple.", body_html: "<h2 id=\"paso-1\">Paso 1</h2><p>Aparta antes de gastar.</p>", body_editor: null, category: "ahorro", cover_url: null, cover_alt: null, cover_media_id: null, cta: "libro",
    status: "published", scheduled_at: null, seo_title: null, seo_description: null, focus_keyword: null, word_count: 6, reading_minutes: 1, tags: [], published_at: "2030-01-01T12:00:00.000Z",
    ...over,
  };
}
