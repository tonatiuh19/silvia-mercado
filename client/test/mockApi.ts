import type { AxiosAdapter, InternalAxiosRequestConfig } from "axios";
import { api } from "@/lib/api";
import type { Product, PublicSiteResponse } from "@shared/api";

type Handler = (body: any, config: InternalAxiosRequestConfig) => { status?: number; data?: unknown } | Promise<{ status?: number; data?: unknown }>;
export type Call = { method: string; url: string; body: any; params: any };

/**
 * Fake HTTP layer for component specs: routes "METHOD /path" to handlers, records every call.
 * Never touches the network; components still go through Redux thunks + axios exactly as in prod.
 */
export function mockApi(routes: Record<string, Handler>) {
  const calls: Call[] = [];
  const adapter: AxiosAdapter = async (config) => {
    const method = (config.method || "get").toUpperCase();
    // Grids put their state in the query string: match on the path, expose the query as params.
    const [url, qs = ""] = String(config.url || "").split("?");
    // JSON bodies are parsed; binary uploads (File / Blob, e.g. images) are passed through as-is.
    const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;
    config.params = { ...Object.fromEntries(new URLSearchParams(qs)), ...(config.params ?? {}) };
    calls.push({ method, url, body, params: config.params });
    const key = Object.keys(routes).find((k) => {
      const [m, pattern] = k.split(" ");
      if (m !== method) return false;
      const re = new RegExp(`^${pattern.replace(/:[a-z_]+/gi, "[^/]+")}$`);
      return re.test(url);
    });
    const out = key ? await routes[key](body, config) : { status: 404, data: { error: "errors.notFound" } };
    const status = out.status ?? 200;
    const response = { data: out.data ?? {}, status, statusText: String(status), headers: {}, config, request: {} };
    if (status >= 400) {
      const err: any = new Error(`Request failed with status code ${status}`);
      err.isAxiosError = true;
      err.response = response;
      err.config = config;
      throw err;
    }
    return response;
  };
  api.defaults.adapter = adapter;
  return { calls };
}

export const PRODUCTS: Product[] = [
  { id: 1, sku: "book-digital", kind: "book", name: "Edición Digital", description: "Descarga inmediata", price_cents: 2900, compare_at_cents: null, billing: "one_time", duration_min: null, is_physical: false, includes_digital: true, includes_session_sku: null, features: ["PDF, EPUB y MOBI"], popular: false, active: true, sort_order: 1 },
  { id: 2, sku: "book-physical", kind: "book", name: "Edición Física", description: "Pasta dura + edición digital", price_cents: 4700, compare_at_cents: null, billing: "one_time", duration_min: null, is_physical: true, includes_digital: true, includes_session_sku: null, features: ["Pasta dura"], popular: true, active: true, sort_order: 2 },
  { id: 4, sku: "svc-audit", kind: "service", name: "Auditoría Financiera", description: null, price_cents: 29700, compare_at_cents: null, billing: "one_time", duration_min: 30, is_physical: false, includes_digital: false, includes_session_sku: null, features: ["Revisión financiera completa"], popular: false, active: true, sort_order: 1 },
  { id: 5, sku: "svc-wealth-plan", kind: "service", name: "Plan de Construcción de Riqueza", description: null, price_cents: 59700, compare_at_cents: null, billing: "one_time", duration_min: 60, is_physical: false, includes_digital: false, includes_session_sku: null, features: ["Estrategia a tu medida"], popular: true, active: true, sort_order: 2 },
];

export const SITE: PublicSiteResponse = {
  products: PRODUCTS,
  testimonials: [],
  settings: { whatsapp_number: "", contact_email: "hola@example.com", social_instagram: "", social_facebook: "", social_linkedin: "", social_youtube: "", social_tiktok: "" },
};

export const siteState = (over: Partial<PublicSiteResponse> = {}) => ({
  site: { data: { ...SITE, ...over }, loading: false, error: null, posts: [], postsLoading: false, postsCategory: "" as const, post: null, postLoading: false, postError: null },
});

export const signedIn = (user = { id: 7, email: "ana@example.com", first_name: "Ana", last_name: "López", phone: "+525512345678", role: "customer" as const }) => ({
  auth: {
    customer: { user, bootstrapped: true, loadingMe: false, pendingEmail: null, requesting: false, verifying: false, error: null },
    admin: { user: null, bootstrapped: false, loadingMe: false, pendingEmail: null, requesting: false, verifying: false, error: null },
  },
});

// ── Fixture builders for page specs ──
import type { AdminSettings, Booking, Order } from "@shared/api";

export const booking = (over: Partial<Booking> = {}): Booking => ({
  id: 1, user_id: 7, product_id: 4, product_name: "Auditoría Financiera", order_id: 1, starts_at: "2030-01-08T17:00:00.000Z", ends_at: "2030-01-08T17:30:00.000Z",
  status: "confirmed", goal: null, meeting_url: "https://meet.example.com/x", reschedule_count: 0, customer_name: "Ana López", customer_email: "ana@example.com", customer_phone: "+525512345678", created_at: "2030-01-01T00:00:00Z", ...over,
});

export const order = (over: Partial<Order> = {}): Order => ({
  id: 9, order_number: "SM-XYZ999", kind: "book", status: "fulfilled", currency: "MXN", subtotal_cents: 2900, discount_cents: 0, coupon_code: null, shipping_cents: 0, total_cents: 2900,
  contact_name: "Ana López", contact_email: "ana@example.com", contact_phone: "+525512345678", shipping: null, carrier: null, tracking_number: null, shipped_at: null,
  needs_invoice: false, invoice: null, invoice_sent_at: null, payment_method: "card", paid_at: "2030-01-01T00:00:00Z", notes: null,
  items: [{ sku: "book-digital", name: "Edición Digital", unit_price_cents: 2900, quantity: 1 }], booking: null, ebooks: [], downloads: [{ format: "pdf", available: true }, { format: "epub", available: false }, { format: "mobi", available: false }], created_at: "2030-01-01T00:00:00Z", ...over,
});

export const SETTINGS: AdminSettings = { meeting_url: "", admin_notify_email: "", whatsapp_number: "", contact_email: "", social_instagram: "", social_facebook: "", social_linkedin: "", social_youtube: "", social_tiktok: "", free_chapter_url: "", asset_pdf_url: "", asset_epub_url: "", asset_mobi_url: "", booking_min_notice_hours: "24", booking_max_days_ahead: "60" };

export const adminSignedIn = (role: "owner" | "admin" | "content" = "owner") => ({
  auth: {
    customer: { user: null, bootstrapped: true, loadingMe: false, pendingEmail: null, requesting: false, verifying: false, error: null },
    admin: { user: { id: 1, email: "silvia@example.com", first_name: "Silvia", last_name: "Mercado", phone: null, role }, bootstrapped: true, loadingMe: false, pendingEmail: null, requesting: false, verifying: false, error: null },
  },
});

/** A server grid page (api/index.ts gridHandler): rows + total + paging, plus the legacy list key. */
export const gridPage = <T,>(list: T[], legacyKey = "rows", extra: { total?: number; page?: number; page_size?: number } = {}) => {
  // Copy: the store freezes what it receives, and specs keep mutating their own arrays.
  const rows = [...list];
  return {
  rows,
  total: extra.total ?? rows.length,
  page: extra.page ?? 1,
  page_size: extra.page_size ?? 25,
  [legacyKey]: rows,
  };
};
