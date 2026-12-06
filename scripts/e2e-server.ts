/**
 * End-to-end test server (Playwright, e2e/*.spec.ts): the REAL React app (Vite) + the REAL Express API,
 * on the in-memory database with fake Stripe and sandboxed email. Never touches TiDB, Stripe or Resend.
 *
 *   npm run test:e2e      (Playwright starts this on :5180)
 *
 * Test-only helpers (exist only in this process, never in api/index.ts):
 *   POST /__e2e/reset              fresh seeded database
 *   GET  /__e2e/code?to=           last sign-in code emailed to that address
 *   GET  /__e2e/emails?to=         templates sent to that address (+ links found in them)
 *   GET  /__e2e/last-order?email=  latest order number for that customer
 *   POST /__e2e/pay?order=SM-…     mark that order's payment as paid at "Stripe" (card form can't run offline)
 *   GET  /__e2e/blob/<path>        images "uploaded to Vercel Blob" (kept in memory)
 */
process.env.E2E = "1";
process.env.NOTIFY_SANDBOX = "true";
process.env.COMING_SOON = "";
process.env.JWT_SECRET ||= "e2e-only-secret";
process.env.STRIPE_PUBLISHABLE_KEY = "pk_test_e2e";

import express from "express";
import { createServer as createVite } from "vite";
import { __testClearEmailDryRuns, __testGetEmailDryRuns, __testSetBlobStore, __testSetEbookStore, __testSetPayments, __testSetRepo, createServer } from "../api/index";
import { createMemoryRepo } from "../api/testMemoryRepo";
import { createFakePayments } from "../api/testHelpers";

const PORT = Number(process.env.E2E_PORT || 5180);
let repo = createMemoryRepo();
let payments = createFakePayments();
/** Uploaded images (fake Vercel Blob), served back at /__e2e/blob/… so pages really load them. */
const blobs = new Map<string, { bytes: Buffer; type: string }>();
/** Book PDFs (fake private storage: uploaded straight to the API, read back in ranges). */
const books = new Map<string, Buffer>();

const ago = (days: number) => new Date(Date.now() - days * 86400_000).toISOString();

async function seed() {
  repo = createMemoryRepo();
  payments = createFakePayments();
  __testSetRepo(repo);
  __testSetPayments(payments);
  __testClearEmailDryRuns();
  blobs.clear();
  books.clear();
  __testSetEbookStore({
    access: "private",
    uploadTicket: async () => ({ mode: "direct" }),
    putDirect: async (p, b) => void books.set(p, b),
    size: async (p) => books.get(p)?.length ?? null,
    readRange: async (p, a, b) => books.get(p)!.subarray(a, b + 1),
  });
  __testSetBlobStore({ put: async (path, bytes, type) => (blobs.set(path, { bytes, type }), `/__e2e/blob/${path}`) });
  const s = repo.state;
  await repo.setSettings({ meeting_url: "https://meet.example.com/silvia", admin_notify_email: "silvia@e2e.test", contact_email: "hola@e2e.test", asset_pdf_url: "https://files.example.com/libro.pdf", booking_min_notice_hours: "1", booking_max_days_ahead: "90", free_chapter_url: "https://files.example.com/capitulo.pdf" });
  // Staff: one owner, one content editor.
  await repo.createAdmin({ email: "silvia@e2e.test", first_name: "Silvia", last_name: "Mercado", role: "owner", created_by: null });
  await repo.createAdmin({ email: "editor@e2e.test", first_name: "Edi", last_name: null, role: "content", created_by: null });
  // A free-order coupon (lets flows complete without the Stripe card iframe).
  await repo.createCoupon({ code: "GRATIS100", description: "E2E", discount_type: "percent", discount_value: 100, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: null, once_per_customer: false, min_purchase_cents: null, active: true });
  // Enough rows to page through: 40 orders, 30 leads, messages, posts, testimonials.
  const buyer = await repo.createUser({ email: "cliente@e2e.test", first_name: "Clara", last_name: "Cliente", phone: "+525512345678", role: "customer" });
  for (let i = 0; i < 40; i++) {
    s.orders.push({
      id: 9000 + i, order_number: `SM-E2E${String(i).padStart(2, "0")}`, user_id: buyer.id, kind: i % 3 ? "book" : "service", status: i % 5 === 0 ? "paid" : "fulfilled",
      subtotal_cents: 2900 + i * 100, shipping_cents: 0, total_cents: 2900 + i * 100, coupon_id: null, coupon_code: null, discount_cents: 0,
      contact_name: i % 4 === 0 ? "Bea Busqueda" : `Cliente ${i}`, contact_email: `c${i}@e2e.test`, contact_phone: null,
      shipping: i % 5 === 0 ? { street: "Calle 1", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "01000" } : null,
      carrier: null, tracking_number: null, shipped_at: null, needs_invoice: false, invoice: null, invoice_sent_at: null,
      stripe_session_id: null, stripe_payment_intent: null, stripe_subscription_id: null, payment_method: "card", paid_at: ago(i), notes: null, created_at: ago(i),
    } as any);
    s.items.push({ order_id: 9000 + i, product_id: 1, sku: "book-digital", name: "Edición Digital", unit_price_cents: 2900, quantity: 1 } as any);
  }
  for (let i = 0; i < 30; i++)
    s.leads.push({ id: 7000 + i, email: `lead${i}@e2e.test`, first_name: i % 3 ? `Lead ${i}` : null, source: i % 2 ? "newsletter" : "free_chapter", status: i % 4 ? "confirmed" : "pending", nurture_step: i % 3, confirmed_at: null, created_at: ago(i), confirm_token_hash: null, unsubscribe_token: `u${i}`, nurture_last_at: null, unsubscribed_at: null } as any);
  s.contact.push({ id: 1, name: "Ana Mensaje", email: "ana@e2e.test", topic: "libro", message: "¿Tienen versión impresa?", status: "new", created_at: ago(1) });
  s.corporate.push({ id: 2, company: "ACME", contact_name: "Paty", email: "p@acme.test", employees_range: "500+", format: "en_linea", topics: ["Ahorro"], city: "León", status: "new", created_at: ago(2) });
  s.testimonials.push({ id: 1, first_name: "Lucía", city: "Puebla", quote: "Por fin ahorro cada mes", photo_url: null, permission_confirmed: true, published: true, sort_order: 0 });
}

async function main() {
  await seed();
  const app = express();
  app.use(express.json());
  app.post("/__e2e/reset", async (_req, res) => {
    await seed();
    res.json({ ok: true });
  });
  const sentTo = (to: string) => __testGetEmailDryRuns().filter((e) => e.to === to.trim().toLowerCase());
  app.get(/^\/__e2e\/blob\/(.+)$/, (req, res) => {
    const b = blobs.get((req.params as unknown as string[])[0]);
    return b ? res.type(b.type).send(b.bytes) : res.status(404).end();
  });
  app.get("/__e2e/code", (req, res) => {
    const otp = sentTo(String(req.query.to)).filter((e) => e.template === "otp").at(-1);
    const code = /^(\d{6})/.exec(otp?.subject ?? "")?.[1];
    return code ? res.json({ code }) : res.status(404).json({ error: "no code" });
  });
  app.get("/__e2e/emails", (req, res) => {
    res.json(sentTo(String(req.query.to)).map((e) => ({ template: e.template, subject: e.subject, links: [...e.html.matchAll(/href="([^"]+)"/g)].map((m) => m[1]) })));
  });
  app.get("/__e2e/last-order", (req, res) => {
    const o = repo.state.orders.filter((x) => x.contact_email === String(req.query.email).toLowerCase()).at(-1);
    return o ? res.json({ order_number: o.order_number, status: o.status }) : res.status(404).json({ error: "none" });
  });
  app.post("/__e2e/pay", async (req, res) => {
    const order = repo.state.orders.find((o) => o.order_number === req.query.order);
    const id = order?.stripe_payment_intent || order?.stripe_subscription_id;
    const p = id ? payments.payments.get(id) : null;
    if (!p) return res.status(404).json({ error: "no payment" });
    Object.assign(p, { status: "paid", payment_method: "card" });
    res.json({ ok: true });
  });

  const api = createServer();
  app.use((req, res, next) => (/^\/(api\/|sitemap\.xml)/.test(req.path) ? api(req, res, next) : next()));
  const vite = await createVite({ server: { middlewareMode: true, hmr: false }, appType: "spa", logLevel: "warn" });
  app.use(vite.middlewares);
  app.listen(PORT, () => console.log(`✅ E2E app → http://localhost:${PORT} (in-memory DB, fake Stripe, sandboxed email)`));
}

void main();
