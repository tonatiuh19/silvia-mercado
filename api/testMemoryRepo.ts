/**
 * In-memory implementation of the API `Repo` (tests only).
 * Mirrors the TiDB implementation's semantics (filters, ordering, atomic transitions, slot conflicts)
 * so route tests run in milliseconds with no network. `*.integration.test.ts` prove the SQL side.
 */
import type { AdminStats, AvailabilityBlock, AvailabilityRule, BlogPost, ContactMessage, CorporateLead, Coupon, OrderItem, Product, Testimonial } from "../shared/api";
import { gridInMemory, type GridEntity } from "./index";
import type { AdminRow, EbookAccessRow, EbookRow, BlogPostRow, BlogRevisionRow, MediaRow, BookingRow, DownloadTokenRow, LeadRow, OrderRow, OtpRow, Range, Repo, UserRow } from "./index";

const SEED_PRODUCTS: Array<Omit<Product, "id">> = [
  { sku: "book-digital", kind: "book", name: "Edición Digital", description: "Descarga inmediata", price_cents: 2900, compare_at_cents: null, billing: "one_time", duration_min: null, is_physical: false, includes_digital: true, includes_session_sku: null, features: ["PDF, EPUB y MOBI"], popular: false, active: true, sort_order: 1 },
  { sku: "book-physical", kind: "book", name: "Edición Física", description: "Pasta dura + edición digital", price_cents: 4700, compare_at_cents: null, billing: "one_time", duration_min: null, is_physical: true, includes_digital: true, includes_session_sku: null, features: ["Pasta dura"], popular: true, active: true, sort_order: 2 },
  { sku: "book-bundle", kind: "book", name: "Bundle", description: "Libro + consultoría de 1 hora", price_cents: 9700, compare_at_cents: null, billing: "one_time", duration_min: 60, is_physical: true, includes_digital: true, includes_session_sku: "svc-wealth-plan", features: ["Edición física y digital"], popular: false, active: true, sort_order: 3 },
  { sku: "svc-audit", kind: "service", name: "Auditoría Financiera", description: null, price_cents: 29700, compare_at_cents: null, billing: "one_time", duration_min: 30, is_physical: false, includes_digital: false, includes_session_sku: null, features: [], popular: false, active: true, sort_order: 1 },
  { sku: "svc-wealth-plan", kind: "service", name: "Plan de Construcción de Riqueza", description: null, price_cents: 59700, compare_at_cents: null, billing: "one_time", duration_min: 60, is_physical: false, includes_digital: false, includes_session_sku: null, features: [], popular: true, active: true, sort_order: 2 },
  { sku: "svc-vip", kind: "service", name: "Coaching VIP", description: null, price_cents: 199700, compare_at_cents: null, billing: "monthly", duration_min: 60, is_physical: false, includes_digital: false, includes_session_sku: null, features: [], popular: false, active: true, sort_order: 3 },
];

const nowIso = () => new Date().toISOString();
const t = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);
const clone = <T>(v: T): T => structuredClone(v);

export type MemoryState = ReturnType<typeof emptyState>;

function emptyState() {
  return {
    users: [] as UserRow[],
    otps: [] as OtpRow[],
    sessions: [] as Array<{ user_id: number; token_hash: string; expires_at: string }>,
    settings: {} as Record<string, string>,
    products: SEED_PRODUCTS.map((p, i) => ({ ...p, id: i + 1 })) as Product[],
    rules: [1, 2, 3, 4, 5].map((weekday, i) => ({ id: i + 1, weekday, start_time: "10:00", end_time: "18:00" })) as AvailabilityRule[],
    blocks: [] as AvailabilityBlock[],
    bookings: [] as Array<Omit<BookingRow, "product_name" | "customer_name" | "customer_email" | "customer_phone"> & { cancel_reason?: string | null }>,
    orders: [] as OrderRow[],
    items: [] as Array<OrderItem & { order_id: number; product_id: number }>,
    downloads: [] as DownloadTokenRow[],
    stripeEvents: new Set<string>(),
    leads: [] as LeadRow[],
    contact: [] as ContactMessage[],
    corporate: [] as CorporateLead[],
    testimonials: [] as Testimonial[],
    posts: [] as BlogPostRow[],
    previews: [] as Array<{ id: number; post_id: number | null; payload: string; created_by: number | null; expires_at: string }>,
    blogRevisions: [] as BlogRevisionRow[],
    slugRedirects: new Map<string, number>(),
    media: [] as MediaRow[],
    emails: [] as Array<{ to_email: string; template: string; status: string }>,
    coupons: [] as Coupon[],
    redemptions: [] as Array<{ coupon_id: number; order_id: number; user_id: number; discount_cents: number }>,
    admins: [] as AdminRow[],
    adminOtps: [] as OtpRow[],
    adminSessions: [] as Array<{ admin_id: number; token_hash: string; expires_at: string }>,
    ebooks: [] as EbookRow[],
    ebookAccess: [] as EbookAccessRow[],
    ebookDevices: [] as Array<{ id: number; access_id: number; device_hash: string; label: string | null; last_seen_at: string }>,
    loginLinks: [] as Array<{ user_id: number; token_hash: string; redirect: string; expires_at: string; used_at: string | null }>,
    seq: 100,
  };
}

export function createMemoryRepo(): Repo & { state: MemoryState } {
  const s = emptyState();
  const id = () => ++s.seq;

  const joinBooking = (b: (typeof s.bookings)[number]): BookingRow => {
    const p = s.products.find((x) => x.id === b.product_id)!;
    const u = s.users.find((x) => x.id === b.user_id)!;
    return clone({ ...b, product_name: p.name, customer_name: `${u.first_name || ""} ${u.last_name || ""}`.trim(), customer_email: u.email, customer_phone: u.phone });
  };

  const busy = (fromIso: string, toIso: string, now: string, exclude?: number) =>
    s.bookings.filter(
      (b) => b.id !== exclude && (b.status === "confirmed" || (b.status === "pending_payment" && t(b.hold_expires_at) > t(now))) && t(b.starts_at) < t(toIso) && t(b.ends_at) > t(fromIso),
    );

  const repo: Repo & { state: MemoryState } = {
    state: s,
    async getUserByEmail(email) {
      const u = s.users.find((x) => x.email === email);
      return u ? clone(u) : null;
    },
    async getUserById(uid) {
      const u = s.users.find((x) => x.id === uid);
      return u ? clone(u) : null;
    },
    async createUser(u) {
      const existing = s.users.find((x) => x.email === u.email);
      if (existing) return clone(existing);
      const row: UserRow = { id: id(), ...u, marketing_opt_in: false, last_login_at: null, created_at: nowIso() };
      s.users.push(row);
      return clone(row);
    },
    async updateUser(uid, patch) {
      const u = s.users.find((x) => x.id === uid);
      if (u) Object.assign(u, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async countOtpsSince(uid, since) {
      return s.otps.filter((o) => o.user_id === uid && t(o.created_at) >= t(since)).length;
    },
    async createOtp(o) {
      const row: OtpRow = { id: id(), user_id: o.user_id, code_hash: o.code_hash, attempts: 0, expires_at: o.expires_at, consumed_at: null, created_at: nowIso() };
      s.otps.push(row);
      return row.id;
    },
    async getActiveOtp(uid, now) {
      const list = s.otps.filter((o) => o.user_id === uid && !o.consumed_at && t(o.expires_at) > t(now)).sort((a, b) => b.id - a.id);
      return list[0] ? clone(list[0]) : null;
    },
    async bumpOtpAttempts(oid) {
      const o = s.otps.find((x) => x.id === oid);
      if (o) o.attempts++;
    },
    async consumeOtp(oid) {
      const o = s.otps.find((x) => x.id === oid);
      if (o) o.consumed_at = nowIso();
    },
    async createSession(x) {
      s.sessions.push({ user_id: x.user_id, token_hash: x.token_hash, expires_at: x.expires_at });
    },
    async getSessionUser(hash, now) {
      const sess = s.sessions.find((x) => x.token_hash === hash && t(x.expires_at) > t(now));
      return sess ? repo.getUserById(sess.user_id) : null;
    },
    async deleteSession(hash) {
      s.sessions = s.sessions.filter((x) => x.token_hash !== hash);
    },
    async purgeExpiredAuth(now) {
      s.sessions = s.sessions.filter((x) => t(x.expires_at) >= t(now));
      s.adminSessions = s.adminSessions.filter((x) => t(x.expires_at) >= t(now));
    },
    async grid(entity, query) {
      const source: Record<GridEntity, () => any[]> = {
        orders: () => s.orders,
        bookings: () => s.bookings.map(joinBooking),
        leads: () => s.leads,
        contact: () => s.contact,
        corporate: () => s.corporate,
        posts: () => s.posts.map(({ body_md: _b, body_html: _h, ...p }) => p),
        testimonials: () => s.testimonials,
        coupons: () => s.coupons,
        admins: () => s.admins,
      };
      return clone(gridInMemory(entity, source[entity](), query));
    },
    async getAdminByEmail(email) {
      const a = s.admins.find((x) => x.email === email);
      return a ? clone(a) : null;
    },
    async getAdminById(aid) {
      const a = s.admins.find((x) => x.id === aid);
      return a ? clone(a) : null;
    },
    async listAdmins() {
      const order = { owner: 0, admin: 1, content: 2 } as const;
      return clone([...s.admins].sort((a, b) => Number(b.active) - Number(a.active) || order[a.role] - order[b.role] || a.email.localeCompare(b.email)));
    },
    async createAdmin(a) {
      if (s.admins.some((x) => x.email === a.email)) throw Object.assign(new Error("Duplicate entry"), { code: "ER_DUP_ENTRY" });
      const row: AdminRow = { id: id(), email: a.email, first_name: a.first_name, last_name: a.last_name, role: a.role, active: true, last_login_at: null, created_by: a.created_by, created_at: nowIso() };
      s.admins.push(row);
      return clone(row);
    },
    async updateAdmin(aid, patch) {
      const a = s.admins.find((x) => x.id === aid);
      if (a) Object.assign(a, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async countAdminOtpsSince(aid, since) {
      return s.adminOtps.filter((o) => o.user_id === aid && t(o.created_at) >= t(since)).length;
    },
    async createAdminOtp(o) {
      const row: OtpRow = { id: id(), user_id: o.admin_id, code_hash: o.code_hash, attempts: 0, expires_at: o.expires_at, consumed_at: null, created_at: nowIso() };
      s.adminOtps.push(row);
      return row.id;
    },
    async getActiveAdminOtp(aid, now) {
      const list = s.adminOtps.filter((o) => o.user_id === aid && !o.consumed_at && t(o.expires_at) > t(now)).sort((a, b) => b.id - a.id);
      return list[0] ? clone(list[0]) : null;
    },
    async bumpAdminOtpAttempts(oid) {
      const o = s.adminOtps.find((x) => x.id === oid);
      if (o) o.attempts++;
    },
    async consumeAdminOtp(oid) {
      const o = s.adminOtps.find((x) => x.id === oid);
      if (o) o.consumed_at = nowIso();
    },
    async createAdminSession(x) {
      s.adminSessions.push({ admin_id: x.admin_id, token_hash: x.token_hash, expires_at: x.expires_at });
    },
    async getSessionAdmin(hash, now) {
      const sess = s.adminSessions.find((x) => x.token_hash === hash && t(x.expires_at) > t(now));
      const a = sess ? s.admins.find((x) => x.id === sess.admin_id && x.active) : null;
      return a ? clone(a) : null;
    },
    async deleteAdminSession(hash) {
      s.adminSessions = s.adminSessions.filter((x) => x.token_hash !== hash);
    },
    async deleteAdminSessionsFor(aid) {
      s.adminSessions = s.adminSessions.filter((x) => x.admin_id !== aid);
    },
    async getSettings() {
      return { ...s.settings };
    },
    async setSettings(values) {
      Object.assign(s.settings, values);
    },
    async listProducts() {
      return clone([...s.products].sort((a, b) => a.kind.localeCompare(b.kind) || a.sort_order - b.sort_order));
    },
    async getProductBySku(sku) {
      const p = s.products.find((x) => x.sku === sku);
      return p ? clone(p) : null;
    },
    async getProductById(pid) {
      const p = s.products.find((x) => x.id === pid);
      return p ? clone(p) : null;
    },
    async updateProduct(sku, patch) {
      const p = s.products.find((x) => x.sku === sku);
      if (p) Object.assign(p, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async getAvailabilityRules() {
      return clone([...s.rules].sort((a, b) => a.weekday - b.weekday || a.start_time.localeCompare(b.start_time)));
    },
    async replaceAvailabilityRules(rules) {
      s.rules = rules.map((r) => ({ ...r, id: id() }));
    },
    async listEbooks() {
      return clone([...s.ebooks].sort((a, b) => a.title.localeCompare(b.title) || a.id - b.id));
    },
    async getEbook(eid) {
      return clone(s.ebooks.find((e) => e.id === eid) ?? null);
    },
    async getEbookBySlug(slug) {
      return clone(s.ebooks.find((e) => e.slug === slug) ?? null);
    },
    async createEbook(e) {
      if (s.ebooks.some((x) => x.slug === e.slug)) throw Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
      const row: EbookRow = { ...e, id: id(), product_ids: [], created_at: nowIso(), updated_at: nowIso() };
      s.ebooks.push(row);
      return row.id;
    },
    async updateEbook(eid, e) {
      const row = s.ebooks.find((x) => x.id === eid);
      if (row) Object.assign(row, e, { updated_at: nowIso() });
    },
    async setEbookProducts(eid, productIds) {
      const row = s.ebooks.find((x) => x.id === eid);
      if (row) row.product_ids = [...new Set(productIds)].sort((a, b) => a - b);
    },
    async ebookIdsForProducts(productIds) {
      return s.ebooks.filter((e) => e.active && e.product_ids.some((p) => productIds.includes(p))).map((e) => e.id).sort((a, b) => a - b);
    },
    async grantEbookAccess(a) {
      const hit = s.ebookAccess.find((x) => x.ebook_id === a.ebook_id && x.user_id === a.user_id);
      if (hit) {
        hit.revoked_at = null;
        hit.order_id = hit.order_id ?? a.order_id;
        return hit.id;
      }
      const row: EbookAccessRow = { id: id(), ...a, revoked_at: null, last_page: 1, last_read_at: null, created_at: nowIso() };
      s.ebookAccess.push(row);
      return row.id;
    },
    async getEbookAccess(eid, uid) {
      return clone(s.ebookAccess.find((x) => x.ebook_id === eid && x.user_id === uid) ?? null);
    },
    async listUserEbookAccess(uid) {
      return clone(s.ebookAccess.filter((x) => x.user_id === uid && !x.revoked_at));
    },
    async listEbookReaders(eid) {
      return s.ebookAccess
        .filter((x) => x.ebook_id === eid)
        .sort((a, b) => t(b.created_at) - t(a.created_at) || b.id - a.id)
        .map((a) => {
          const u = s.users.find((x) => x.id === a.user_id)!;
          return { ...clone(a), email: u.email, first_name: u.first_name, last_name: u.last_name, order_number: s.orders.find((o) => o.id === a.order_id)?.order_number ?? null, devices: s.ebookDevices.filter((d) => d.access_id === a.id).length };
        });
    },
    async countEbookReaders() {
      const m = new Map<number, number>();
      for (const a of s.ebookAccess) if (!a.revoked_at) m.set(a.ebook_id, (m.get(a.ebook_id) ?? 0) + 1);
      return m;
    },
    async setEbookAccessRevoked(aid, revoked) {
      const a = s.ebookAccess.find((x) => x.id === aid);
      if (a) a.revoked_at = revoked ? nowIso() : null;
    },
    async resetEbookDevices(aid) {
      s.ebookDevices = s.ebookDevices.filter((d) => d.access_id !== aid);
    },
    async touchEbookDevice(aid, hash, label, max) {
      const hit = s.ebookDevices.find((d) => d.access_id === aid && d.device_hash === hash);
      if (hit) return (hit.last_seen_at = nowIso()), true;
      if (s.ebookDevices.filter((d) => d.access_id === aid).length >= max) return false;
      s.ebookDevices.push({ id: id(), access_id: aid, device_hash: hash, label, last_seen_at: nowIso() });
      return true;
    },
    async saveReadingProgress(aid, page, at) {
      const a = s.ebookAccess.find((x) => x.id === aid);
      if (a) Object.assign(a, { last_page: page, last_read_at: at });
    },
    async paidOrdersWithProducts(productIds) {
      return s.orders
        .filter((o) => ["paid", "fulfilled", "shipped"].includes(o.status) && s.items.some((i) => i.order_id === o.id && productIds.includes(i.product_id)))
        .sort((a, b) => a.id - b.id)
        .map((o) => ({ order_id: o.id, user_id: o.user_id }));
    },
    async createLoginLink(l) {
      s.loginLinks.push({ ...l, used_at: null });
    },
    async consumeLoginLink(hash, now) {
      const l = s.loginLinks.find((x) => x.token_hash === hash && !x.used_at && t(x.expires_at) > t(now));
      if (!l) return null;
      l.used_at = now;
      return { user_id: l.user_id, redirect: l.redirect };
    },
    async listBlocks(from, to) {
      return clone(s.blocks.filter((b) => t(b.ends_at) > t(from) && t(b.starts_at) < t(to)).sort((a, b) => t(a.starts_at) - t(b.starts_at) || a.id - b.id));
    },
    async getBlock(bid) {
      return clone(s.blocks.find((b) => b.id === bid) ?? null);
    },
    async createBlocks(rows) {
      return rows.map((b) => {
        const row = { id: id(), ...b };
        s.blocks.push(row);
        return row.id;
      });
    },
    async updateBlock(bid, b) {
      s.blocks = s.blocks.map((x) => (x.id === bid ? { id: bid, ...b } : x));
    },
    async deleteBlock(bid) {
      s.blocks = s.blocks.filter((b) => b.id !== bid);
    },
    async deleteBlockSeries(series, from) {
      const before = s.blocks.length;
      s.blocks = s.blocks.filter((b) => !(b.series_id === series && t(b.starts_at) >= t(from)));
      return before - s.blocks.length;
    },
    async listOrdersPaidBetween(from, to, limit) {
      return clone(s.orders.filter((o) => o.paid_at && t(o.paid_at) >= t(from) && t(o.paid_at) < t(to)).sort((a, b) => t(a.paid_at!) - t(b.paid_at!) || a.id - b.id).slice(0, limit));
    },
    async listBlogCalendar(from, to) {
      const at = (p: BlogPostRow) => (p.status === "published" ? p.published_at : p.status === "scheduled" ? p.scheduled_at : null);
      return s.posts
        .filter((p) => {
          const a = at(p);
          return a && t(a) >= t(from) && t(a) < t(to);
        })
        .map((p) => ({ id: p.id, slug: p.slug, title: p.title, status: p.status, at: at(p)! }))
        .sort((a, b) => t(a.at) - t(b.at) || a.id - b.id);
    },
    async listBusyRanges(from, to, now, exclude): Promise<Range[]> {
      return busy(from, to, now, exclude).map((b) => ({ starts_at: b.starts_at, ends_at: b.ends_at }));
    },
    async createBookingIfFree(b, now) {
      if (busy(b.starts_at, b.ends_at, now).length) return null;
      if (s.blocks.some((x) => t(x.starts_at) < t(b.ends_at) && t(x.ends_at) > t(b.starts_at))) return null;
      const row = { id: id(), ...b, meeting_url: null, reminder_sent_at: null, cancelled_at: null, reschedule_count: 0, created_at: nowIso() };
      s.bookings.push(row);
      return row.id;
    },
    async rescheduleBookingIfFree(bid, starts_at, ends_at, now) {
      if (busy(starts_at, ends_at, now, bid).length) return false;
      const b = s.bookings.find((x) => x.id === bid && x.status === "confirmed");
      if (!b) return false;
      Object.assign(b, { starts_at, ends_at, reminder_sent_at: null, reschedule_count: b.reschedule_count + 1 });
      return true;
    },
    async getBooking(bid) {
      const b = s.bookings.find((x) => x.id === bid);
      return b ? joinBooking(b) : null;
    },
    async getBookingByManageHash(hash) {
      const b = s.bookings.find((x) => x.manage_token_hash === hash);
      return b ? joinBooking(b) : null;
    },
    async updateBooking(bid, patch) {
      const b = s.bookings.find((x) => x.id === bid);
      if (b) Object.assign(b, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async listBookings(f) {
      let list = s.bookings.filter(
        (b) =>
          (!f.user_id || b.user_id === f.user_id) &&
          (!f.order_id || b.order_id === f.order_id) &&
          (!f.from || t(b.starts_at) >= t(f.from)) &&
          (!f.to || t(b.starts_at) < t(f.to)) &&
          (!f.statuses?.length || f.statuses.includes(b.status)),
      );
      list = list.sort((a, b) => (f.desc ? t(b.starts_at) - t(a.starts_at) : t(a.starts_at) - t(b.starts_at)));
      return list.slice(0, f.limit ?? 200).map(joinBooking);
    },
    async expireHolds(now) {
      const ids: number[] = [];
      for (const b of s.bookings)
        if (b.status === "pending_payment" && b.hold_expires_at && t(b.hold_expires_at) < t(now)) {
          b.status = "expired";
          if (b.order_id) ids.push(b.order_id);
        }
      return ids;
    },
    async confirmBookingIfFree(bid, now) {
      const b = s.bookings.find((x) => x.id === bid);
      if (!b) return false;
      if (b.status === "confirmed") return true;
      if (busy(b.starts_at, b.ends_at, now, bid).length) return false;
      b.status = "confirmed";
      return true;
    },
    async createOrder(o, items) {
      const row: OrderRow = {
        id: id(),
        ...clone(o),
        carrier: null,
        tracking_number: null,
        shipped_at: null,
        invoice_sent_at: null,
        stripe_session_id: null,
        stripe_payment_intent: null,
        stripe_subscription_id: null,
        payment_method: null,
        paid_at: null,
        notes: null,
        created_at: nowIso(),
      };
      s.orders.push(row);
      for (const it of items) s.items.push({ ...it, order_id: row.id });
      return row.id;
    },
    async getOrder(oid) {
      const o = s.orders.find((x) => x.id === oid);
      return o ? clone(o) : null;
    },
    async getOrderByNumber(num) {
      const o = s.orders.find((x) => x.order_number === num);
      return o ? clone(o) : null;
    },
    async getOrderByPaymentRef(ref) {
      const o = s.orders.find((x) => x.stripe_payment_intent === ref || x.stripe_subscription_id === ref);
      return o ? clone(o) : null;
    },
    async updateOrder(oid, patch) {
      const o = s.orders.find((x) => x.id === oid);
      if (o) Object.assign(o, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async transitionOrder(oid, from, patch) {
      const o = s.orders.find((x) => x.id === oid);
      if (!o || !from.includes(o.status)) return false;
      Object.assign(o, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
      return true;
    },
    async listOrders(f) {
      return clone(
        s.orders
          .filter((o) => (!f.user_id || o.user_id === f.user_id) && (!f.status || o.status === f.status) && (!f.statuses?.length || f.statuses.includes(o.status)))
          .sort((a, b) => t(b.created_at) - t(a.created_at) || b.id - a.id)
          .slice(0, f.limit ?? 200),
      );
    },
    async getOrderItems(ids) {
      const out = new Map<number, OrderItem[]>();
      for (const it of s.items.filter((i) => ids.includes(i.order_id))) {
        const list = out.get(it.order_id) || [];
        list.push({ sku: it.sku, name: it.name, unit_price_cents: it.unit_price_cents, quantity: it.quantity });
        out.set(it.order_id, list);
      }
      return out;
    },
    async createDownloadToken(x) {
      s.downloads.push({ ...x, id: id(), download_count: 0 });
    },
    async getDownloadToken(hash) {
      const d = s.downloads.find((x) => x.token_hash === hash);
      return d ? clone(d) : null;
    },
    async bumpDownload(did) {
      const d = s.downloads.find((x) => x.id === did);
      if (d) d.download_count++;
    },
    async markStripeEvent(eid) {
      if (s.stripeEvents.has(eid)) return false;
      s.stripeEvents.add(eid);
      return true;
    },
    async getLeadByEmail(email) {
      const l = s.leads.find((x) => x.email === email);
      return l ? clone(l) : null;
    },
    async createLead(l) {
      const row: LeadRow = {
        id: id(),
        email: l.email,
        first_name: l.first_name,
        source: l.source,
        status: l.status,
        nurture_step: 0,
        confirmed_at: l.confirmed_at,
        created_at: nowIso(),
        confirm_token_hash: l.confirm_token_hash,
        unsubscribe_token: l.unsubscribe_token,
        nurture_last_at: null,
        unsubscribed_at: null,
      };
      s.leads.push(row);
      return row.id;
    },
    async updateLead(lid, patch) {
      const l = s.leads.find((x) => x.id === lid);
      if (l) Object.assign(l, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)));
    },
    async getLeadByConfirmHash(hash) {
      const l = s.leads.find((x) => x.confirm_token_hash === hash);
      return l ? clone(l) : null;
    },
    async getLeadByUnsubscribeToken(tok) {
      const l = s.leads.find((x) => x.unsubscribe_token === tok);
      return l ? clone(l) : null;
    },
    async listLeads(limit) {
      return clone([...s.leads].sort((a, b) => t(b.created_at) - t(a.created_at)).slice(0, limit));
    },
    async listLeadsForNurture(step, before, limit) {
      return clone(s.leads.filter((l) => l.status === "confirmed" && l.nurture_step === step && t(l.nurture_last_at || l.confirmed_at) <= t(before)).slice(0, limit));
    },
    async createContactMessage(m) {
      const row: ContactMessage = { id: id(), name: m.name, email: m.email, phone: m.phone, topic: m.topic, message: m.message, status: "new", created_at: nowIso() };
      s.contact.push(row);
      return row.id;
    },
    async listContactMessages(limit) {
      return clone([...s.contact].reverse().slice(0, limit));
    },
    async updateContactMessage(mid, status) {
      const m = s.contact.find((x) => x.id === mid);
      if (!m) return false;
      m.status = status;
      return true;
    },
    async createCorporateRequest(r) {
      const { ip: _ip, website: _w, ...rest } = r;
      const row: CorporateLead = { id: id(), ...rest, status: "new", created_at: nowIso() };
      s.corporate.push(row);
      return row.id;
    },
    async listCorporateRequests(limit) {
      return clone([...s.corporate].reverse().slice(0, limit));
    },
    async updateCorporateRequest(rid, status) {
      const r = s.corporate.find((x) => x.id === rid);
      if (!r) return false;
      r.status = status;
      return true;
    },
    async listTestimonials(publishedOnly) {
      return clone(s.testimonials.filter((x) => !publishedOnly || (x.published && x.permission_confirmed)).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id));
    },
    async createTestimonial(x) {
      const row = { id: id(), ...x };
      s.testimonials.push(row);
      return row.id;
    },
    async updateTestimonial(tid, x) {
      const row = s.testimonials.find((y) => y.id === tid);
      if (!row) return false;
      Object.assign(row, x);
      return true;
    },
    async deleteTestimonial(tid) {
      const before = s.testimonials.length;
      s.testimonials = s.testimonials.filter((y) => y.id !== tid);
      return s.testimonials.length < before;
    },
    async listBlogPosts(o) {
      const visible = (p: BlogPostRow) => p.status === "published" || (p.status === "scheduled" && Boolean(p.scheduled_at) && t(p.scheduled_at!) <= t(o.visibleAt));
      const q = (o.q ?? "").trim().toLowerCase();
      const rows = s.posts
        .filter((p) => visible(p) && (!o.category || p.category === o.category) && (!o.tag || p.tags.some((x) => x.slug === o.tag)))
        .filter((p) => !q || p.title.toLowerCase().includes(q) || p.excerpt.toLowerCase().includes(q) || p.tags.some((x) => x.name.toLowerCase().includes(q)))
        .sort((a, b) => t(b.published_at || b.scheduled_at || b.updated_at) - t(a.published_at || a.scheduled_at || a.updated_at) || b.id - a.id);
      return clone({ rows: rows.slice(o.offset ?? 0, (o.offset ?? 0) + o.limit).map(({ body_md: _b, body_html: _h, ...rest }) => rest), total: rows.length });
    },
    async getBlogPostBySlug(slug) {
      const p = s.posts.find((x) => x.slug === slug);
      return p ? clone(p) : null;
    },
    async getBlogPost(pid) {
      const p = s.posts.find((x) => x.id === pid);
      return p ? clone(p) : null;
    },
    async createBlogPost(p) {
      // Defaults for every v2 field, so fixtures shaped like old (markdown) posts behave like real old posts.
      const defaults = { body_md: "", body_html: null, body_editor: null, cover_alt: null, cover_media_id: null, scheduled_at: null, seo_title: null, seo_description: null, focus_keyword: null, word_count: 0, reading_minutes: 1, tags: [] };
      const row = { ...defaults, ...clone(p), id: id(), updated_at: nowIso() } as BlogPostRow;
      s.posts.push(row);
      return row.id;
    },
    async updateBlogPost(pid, p) {
      const row = s.posts.find((x) => x.id === pid);
      if (!row) return false;
      Object.assign(row, clone(p), { updated_at: new Date(Math.max(Date.now(), t(row.updated_at) + 1000)).toISOString() });
      return true;
    },
    async deleteBlogPost(pid) {
      const before = s.posts.length;
      s.posts = s.posts.filter((x) => x.id !== pid);
      return s.posts.length < before;
    },
    async relatedBlogPosts(post, visibleAt, limit) {
      const tags = new Set(post.tags.map((x) => x.slug));
      const { rows } = await repo.listBlogPosts({ visibleAt, limit: 1000 });
      return rows
        .filter((p) => p.id !== post.id)
        .map((p) => ({ p, score: p.tags.filter((x) => tags.has(x.slug)).length * 2 + (p.category === post.category ? 1 : 0) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, limit)
        .map((x) => x.p);
    },
    async listBlogTags(visibleAt) {
      const { rows } = await repo.listBlogPosts({ visibleAt, limit: 100000 });
      const counts = new Map<string, { slug: string; name: string; count: number }>();
      for (const p of rows) for (const x of p.tags) counts.set(x.slug, { ...x, count: (counts.get(x.slug)?.count ?? 0) + 1 });
      return [...counts.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    },
    async addBlogRevision(postId, snapshot, adminId, keep) {
      s.blogRevisions.push({ id: id(), post_id: postId, snapshot: clone(snapshot), admin_id: adminId, admin_name: null, created_at: nowIso() });
      const mine = s.blogRevisions.filter((r) => r.post_id === postId).sort((a, b) => b.id - a.id);
      const drop = new Set(mine.slice(keep).map((r) => r.id));
      s.blogRevisions = s.blogRevisions.filter((r) => !drop.has(r.id));
    },
    async listBlogRevisions(postId) {
      return clone(s.blogRevisions.filter((r) => r.post_id === postId).sort((a, b) => b.id - a.id).map((r) => ({ ...r, admin_name: s.admins.find((a) => a.id === r.admin_id)?.first_name ?? null })));
    },
    async getBlogRevision(rid) {
      const r = s.blogRevisions.find((x) => x.id === rid);
      return r ? clone(r) : null;
    },
    async recordSlugChange(oldSlug, newSlug, postId) {
      if (oldSlug === newSlug) return;
      s.slugRedirects.delete(newSlug);
      s.slugRedirects.set(oldSlug, postId);
    },
    async getSlugRedirect(slug) {
      const pid = s.slugRedirects.get(slug);
      return pid && s.posts.some((p) => p.id === pid) ? pid : null;
    },
    async saveBlogPreview(p) {
      const hit = p.post_id ? s.previews.find((x) => x.post_id === p.post_id) : null;
      if (hit) return (Object.assign(hit, p), hit.id);
      const row = { id: id(), ...p };
      s.previews.push(row);
      return row.id;
    },
    async getBlogPreview(pid) {
      const r = s.previews.find((x) => x.id === pid);
      return r ? { id: r.id, post_id: r.post_id, payload: r.payload, expires_at: r.expires_at } : null;
    },
    async purgeBlogPreviews(now) {
      const before = s.previews.length;
      s.previews = s.previews.filter((x) => t(x.expires_at) >= t(now));
      return before - s.previews.length;
    },
    async publishDueBlogPosts(now) {
      let n = 0;
      for (const p of s.posts)
        if (p.status === "scheduled" && p.scheduled_at && t(p.scheduled_at) <= t(now)) {
          p.status = "published";
          p.published_at = p.scheduled_at;
          n++;
        }
      return n;
    },
    async getMediaBySha(sha) {
      const m = s.media.find((x) => x.sha === sha);
      return m ? clone(m) : null;
    },
    async getMedia(mid) {
      const m = s.media.find((x) => x.id === mid);
      return m ? clone(m) : null;
    },
    async createMedia(m) {
      const row: MediaRow = { ...clone(m), id: id(), created_at: nowIso() };
      s.media.push(row);
      return clone(row);
    },
    async listMedia(limit) {
      return clone([...s.media].sort((a, b) => b.id - a.id).slice(0, limit));
    },
    async listCoupons() {
      return clone([...s.coupons].sort((a, b) => Number(b.active) - Number(a.active) || b.id - a.id));
    },
    async getCoupon(cid) {
      const c = s.coupons.find((x) => x.id === cid);
      return c ? clone(c) : null;
    },
    async getCouponByCode(code) {
      const c = s.coupons.find((x) => x.code === code);
      return c ? clone(c) : null;
    },
    async createCoupon(c) {
      if (s.coupons.some((x) => x.code === c.code)) throw Object.assign(new Error("dup"), { code: "ER_DUP_ENTRY" });
      const row: Coupon = { ...clone(c), id: id(), uses_count: 0, created_at: nowIso() };
      s.coupons.push(row);
      return row.id;
    },
    async updateCoupon(cid, c) {
      const row = s.coupons.find((x) => x.id === cid);
      if (!row) return false;
      Object.assign(row, clone(c));
      return true;
    },
    async deleteCoupon(cid) {
      if (!s.coupons.some((x) => x.id === cid)) return "not_found";
      if (s.redemptions.some((x) => x.coupon_id === cid)) return "in_use";
      s.coupons = s.coupons.filter((x) => x.id !== cid);
      for (const o of s.orders) if (o.coupon_id === cid) o.coupon_id = null;
      return "ok";
    },
    async countCouponRedemptions(cid, uid) {
      return s.redemptions.filter((x) => x.coupon_id === cid && (!uid || x.user_id === uid)).length;
    },
    async redeemCoupon(rd) {
      if (s.redemptions.some((x) => x.order_id === rd.order_id)) return false;
      s.redemptions.push({ ...rd });
      const c = s.coupons.find((x) => x.id === rd.coupon_id);
      if (c) c.uses_count++;
      return true;
    },
    async logEmail(e) {
      s.emails.push({ to_email: e.to_email, template: e.template, status: e.status });
    },
    async adminStats(monthStart, now): Promise<AdminStats> {
      const paid = s.orders.filter((o) => ["paid", "fulfilled", "shipped"].includes(o.status) && t(o.paid_at) >= t(monthStart));
      return {
        revenue_month_cents: paid.reduce((n, o) => n + o.total_cents, 0),
        orders_paid_month: paid.length,
        orders_to_ship: s.orders.filter((o) => o.status === "paid" && o.shipping).length,
        invoices_pending: s.orders.filter((o) => o.needs_invoice && !o.invoice_sent_at && ["paid", "fulfilled", "shipped"].includes(o.status)).length,
        upcoming_bookings: s.bookings.filter((b) => b.status === "confirmed" && t(b.starts_at) >= t(now)).length,
        leads_confirmed: s.leads.filter((l) => l.status === "confirmed").length,
        leads_month: s.leads.filter((l) => t(l.created_at) >= t(monthStart)).length,
        messages_new: s.contact.filter((m) => m.status === "new").length + s.corporate.filter((m) => m.status === "new").length,
      };
    },
  };
  return repo;
}
