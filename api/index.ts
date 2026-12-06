/**
 * Silvia Mercado · Finanzas Felices — Vercel serverless Express monolith.
 * Keep ALL runtime API logic inline in this file (no relative value imports).
 * `import type` from ../shared is allowed (erased at compile time).
 *
 * Layout:
 *   1. Config + notification sandbox
 *   2. Pure helpers (exported, unit tested): validation, money, time zones, slots, ICS, markdown-safe text
 *   3. Email templates (pure) + delivery (Resend, dry-run under Vitest / NOTIFY_SANDBOX)
 *   4. Repo interface + TiDB implementation (tests swap in api/testMemoryRepo.ts via __testSetRepo)
 *   5. Payments gateway (Stripe Checkout; tests swap via __testSetPayments)
 *   6. Express app: public, auth (passwordless OTP), checkout, bookings, customer, admin, cron, webhooks
 */
import "dotenv/config";
import crypto from "crypto";
import fs from "fs";
import path from "path";
import cors from "cors";
import express, { type Express, type NextFunction, type Request, type Response } from "express";
import rateLimit from "express-rate-limit";
import mysql, { type Pool, type PoolConnection, type ResultSetHeader, type RowDataPacket } from "mysql2/promise";
import { Resend } from "resend";
import Stripe from "stripe";
import sanitizeHtml from "sanitize-html";
import sharp from "sharp";
import { get as blobGet, head as blobHead, put as blobPut } from "@vercel/blob";
import { generateClientTokenFromReadWriteToken } from "@vercel/blob/client";
import type {
  Actor,
  BlogRevision,
  BlogListResponse,
  BlogTag,
  MediaImage,
  TocItem,
  AdminMember,
  AdminRole,
  AdminOrderPatch,
  AdminProductPatch,
  AdminSettings,
  AdminStats,
  AuthUser,
  AvailabilityBlock,
  AvailabilityResponse,
  AvailabilityRule,
  BlogCategory,
  BlogCta,
  BlogPost,
  BlogPostSummary,
  BlogPreviewLink,
  Ebook,
  EbookInput,
  EbookReader,
  EbookUploadTicket,
  MyEbook,
  ReaderSession,
  BlogPreviewResponse,
  BlogStatus,
  BlockInput,
  BlockKind,
  BlockPreview,
  CalendarEvent,
  CalendarEventType,
  CalendarResponse,
  Booking,
  BookingStatus,
  CheckoutRequest,
  CheckoutResponse,
  Coupon,
  CouponInput,
  CouponPreview,
  CouponScope,
  ContactMessage,
  ContactRequest,
  ContactTopic,
  CorporateFormat,
  CorporateLead,
  CorporateRequest,
  DaySlots,
  DownloadFormat,
  EmployeesRange,
  InvoiceRequest,
  Lead,
  LeadSource,
  LeadStatus,
  Order,
  OrderItem,
  OrderStatus,
  Product,
  PublicSettings,
  SettingKey,
  ShippingAddress,
  Testimonial,
  UserRole,
} from "../shared/api";

// ─── 1. Config ───────────────────────────────────────────────────────────────

export const APP_NAME = "Silvia Mercado";
export const APP_URL = (process.env.VITE_PUBLIC_SITE_URL || process.env.PUBLIC_APP_URL || "https://silviamercadofinanzas.com").replace(/\/$/, "");
export const TZ = "America/Mexico_City";
const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;
const OTP_MAX_PER_WINDOW = 5;
const OTP_WINDOW_MIN = 15;
const SESSION_DAYS: Record<Actor, number> = { customer: 30, admin: 7 };
const COOKIE: Record<Actor, string> = { customer: "sm_customer_sid", admin: "sm_admin_sid" };
const HOLD_MINUTES = 30; // a slot is held while the client pays; the cron then cancels the unpaid PaymentIntent
const SLOT_STEP_MIN = 30;
const DOWNLOAD_TTL_DAYS = 30;
const DOWNLOAD_MAX = 10;
const NURTURE_GAP_DAYS = [0, 2, 3, 4]; // days after the previous step: step1 2d after confirm, step2 +3d, step3 +4d

/**
 * Notification sandbox — on for every Vitest run, and for local QA with NOTIFY_SANDBOX=true.
 * Emails are recorded as dry-runs (never sent).
 */
export function notifySandbox(): boolean {
  return process.env.VITEST === "true" || process.env.NOTIFY_SANDBOX === "true";
}

function shouldDeliverEmail(): boolean {
  if (notifySandbox()) return false;
  if (!String(process.env.RESEND_API_KEY || "").trim()) return false;
  if (process.env.NOTIFY_EMAILS === "false") return false;
  return true;
}

function pepper(): string {
  return String(process.env.JWT_SECRET || "dev-only-pepper");
}

// ─── 2. Pure helpers ─────────────────────────────────────────────────────────

export function sha256(value: string): string {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function randomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("base64url");
}

export function hashOtp(code: string, userId: number): string {
  return sha256(`${pepper()}:otp:${userId}:${code}`);
}

/** Staff codes live in their own table and hash namespace: a customer code can never open the panel. */
export function hashAdminOtp(code: string, adminId: number): string {
  return sha256(`${pepper()}:admin-otp:${adminId}:${code}`);
}

export function generateOtpCode(): string {
  return String(crypto.randomInt(0, 1_000_000)).padStart(6, "0");
}

export function normalizeEmail(raw: unknown): string {
  return String(raw ?? "").trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return email.length <= 190 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

/** Mexican phone: 10 digits, optionally prefixed with +52 / 52 / 521. */
export function normalizeMxPhone(raw: unknown): string | null {
  const digits = String(raw ?? "").replace(/\D/g, "");
  const local = digits.length === 10 ? digits : digits.length === 12 && digits.startsWith("52") ? digits.slice(2) : digits.length === 13 && digits.startsWith("521") ? digits.slice(3) : null;
  return local && /^[1-9]\d{9}$/.test(local) ? `+52${local}` : null;
}

/** RFC: 12 chars (persona moral) or 13 (persona física). */
export function isValidRfc(raw: string): boolean {
  return /^([A-ZÑ&]{3,4})(\d{2})(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])([A-Z\d]{2})([A\d])$/.test(String(raw).trim().toUpperCase());
}

export function isValidPostalCode(raw: string): boolean {
  return /^\d{5}$/.test(String(raw).trim());
}

export const TAX_REGIMES = ["601", "603", "605", "606", "607", "608", "610", "611", "612", "614", "615", "616", "620", "621", "622", "623", "624", "625", "626"];
export const CFDI_USES = ["G01", "G02", "G03", "I01", "I02", "I03", "I04", "I05", "I06", "I07", "I08", "D01", "D02", "D03", "D04", "D05", "D06", "D07", "D08", "D09", "D10", "S01", "CP01", "CN01"];

/** "$1,997 MXN" — every price on the site and in emails. */
export function formatMXN(cents: number): string {
  const pesos = cents / 100;
  const hasCents = Math.round(cents) % 100 !== 0;
  return `$${pesos.toLocaleString("en-US", { minimumFractionDigits: hasCents ? 2 : 0, maximumFractionDigits: 2 })} MXN`;
}

export function clampText(raw: unknown, max: number): string {
  return String(raw ?? "").trim().slice(0, max);
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function slugify(raw: string): string {
  return String(raw)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 150);
}

/** Order number like SM-7K2Q9F (no ambiguous characters). */
export function generateOrderNumber(): string {
  const alphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
  let out = "";
  for (let i = 0; i < 6; i++) out += alphabet[crypto.randomInt(0, alphabet.length)];
  return `SM-${out}`;
}

// ── Time zone helpers (America/Mexico_City has no DST since 2022, but never hard-code the offset) ──

/** Minutes east of UTC for `TZ` at instant `date` (e.g. -360). */
export function tzOffsetMinutes(date: Date, timeZone = TZ): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return Math.round((asUtc - date.getTime()) / 60000);
}

/** Local wall time in `TZ` → UTC Date. date "2026-12-04", time "10:30". */
export function zonedToUtc(date: string, time: string, timeZone = TZ): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, hh, mm));
  const offset = tzOffsetMinutes(guess, timeZone);
  return new Date(guess.getTime() - offset * 60000);
}

/** UTC instant → local YYYY-MM-DD in `TZ`. */
export function localDate(date: Date, timeZone = TZ): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

/** Day of week (0 = Sunday) of a local YYYY-MM-DD. */
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** "YYYY-MM-DD" that exists on the calendar (rejects 2027-13-99, 2027-02-30). */
export function isRealDate(raw: unknown): boolean {
  const v = String(raw ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function addDaysToDate(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** "jueves 4 de diciembre, 10:30 a. m. (hora de la Ciudad de México)" */
export function formatWhenEs(iso: string | Date): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const date = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(d);
  const time = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(d);
  return `${date}, ${time} (hora del centro de México)`;
}

function timeToMinutes(t: string): number {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
}

function minutesToTime(min: number): string {
  return `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
}

export type Range = { starts_at: string; ends_at: string };

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

/**
 * Bookable slot starts for `days` local days from `fromDate`.
 * A slot fits fully inside one weekly rule window, starts on a SLOT_STEP_MIN grid, respects the minimum
 * notice / max horizon and never overlaps a block or a busy (confirmed / held) booking.
 */
export function computeSlots(opts: {
  rules: AvailabilityRule[];
  blocks: Range[];
  busy: Range[];
  fromDate: string;
  days: number;
  durationMin: number;
  now: Date;
  minNoticeHours: number;
  maxDaysAhead: number;
}): DaySlots[] {
  const earliest = opts.now.getTime() + opts.minNoticeHours * 3600_000;
  const latest = opts.now.getTime() + opts.maxDaysAhead * 86400_000;
  const taken = [...opts.blocks, ...opts.busy].map((r) => [new Date(r.starts_at).getTime(), new Date(r.ends_at).getTime()] as const);
  const out: DaySlots[] = [];
  for (let i = 0; i < opts.days; i++) {
    const date = addDaysToDate(opts.fromDate, i);
    const wd = weekdayOf(date);
    const slots: string[] = [];
    for (const rule of opts.rules.filter((r) => r.weekday === wd)) {
      const start = timeToMinutes(rule.start_time);
      const end = timeToMinutes(rule.end_time);
      const first = Math.ceil(start / SLOT_STEP_MIN) * SLOT_STEP_MIN;
      for (let m = first; m + opts.durationMin <= end; m += SLOT_STEP_MIN) {
        const s = zonedToUtc(date, minutesToTime(m));
        const sMs = s.getTime();
        const eMs = sMs + opts.durationMin * 60000;
        if (sMs < earliest || sMs > latest) continue;
        if (taken.some(([a, b]) => overlaps(sMs, eMs, a, b))) continue;
        slots.push(s.toISOString());
      }
    }
    slots.sort();
    out.push({ date, slots: [...new Set(slots)] });
  }
  return out;
}

export function isValidTime(t: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d(:00)?$/.test(t);
}

const BLOCK_KIND_LIST: readonly BlockKind[] = ["vacation", "personal", "event", "training", "health", "other"];
const MAX_BLOCK_OCCURRENCES = 400;

/**
 * Block form (CDMX wall time) → one row per occurrence. All-day blocks run midnight→midnight
 * (end date inclusive); weekly repeats copy the first occurrence onto each chosen weekday until `until`.
 * Occurrences already over are skipped. Returns an i18n error key when the input is invalid.
 */
export function expandBlockInput(raw: unknown, now: Date, opts: { allowRepeat: boolean; seriesId?: string | null } = { allowRepeat: true }): NewBlock[] | string {
  const b = (raw ?? {}) as Partial<BlockInput>;
  const kind = BLOCK_KIND_LIST.includes(b.kind as BlockKind) ? (b.kind as BlockKind) : null;
  if (!kind) return "validation.blockKind";
  const all_day = b.all_day === true;
  const startDate = String(b.start_date || "");
  const endDate = String(b.end_date || "");
  if (!isRealDate(startDate) || !isRealDate(endDate) || endDate < startDate) return "validation.invalidRange";
  const startTime = all_day ? "00:00" : String(b.start_time || "").slice(0, 5);
  const endTime = all_day ? "00:00" : String(b.end_time || "").slice(0, 5);
  if (!all_day && (!isValidTime(startTime) || !isValidTime(endTime))) return "validation.invalidRange";
  const dayOffset = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400_000);
  if (dayOffset > 366) return "validation.blockTooLong";
  const occurrence = (date: string) => {
    const start = zonedToUtc(date, startTime);
    const end = zonedToUtc(addDaysToDate(date, dayOffset + (all_day ? 1 : 0)), endTime);
    return { start, end };
  };
  const first = occurrence(startDate);
  if (first.end <= first.start) return "validation.invalidRange";
  const reason = clampText(b.reason, 160) || null;
  let dates = [startDate];
  let series_id = opts.seriesId ?? null;
  if (b.repeat && opts.allowRepeat) {
    const weekdays = Array.isArray(b.repeat.weekdays) ? [...new Set(b.repeat.weekdays.map(Number))] : [];
    const until = String(b.repeat.until || "");
    if (!weekdays.length || weekdays.some((w) => !Number.isInteger(w) || w < 0 || w > 6)) return "validation.blockRepeat";
    if (!isRealDate(until) || until < startDate || until > addDaysToDate(startDate, 366)) return "validation.blockRepeat";
    dates = [];
    for (let d = startDate; d <= until; d = addDaysToDate(d, 1)) if (weekdays.includes(weekdayOf(d))) dates.push(d);
    if (dates.length > MAX_BLOCK_OCCURRENCES) return "validation.blockRepeat";
    series_id = crypto.randomUUID();
  }
  const rows = dates
    .map(occurrence)
    .filter((o) => o.end > now)
    .map((o) => ({ starts_at: o.start.toISOString(), ends_at: o.end.toISOString(), reason, kind, all_day, series_id }));
  if (!rows.length) return "validation.blockInPast";
  if (rows.length === 1 && b.repeat && opts.allowRepeat) rows[0].series_id = null;
  return rows;
}

export function validateAvailabilityRules(raw: unknown): AvailabilityRule[] | string {
  if (!Array.isArray(raw)) return "validation.invalidRules";
  const rules: AvailabilityRule[] = [];
  for (const r of raw) {
    const weekday = Number((r as any)?.weekday);
    const start = String((r as any)?.start_time || "").slice(0, 5);
    const end = String((r as any)?.end_time || "").slice(0, 5);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) return "validation.invalidRules";
    if (!isValidTime(start) || !isValidTime(end) || timeToMinutes(end) <= timeToMinutes(start)) return "validation.invalidRules";
    rules.push({ weekday, start_time: start, end_time: end });
  }
  // No overlapping windows on the same day.
  for (const a of rules) {
    for (const b of rules) {
      if (a !== b && a.weekday === b.weekday && overlaps(timeToMinutes(a.start_time), timeToMinutes(a.end_time), timeToMinutes(b.start_time), timeToMinutes(b.end_time))) return "validation.overlappingRules";
    }
  }
  return rules;
}

/** Can the client still cancel / reschedule? Only confirmed bookings, at least `minNoticeHours` ahead. */
export function canChangeBooking(b: { status: BookingStatus; starts_at: string }, now: Date, minNoticeHours: number): boolean {
  return b.status === "confirmed" && new Date(b.starts_at).getTime() - now.getTime() >= minNoticeHours * 3600_000;
}

/** Allowed order transitions (admin + payment events). */
export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["paid", "cancelled", "expired"],
  expired: ["paid"],
  paid: ["fulfilled", "shipped", "refunded", "cancelled"],
  fulfilled: ["shipped", "refunded"],
  shipped: ["fulfilled", "refunded"],
  cancelled: [],
  refunded: [],
};

export function canTransitionOrder(from: OrderStatus, to: OrderStatus): boolean {
  return from === to || ORDER_TRANSITIONS[from].includes(to);
}

export const BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  pending_payment: ["confirmed", "expired", "cancelled"],
  expired: ["confirmed"],
  confirmed: ["completed", "cancelled", "no_show"],
  completed: [],
  cancelled: [],
  no_show: ["completed"],
};

export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  return from === to || BOOKING_TRANSITIONS[from].includes(to);
}

// ── Request validation (pure; returns an i18n error key or the clean value) ──

type Valid<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateShipping(raw: any): Valid<ShippingAddress> {
  const s: ShippingAddress = {
    street: clampText(raw?.street, 190),
    ext_number: clampText(raw?.ext_number, 30),
    int_number: clampText(raw?.int_number, 30) || undefined,
    neighborhood: clampText(raw?.neighborhood, 120),
    city: clampText(raw?.city, 120),
    state: clampText(raw?.state, 80),
    postal_code: clampText(raw?.postal_code, 10),
    references: clampText(raw?.references, 255) || undefined,
  };
  if (!s.street || !s.ext_number || !s.neighborhood || !s.city || !s.state) return { ok: false, error: "validation.shippingRequired" };
  if (!isValidPostalCode(s.postal_code)) return { ok: false, error: "validation.postalCode" };
  return { ok: true, value: s };
}

export function validateInvoice(raw: any): Valid<InvoiceRequest> {
  const inv: InvoiceRequest = {
    rfc: clampText(raw?.rfc, 13).toUpperCase(),
    legal_name: clampText(raw?.legal_name, 190),
    tax_regime: clampText(raw?.tax_regime, 10),
    postal_code: clampText(raw?.postal_code, 5),
    cfdi_use: clampText(raw?.cfdi_use, 10).toUpperCase(),
  };
  if (!isValidRfc(inv.rfc)) return { ok: false, error: "validation.rfc" };
  if (!inv.legal_name) return { ok: false, error: "validation.legalName" };
  if (!TAX_REGIMES.includes(inv.tax_regime)) return { ok: false, error: "validation.taxRegime" };
  if (!isValidPostalCode(inv.postal_code)) return { ok: false, error: "validation.postalCode" };
  if (!CFDI_USES.includes(inv.cfdi_use)) return { ok: false, error: "validation.cfdiUse" };
  return { ok: true, value: inv };
}

export type CleanCheckout = {
  first_name: string;
  last_name: string;
  phone: string;
  shipping: ShippingAddress | null;
  invoice: InvoiceRequest | null;
  starts_at: string | null;
  goal: string | null;
  marketing_opt_in: boolean;
};

/** Validates a checkout body against the product it buys. */
export function validateCheckout(product: Product, body: Partial<CheckoutRequest>, sessionDurationMin: number | null): Valid<CleanCheckout> {
  if (body?.accept_terms !== true) return { ok: false, error: "validation.acceptTerms" };
  const first_name = clampText(body.contact?.first_name, 80);
  const last_name = clampText(body.contact?.last_name, 80);
  if (!first_name || !last_name) return { ok: false, error: "validation.nameRequired" };
  const phone = normalizeMxPhone(body.contact?.phone);
  if (!phone) return { ok: false, error: "validation.phone" };
  let shipping: ShippingAddress | null = null;
  if (product.is_physical) {
    const s = validateShipping(body.shipping);
    if (!s.ok) return s;
    shipping = s.value;
  }
  let invoice: InvoiceRequest | null = null;
  if (body.needs_invoice) {
    const inv = validateInvoice(body.invoice);
    if (!inv.ok) return inv;
    invoice = inv.value;
  }
  let starts_at: string | null = null;
  if (sessionDurationMin) {
    const t = new Date(String(body.starts_at || ""));
    if (!body.starts_at || Number.isNaN(t.getTime())) return { ok: false, error: "validation.slotRequired" };
    starts_at = t.toISOString();
  }
  return {
    ok: true,
    value: { first_name, last_name, phone, shipping, invoice, starts_at, goal: clampText(body.goal, 1000) || null, marketing_opt_in: body.marketing_opt_in === true },
  };
}

export function validateContact(raw: any): Valid<ContactRequest> {
  const topics: ContactTopic[] = ["consulta", "libro", "empresas", "otro"];
  const v: ContactRequest = {
    name: clampText(raw?.name, 160),
    email: normalizeEmail(raw?.email),
    phone: clampText(raw?.phone, 30) || undefined,
    topic: raw?.topic,
    message: clampText(raw?.message, 5000),
  };
  if (!v.name) return { ok: false, error: "validation.nameRequired" };
  if (!isValidEmail(v.email)) return { ok: false, error: "validation.email" };
  if (!topics.includes(v.topic)) return { ok: false, error: "validation.topic" };
  if (v.message.length < 10) return { ok: false, error: "validation.messageShort" };
  return { ok: true, value: v };
}

export function validateCorporate(raw: any): Valid<CorporateRequest> {
  const ranges: EmployeesRange[] = ["1-50", "51-200", "201-500", "500+"];
  const formats: CorporateFormat[] = ["presencial", "en_linea", "platica", "multisesion"];
  const v: CorporateRequest = {
    company: clampText(raw?.company, 160),
    contact_name: clampText(raw?.contact_name, 160),
    email: normalizeEmail(raw?.email),
    phone: clampText(raw?.phone, 30) || undefined,
    employees_range: raw?.employees_range,
    format: raw?.format,
    topics: Array.isArray(raw?.topics) ? raw.topics.map((t: unknown) => clampText(t, 80)).filter(Boolean).slice(0, 10) : [],
    tentative_date: isRealDate(raw?.tentative_date) ? String(raw.tentative_date) : undefined,
    city: clampText(raw?.city, 120),
    message: clampText(raw?.message, 3000) || undefined,
  };
  if (!v.company) return { ok: false, error: "validation.companyRequired" };
  if (!v.contact_name) return { ok: false, error: "validation.nameRequired" };
  if (!isValidEmail(v.email)) return { ok: false, error: "validation.email" };
  if (!ranges.includes(v.employees_range)) return { ok: false, error: "validation.employees" };
  if (!formats.includes(v.format)) return { ok: false, error: "validation.format" };
  if (!v.city) return { ok: false, error: "validation.cityRequired" };
  return { ok: true, value: v };
}

// ─── Blog content pipeline ───────────────────────────────────────────────────
/**
 * Post HTML from the rich editor is untrusted: it's sanitized on every save with a strict allow-list.
 * No inline styles, no <span>, no data: URLs, only YouTube iframes (forced to youtube-nocookie), links get
 * safe rel/target, and callouts are the only classes. Headings get ids for the table of contents.
 */
const YOUTUBE_ID = /^[\w-]{11}$/;
export function youtubeId(url: string): string | null {
  const s = String(url || "").trim();
  if (YOUTUBE_ID.test(s)) return s;
  try {
    const u = new URL(s);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return YOUTUBE_ID.test(u.pathname.slice(1)) ? u.pathname.slice(1) : null;
    if (!["youtube.com", "youtube-nocookie.com"].includes(host)) return null;
    const v = u.searchParams.get("v");
    if (v && YOUTUBE_ID.test(v)) return v;
    const m = /^\/(embed|shorts|live)\/([\w-]{11})/.exec(u.pathname);
    return m ? m[2] : null;
  } catch {
    return null;
  }
}

const isSiteUrl = (href: string) => href.startsWith("/") || /^https:\/\/(www\.)?silviamercadofinanzas\.com(\/|$)/.test(href);
/** Images: https only, or a same-site path (never protocol-relative, never data:). */
const safeImgSrc = (src: string) => /^https:\/\//.test(src) || (src.startsWith("/") && !src.startsWith("//"));

export const CALLOUT_VARIANTS = ["tip", "info", "warning", "important", "example", "takeaways", "learn"] as const;

/**
 * Instagram / TikTok / Spotify link (or embed URL) → the one embed URL we allow for it; null otherwise.
 * (Same rules as client/components/editor/extensions.ts embedSrcFrom.)
 */
export function embedSrc(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(String(raw || "").trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:") return null;
  const host = u.hostname.replace(/^www\./, "");
  const p = u.pathname;
  if (host === "instagram.com") {
    const m = /^\/(p|reel|tv)\/([\w-]{5,40})/.exec(p);
    return m ? `https://www.instagram.com/${m[1] === "tv" ? "p" : m[1]}/${m[2]}/embed` : null;
  }
  if (host === "tiktok.com") {
    const m = /\/(?:video|embed\/v2|embed)\/(\d{8,25})/.exec(p);
    return m ? `https://www.tiktok.com/embed/v2/${m[1]}` : null;
  }
  if (host === "open.spotify.com") {
    const m = /^\/(?:embed\/)?(?:intl-[a-z-]+\/)?(episode|show|track|playlist|album)\/([A-Za-z0-9]{10,40})/.exec(p);
    return m ? `https://open.spotify.com/embed/${m[1]}/${m[2]}` : null;
  }
  return null;
}

const RICH_HTML: sanitizeHtml.IOptions = {
  allowedTags: ["p", "br", "hr", "h2", "h3", "h4", "strong", "b", "em", "i", "u", "s", "mark", "code", "a", "ul", "ol", "li", "blockquote", "figure", "figcaption", "img", "table", "thead", "tbody", "tr", "th", "td", "iframe", "aside", "details", "summary", "div"],
  allowedAttributes: {
    a: ["href", "target", "rel"],
    img: ["src", "srcset", "sizes", "alt", "width", "height", "loading", "decoding"],
    iframe: ["src", "title", "allowfullscreen", "loading", "allow", "width", "height"],
    th: ["colspan", "rowspan", "scope"],
    td: ["colspan", "rowspan"],
    aside: ["class", "data-callout", "data-sku"],
    ol: ["class"],
    div: ["class"],
    details: ["class"],
    p: ["class"],
  },
  allowedClasses: {
    aside: ["callout", ...CALLOUT_VARIANTS.map((v) => `callout-${v}`), "product-card"],
    ol: ["steps"],
    div: ["cols", "col", "gallery", "toggle-body", "faq-a"],
    details: ["faq", "toggle"],
    p: ["cta-button"],
  },
  allowedSchemes: ["https", "http", "mailto"],
  allowedSchemesByTag: { img: ["https"], iframe: ["https"] },
  allowedIframeHostnames: ["www.youtube-nocookie.com", "www.instagram.com", "www.tiktok.com", "open.spotify.com"],
  allowProtocolRelative: false,
  transformTags: {
    b: "strong",
    i: "em",
    a: (tag, attribs) => {
      const href = String(attribs.href || "").trim();
      const attrs: Record<string, string> = !href || /^javascript:/i.test(href) ? {} : isSiteUrl(href) ? { href } : { href, target: "_blank", rel: "noopener noreferrer nofollow" };
      return { tagName: "a", attribs: attrs };
    },
    iframe: (_tag, attribs) => {
      const id = youtubeId(String(attribs.src || ""));
      if (id) return { tagName: "iframe", attribs: { src: `https://www.youtube-nocookie.com/embed/${id}`, title: String(attribs.title || "Video de YouTube").slice(0, 120), loading: "lazy", allowfullscreen: "", allow: "accelerometer; encrypted-media; gyroscope; picture-in-picture" } };
      const src = embedSrc(String(attribs.src || ""));
      const attrs: Record<string, string> = src ? { src, title: String(attribs.title || "Contenido incrustado").slice(0, 120), loading: "lazy", allowfullscreen: "", allow: "encrypted-media; clipboard-write; picture-in-picture" } : {};
      return { tagName: "iframe", attribs: attrs };
    },
    aside: (_tag, attribs) => {
      const out: Record<string, string> = {};
      if (attribs.class) out.class = attribs.class;
      if (attribs["data-callout"] && (CALLOUT_VARIANTS as readonly string[]).includes(attribs["data-callout"])) out["data-callout"] = attribs["data-callout"];
      if (attribs["data-sku"] && /^[a-z0-9-]{2,40}$/.test(attribs["data-sku"])) out["data-sku"] = attribs["data-sku"];
      return { tagName: "aside", attribs: out };
    },
    img: (_tag, attribs) => {
      const src = String(attribs.src || "");
      if (!safeImgSrc(src)) return { tagName: "img", attribs: {} };
      const out: Record<string, string> = { src, alt: String(attribs.alt ?? "").slice(0, 200), loading: "lazy", decoding: "async" };
      for (const k of ["srcset", "sizes", "width", "height"] as const) if (attribs[k]) out[k] = String(attribs[k]);
      if (out.srcset && !out.srcset.split(",").every((part) => safeImgSrc(part.trim().split(/\s+/)[0]))) delete out.srcset;
      return { tagName: "img", attribs: out };
    },
  },
  // Drop media that lost their source, and empty wrappers left behind.
  exclusiveFilter: (frame) => (frame.tag === "iframe" && !frame.attribs.src) || (frame.tag === "aside" && /product-card/.test(frame.attribs.class || "") && !frame.attribs["data-sku"]) || (frame.tag === "img" && !frame.attribs.src) || (frame.tag === "a" && !frame.attribs.href && !frame.text.trim()),
};

/** What the editor keeps (never served to readers): the article plus internal notes on text. */
const EDITOR_HTML: sanitizeHtml.IOptions = {
  ...RICH_HTML,
  allowedTags: [...(RICH_HTML.allowedTags as string[]), "span"],
  allowedAttributes: { ...(RICH_HTML.allowedAttributes as Record<string, string[]>), span: ["class", "data-note", "data-note-id", "data-note-by"] },
  allowedClasses: { ...(RICH_HTML.allowedClasses as Record<string, string[]>), span: ["note"] },
};

/** Editor HTML only when it carries notes (otherwise the public HTML is enough). */
export function editorHtmlWithNotes(raw: string): string | null {
  const s = String(raw || "");
  return /data-note=/.test(s) ? sanitizeHtml(s.slice(0, 400_000), EDITOR_HTML) : null;
}

/** FAQ blocks → question / answer pairs (FAQPage structured data). */
export function faqFromHtml(html: string): Array<{ q: string; a: string }> {
  return [...String(html || "").matchAll(/<details class="faq"><summary>([\s\S]*?)<\/summary><div class="faq-a">([\s\S]*?)<\/div><\/details>/g)]
    .map((m) => ({ q: htmlToText(m[1]), a: htmlToText(m[2]) }))
    .filter((x) => x.q && x.a);
}

/** Text only (entities decoded): for word counts, search, descriptions. */
export function htmlToText(html: string): string {
  return sanitizeHtml(String(html || "").replace(/<\/(p|h\d|li|blockquote|figcaption|td|th)>/gi, " ").replace(/<br\s*\/?>/gi, " "), { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Sanitize, give h2/h3 unique ids, and build the table of contents. */
export function preparePostHtml(raw: string): { html: string; toc: TocItem[]; words: number; minutes: number } {
  const clean = sanitizeHtml(String(raw || "").slice(0, 400_000), RICH_HTML).replace(/<p>\s*<\/p>/g, "");
  const toc: TocItem[] = [];
  const used = new Set<string>();
  const html = clean.replace(/<h([23])>([\s\S]*?)<\/h\1>/g, (_m, level: string, inner: string) => {
    const text = htmlToText(inner);
    const base = slugify(text).slice(0, 60) || "seccion";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    toc.push({ id, text, level: Number(level) as 2 | 3 });
    return `<h${level} id="${id}">${inner}</h${level}>`;
  });
  const words = htmlToText(html).split(" ").filter(Boolean).length;
  return { html, toc, words, minutes: Math.max(1, Math.round(words / 200)) };
}

export function normalizeTags(raw: unknown): Array<{ slug: string; name: string }> {
  const list = Array.isArray(raw) ? raw : [];
  const out = new Map<string, string>();
  for (const t of list) {
    const name = clampText(t, 40).replace(/\s+/g, " ");
    const slug = slugify(name).slice(0, 60);
    if (name.length >= 2 && slug && !out.has(slug)) out.set(slug, name);
  }
  return [...out.entries()].slice(0, 8).map(([slug, name]) => ({ slug, name }));
}

export type BlogWrite = {
  slug: string;
  title: string;
  excerpt: string;
  body_html: string;
  /** Editor copy with internal notes (null when there are none). Never public. */
  body_editor: string | null;
  category: BlogCategory;
  cover_url: string | null;
  cover_alt: string | null;
  cover_media_id: number | null;
  cta: BlogCta;
  status: BlogStatus;
  scheduled_at: string | null;
  seo_title: string | null;
  seo_description: string | null;
  focus_keyword: string | null;
  word_count: number;
  reading_minutes: number;
  tags: Array<{ slug: string; name: string }>;
};

export function validateBlogPost(raw: any, now = new Date()): Valid<BlogWrite> {
  const cats: BlogCategory[] = ["ahorro", "inversion", "deudas", "retiro", "habitos"];
  const ctas: BlogCta[] = ["libro", "consulta", "capitulo"];
  const title = clampText(raw?.title, 200);
  const slug = slugify(raw?.slug || title);
  const status: BlogStatus = raw?.status === "published" || raw?.status === "scheduled" ? raw.status : "draft";
  const body = preparePostHtml(String(raw?.body_html ?? ""));
  const opt = (v: unknown, max: number) => clampText(v, max) || null;
  const v: BlogWrite = {
    slug,
    title,
    excerpt: clampText(raw?.excerpt, 400),
    body_html: body.html,
    body_editor: editorHtmlWithNotes(String(raw?.body_html ?? "")),
    category: raw?.category as BlogCategory,
    cover_url: opt(raw?.cover_url, 500),
    cover_alt: opt(raw?.cover_alt, 200),
    cover_media_id: Number.isInteger(raw?.cover_media_id) && raw.cover_media_id > 0 ? raw.cover_media_id : null,
    cta: (ctas.includes(raw?.cta) ? raw.cta : "libro") as BlogCta,
    status,
    scheduled_at: null,
    seo_title: opt(raw?.seo_title, 70),
    seo_description: opt(raw?.seo_description, 170),
    focus_keyword: opt(raw?.focus_keyword, 80),
    word_count: body.words,
    reading_minutes: body.minutes,
    tags: normalizeTags(raw?.tags),
  };
  if (!v.title || !v.slug) return { ok: false, error: "validation.titleRequired" };
  if (!cats.includes(v.category)) return { ok: false, error: "validation.category" };
  if (v.cover_url && !safeImgSrc(v.cover_url)) return { ok: false, error: "validation.url" };
  if (status === "draft") return { ok: true, value: v }; // drafts may be incomplete (autosave)
  // Going live: complete, and every image described (accessibility + image SEO).
  if (!v.excerpt) return { ok: false, error: "validation.excerptRequired" };
  if (body.words < 30) return { ok: false, error: "validation.bodyRequired" };
  if ((v.cover_url || v.cover_media_id) && !v.cover_alt) return { ok: false, error: "validation.coverAlt" };
  if (/<img(?![^>]*\balt="[^"]+")[^>]*>/.test(v.body_html)) return { ok: false, error: "validation.imageAlt" };
  if (status === "scheduled") {
    const at = new Date(String(raw?.scheduled_at || ""));
    if (Number.isNaN(at.getTime()) || at.getTime() < now.getTime() + 60_000 || at.getTime() > now.getTime() + 366 * 86400_000) return { ok: false, error: "validation.scheduledAt" };
    v.scheduled_at = at.toISOString();
  }
  return { ok: true, value: v };
}

export function validateTestimonial(raw: any): Valid<Omit<Testimonial, "id">> {
  const v = {
    first_name: clampText(raw?.first_name, 80),
    city: clampText(raw?.city, 120) || null,
    quote: clampText(raw?.quote, 1000),
    photo_url: clampText(raw?.photo_url, 500) || null,
    permission_confirmed: raw?.permission_confirmed === true,
    published: raw?.published === true,
    sort_order: Number.isFinite(Number(raw?.sort_order)) ? Math.trunc(Number(raw.sort_order)) : 0,
  };
  if (!v.first_name) return { ok: false, error: "validation.nameRequired" };
  if (v.quote.length < 10) return { ok: false, error: "validation.messageShort" };
  // Only real, approved testimonials go live.
  if (v.published && !v.permission_confirmed) return { ok: false, error: "validation.testimonialPermission" };
  return { ok: true, value: v };
}

// ── Coupons (pure) ──

/** Stripe can't charge less than $10 MXN. */
export const STRIPE_MIN_CENTS = 1000;

export function normalizeCouponCode(raw: unknown): string {
  return String(raw ?? "").trim().toUpperCase().replace(/\s+/g, "");
}

export function isValidCouponCode(code: string): boolean {
  return /^[A-Z0-9_-]{3,40}$/.test(code);
}

export function couponAppliesTo(c: Pick<Coupon, "applies_to" | "product_skus">, p: Pick<Product, "kind" | "sku">): boolean {
  if (c.applies_to === "all") return true;
  if (c.applies_to === "books") return p.kind === "book";
  if (c.applies_to === "services") return p.kind === "service";
  return c.product_skus.includes(p.sku);
}

/**
 * The price a customer pays with a coupon. Server-side only (the client just displays it).
 * Order of checks = order of the messages a customer sees. Monthly products: first month only, never free.
 * One-time totals between $0.01 and $9.99 are raised to Stripe's $10 minimum; exactly $0 is a free order.
 */
export function priceWithCoupon(opts: { coupon: Coupon | null; product: Product; now: Date; customerUses: number }): Valid<CouponPreview> {
  const { coupon: c, product: p, now } = opts;
  if (!c || !c.active) return { ok: false, error: "errors.couponNotFound" };
  if (c.starts_at && now.getTime() < new Date(c.starts_at).getTime()) return { ok: false, error: "errors.couponNotStarted" };
  if (c.expires_at && now.getTime() > new Date(c.expires_at).getTime()) return { ok: false, error: "errors.couponExpired" };
  if (c.max_uses != null && c.uses_count >= c.max_uses) return { ok: false, error: "errors.couponUsedUp" };
  if (c.once_per_customer && opts.customerUses > 0) return { ok: false, error: "errors.couponAlreadyUsed" };
  if (!couponAppliesTo(c, p)) return { ok: false, error: "errors.couponNotApplicable" };
  const subtotal = p.price_cents;
  if (c.min_purchase_cents && subtotal < c.min_purchase_cents) return { ok: false, error: "errors.couponMinPurchase" };
  const raw = c.discount_type === "percent" ? Math.round((subtotal * c.discount_value) / 100) : c.discount_value;
  let discount = Math.max(0, Math.min(raw, subtotal));
  let total = subtotal - discount;
  const monthly = p.billing === "monthly";
  let minApplied = false;
  if ((monthly && total < STRIPE_MIN_CENTS) || (!monthly && total > 0 && total < STRIPE_MIN_CENTS)) {
    total = Math.min(STRIPE_MIN_CENTS, subtotal);
    discount = subtotal - total;
    minApplied = true;
  }
  return {
    ok: true,
    value: { code: c.code, description: c.description, subtotal_cents: subtotal, discount_cents: discount, total_cents: total, free: total === 0, min_charge_applied: minApplied, first_month_only: monthly },
  };
}

/** Admin coupon form. `knownSkus` guards the product list. */
export function validateCouponInput(raw: any, knownSkus: string[]): Valid<CouponInput> {
  const code = normalizeCouponCode(raw?.code);
  if (!isValidCouponCode(code)) return { ok: false, error: "validation.couponCode" };
  const discount_type = raw?.discount_type;
  if (discount_type !== "percent" && discount_type !== "fixed") return { ok: false, error: "validation.couponValue" };
  const value = Number(raw?.discount_value);
  if (!Number.isInteger(value) || (discount_type === "percent" ? value < 1 || value > 100 : value < 100 || value > 10_000_000)) return { ok: false, error: "validation.couponValue" };
  const scopes: CouponScope[] = ["all", "books", "services", "products"];
  const applies_to = scopes.includes(raw?.applies_to) ? (raw.applies_to as CouponScope) : null;
  if (!applies_to) return { ok: false, error: "validation.couponProducts" };
  const product_skus = applies_to === "products" ? [...new Set((Array.isArray(raw?.product_skus) ? raw.product_skus : []).map((x: unknown) => String(x)))] as string[] : [];
  if (applies_to === "products" && (!product_skus.length || product_skus.some((x) => !knownSkus.includes(x)))) return { ok: false, error: "validation.couponProducts" };
  const date = (v: unknown) => {
    if (v == null || v === "") return null;
    const d = new Date(String(v));
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  };
  const starts_at = date(raw?.starts_at);
  const expires_at = date(raw?.expires_at);
  if (starts_at === undefined || expires_at === undefined || (starts_at && expires_at && starts_at >= expires_at)) return { ok: false, error: "validation.couponDates" };
  const optInt = (v: unknown, min: number) => (v == null || v === "" ? null : Number.isInteger(Number(v)) && Number(v) >= min ? Number(v) : undefined);
  const max_uses = optInt(raw?.max_uses, 1);
  const min_purchase_cents = optInt(raw?.min_purchase_cents, 0);
  if (max_uses === undefined) return { ok: false, error: "validation.couponMaxUses" };
  if (min_purchase_cents === undefined) return { ok: false, error: "validation.price" };
  return {
    ok: true,
    value: { code, description: clampText(raw?.description, 255) || null, discount_type, discount_value: value, applies_to, product_skus, starts_at, expires_at, max_uses, once_per_customer: raw?.once_per_customer === true, min_purchase_cents: min_purchase_cents || null, active: raw?.active !== false },
  };
}

// ── ICS calendar invite ──

function icsDate(iso: string): string {
  return new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function icsEscape(s: string): string {
  return s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

export function buildIcs(opts: { uid: string; startsAt: string; endsAt: string; title: string; description: string; url?: string | null; method?: "REQUEST" | "CANCEL"; sequence?: number }): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Silvia Mercado//Finanzas Felices//ES",
    "CALSCALE:GREGORIAN",
    `METHOD:${opts.method || "REQUEST"}`,
    "BEGIN:VEVENT",
    `UID:${opts.uid}@silviamercadofinanzas.com`,
    `SEQUENCE:${opts.sequence ?? 0}`,
    `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(opts.startsAt)}`,
    `DTEND:${icsDate(opts.endsAt)}`,
    `SUMMARY:${icsEscape(opts.title)}`,
    `DESCRIPTION:${icsEscape(opts.description)}`,
    ...(opts.url ? [`URL:${opts.url}`, `LOCATION:${icsEscape(opts.url)}`] : []),
    `STATUS:${opts.method === "CANCEL" ? "CANCELLED" : "CONFIRMED"}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n");
}

// ─── 3. Email ────────────────────────────────────────────────────────────────

const BRAND_NAVY = "#0B3A78";
const BRAND_NAVY_DEEP = "#08213F";
const BRAND_PINK = "#F062A8";
const BRAND_INK = "#0F1B2D";
const BRAND_TINT = "#F3F7FD";

export type EmailAttachment = { filename: string; content: string; contentType?: string };
export type EmailMessage = { to: string; subject: string; html: string; template: string; attachments?: EmailAttachment[]; replyTo?: string | null };
export type DryRunEmail = EmailMessage & { at: string };

const emailDryRuns: DryRunEmail[] = [];
export function __testGetEmailDryRuns(): DryRunEmail[] {
  return [...emailDryRuns];
}
export function __testClearEmailDryRuns(): void {
  emailDryRuns.length = 0;
}

/** Tests: the next N emails fail like a Resend outage. */
let emailFailures = 0;
export function __testFailNextEmails(n: number): void {
  emailFailures = n;
}

let resendClient: Resend | null = null;
function resend(): Resend | null {
  if (!process.env.RESEND_API_KEY) return null;
  if (!resendClient) resendClient = new Resend(process.env.RESEND_API_KEY);
  return resendClient;
}

function smtpFrom(): string {
  const raw = process.env.SMTP_FROM?.trim() || "no-reply@silviamercadofinanzas.com";
  const addr = /<([^>]+)>/.exec(raw)?.[1]?.trim() || raw;
  return `${APP_NAME} <${addr}>`;
}

export function emailLayout(opts: { title: string; preheader?: string; bodyHtml: string; footerNote?: string }): string {
  const year = new Date().getFullYear();
  return `<!doctype html>
<html lang="es-MX"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /><title>${escapeHtml(opts.title)}</title></head>
<body style="margin:0;padding:0;background:${BRAND_TINT};font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${BRAND_INK};">
${opts.preheader ? `<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(opts.preheader)}</div>` : ""}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRAND_TINT};padding:32px 12px;">
  <tr><td align="center">
    <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 12px 32px rgba(11,58,120,0.10);">
      <tr><td style="background:${BRAND_NAVY};padding:26px 32px;">
        <table width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
          <td style="vertical-align:middle;">
            <span style="display:inline-block;width:40px;height:40px;line-height:40px;text-align:center;border-radius:12px;background:${BRAND_PINK};color:#ffffff;font-family:Georgia,serif;font-weight:700;font-size:17px;">SM</span>
            <span style="display:inline-block;vertical-align:middle;margin-left:10px;color:#ffffff;font-family:Georgia,serif;font-size:18px;font-weight:700;">Silvia Mercado</span>
          </td>
          <td align="right" style="vertical-align:middle;color:${BRAND_PINK};font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;">Finanzas Felices</td>
        </tr></table>
      </td></tr>
      <tr><td style="height:4px;line-height:4px;font-size:0;background:${BRAND_PINK};">&nbsp;</td></tr>
      <tr><td style="padding:34px 32px;">${opts.bodyHtml}</td></tr>
      <tr><td style="padding:22px 32px;background:${BRAND_NAVY_DEEP};font-size:12px;color:rgba(255,255,255,0.72);text-align:center;line-height:1.65;">
        ${opts.footerNote ? `${opts.footerNote}<br/>` : ""}
        La información es educativa y no constituye una recomendación de inversión personalizada.<br/>
        © ${year} Silvia Mercado · <a href="${APP_URL}" style="color:${BRAND_PINK};text-decoration:none;">silviamercadofinanzas.com</a>
      </td></tr>
    </table>
  </td></tr>
</table>
<div style="display:none;max-height:0;overflow:hidden;font-size:1px;color:transparent;">${crypto.randomBytes(6).toString("hex")}</div>
</body></html>`;
}

export function emailButton(url: string, label: string): string {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:26px 0 8px;"><tr><td style="border-radius:999px;background:${BRAND_NAVY};">
<a href="${escapeHtml(url)}" style="display:inline-block;padding:14px 28px;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;border-radius:999px;">${escapeHtml(label)}</a></td></tr></table>`;
}

const h1 = (t: string) => `<h1 style="margin:0 0 14px;font-family:Georgia,serif;font-size:26px;line-height:1.25;color:${BRAND_NAVY};">${t}</h1>`;
const p = (t: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${BRAND_INK};">${t}</p>`;
const small = (t: string) => `<p style="margin:16px 0 0;font-size:13px;line-height:1.6;color:#5b6577;">${t}</p>`;

function detailTable(rows: Array<[string, string]>): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:18px 0;border-top:1px solid #e6ecf5;">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:10px 0;border-bottom:1px solid #e6ecf5;font-size:12px;letter-spacing:0.04em;text-transform:uppercase;color:#5b6577;width:38%;vertical-align:top;">${escapeHtml(k)}</td><td style="padding:10px 0;border-bottom:1px solid #e6ecf5;font-size:15px;color:${BRAND_INK};font-weight:600;">${v}</td></tr>`,
    )
    .join("")}</table>`;
}

const firstName = (name: string | null | undefined) => escapeHtml(String(name || "").trim().split(/\s+/)[0] || "");
const hola = (name: string | null | undefined) => (firstName(name) ? `Hola, ${firstName(name)}:` : "Hola:");

export function tplOtp(opts: { code: string; actor: Actor }): { subject: string; html: string } {
  const subject = `${opts.code} es tu código de acceso`;
  const html = emailLayout({
    title: subject,
    preheader: `Tu código vence en ${OTP_TTL_MIN} minutos.`,
    bodyHtml: `${h1("Tu código de acceso")}${p(opts.actor === "admin" ? "Usa este código para entrar al panel de administración." : "Usa este código para continuar en silviamercadofinanzas.com.")}
<div style="margin:22px 0;padding:18px;border-radius:16px;background:${BRAND_TINT};text-align:center;font-family:'SFMono-Regular',Menlo,monospace;font-size:34px;letter-spacing:0.4em;font-weight:700;color:${BRAND_NAVY};">${escapeHtml(opts.code)}</div>
${small(`Vence en ${OTP_TTL_MIN} minutos. Si no lo pediste, ignora este correo: nadie puede entrar sin el código.`)}`,
  });
  return { subject, html };
}

type CapturableSource = "free_chapter" | "newsletter";
const LEAD_CONFIRM_COPY: Record<CapturableSource, { subject: string; text: string; button: string }> = {
  free_chapter: { subject: "Confirma tu correo y recibe tu capítulo gratis", text: "Gracias por tu interés en <strong>Finanzas Felices</strong>. Confirma tu correo y te envío el primer capítulo de inmediato.", button: "Confirmar y recibir mi capítulo" },
  newsletter: { subject: "Confirma tu suscripción a Finanzas Felices", text: "Gracias por suscribirte. Confirma tu correo para recibir los nuevos artículos y consejos.", button: "Confirmar mi suscripción" },
};

export function tplLeadConfirm(opts: { firstName: string | null; confirmUrl: string; source: CapturableSource }): { subject: string; html: string } {
  const c = LEAD_CONFIRM_COPY[opts.source];
  const html = emailLayout({
    title: c.subject,
    preheader: "Un clic y listo.",
    bodyHtml: `${h1(hola(opts.firstName))}${p(c.text)}${emailButton(opts.confirmUrl, c.button)}${small("Si no fuiste tú, ignora este mensaje y no recibirás nada más.")}`,
  });
  return { subject: c.subject, html };
}

export function tplFreeChapter(opts: { firstName: string | null; chapterUrl: string | null; unsubscribeUrl: string }): { subject: string; html: string } {
  const subject = "Tu capítulo gratis de Finanzas Felices";
  const body = opts.chapterUrl
    ? `${p("Aquí tienes el primer capítulo. Léelo con calma, con una libreta a la mano.")}${emailButton(opts.chapterUrl, "Descargar mi capítulo")}`
    : p("Estoy terminando de preparar el archivo. Te lo envío en cuanto esté listo, no tienes que hacer nada más.");
  const html = emailLayout({
    title: subject,
    preheader: "El primer paso para una relación sana con tu dinero.",
    bodyHtml: `${h1(hola(opts.firstName))}${body}${p("En los próximos días te compartiré tres ideas cortas para empezar a ahorrar e invertir sin arriesgar tu patrimonio.")}${small(`¿No quieres recibir más correos? <a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:${BRAND_NAVY};">Darme de baja</a>.`)}`,
  });
  return { subject, html };
}

export const NURTURE_STEPS: Array<{ subject: string; title: string; paragraphs: string[]; cta: { label: string; path: string } }> = [
  {
    subject: "Los 4 errores que más veo al ahorrar",
    title: "Los 4 errores que más veo",
    paragraphs: [
      "Después de asesorar a más de 1,000 personas, hay cuatro errores que se repiten:",
      "1. Creer que ahorrar una o dos veces será suficiente.<br/>2. No llevar control de gastos.<br/>3. Abandonar el ahorro por deseos instantáneos.<br/>4. Creer en inversiones «mágicas».",
      "En el libro te explico cómo evitarlos con el Método F.E.L.I.Z.",
    ],
    cta: { label: "Conocer el libro", path: "/libro" },
  },
  {
    subject: "¿Eres Dani o Carolina?",
    title: "¿Cuál de las dos quieres ser?",
    paragraphs: [
      "Dani y Carolina ganan lo mismo. Dani tiene metas claras, invierte y sabe cómo se va a retirar. Carolina vive al día y lleva 15 años sin poder ahorrar.",
      "La diferencia no está en cuánto ganan, sino en cómo administran su dinero.",
      "Si quieres que revisemos juntas tu caso, agenda una consulta.",
    ],
    cta: { label: "Agendar una consulta", path: "/agendar" },
  },
  {
    subject: "Invertir sin ser millonaria",
    title: "No tienes que ser millonaria para invertir",
    paragraphs: [
      "En México hay instrumentos desde $50 MXN que te permiten ser socia de empresas como Amazon, Google o Netflix.",
      "Lo importante es conocer tu perfil de inversionista: cuánto riesgo estás dispuesta a tomar y para qué meta.",
      "En una sesión de 60 minutos armamos tu estrategia a tu medida.",
    ],
    cta: { label: "Ver servicios", path: "/servicios" },
  },
];

export function tplNurture(step: number, opts: { firstName: string | null; unsubscribeUrl: string }): { subject: string; html: string } {
  const s = NURTURE_STEPS[step - 1];
  const html = emailLayout({
    title: s.subject,
    bodyHtml: `${h1(s.title)}${p(hola(opts.firstName))}${s.paragraphs.map(p).join("")}${emailButton(`${APP_URL}${s.cta.path}`, s.cta.label)}${small(`<a href="${escapeHtml(opts.unsubscribeUrl)}" style="color:${BRAND_NAVY};">Darme de baja</a>`)}`,
  });
  return { subject: s.subject, html };
}

export function tplOrderConfirmation(opts: { order: Order; downloadLinks: Array<{ format: DownloadFormat; url: string }>; readLinks?: Array<{ title: string; url: string }>; manageUrl: string | null; meetingUrl: string | null }): { subject: string; html: string } {
  const o = opts.order;
  const subject = `Confirmación de tu compra ${o.order_number}`;
  const items = o.items.map((i) => `${escapeHtml(i.name)} · ${formatMXN(i.unit_price_cents * i.quantity)}`).join("<br/>");
  const rows: Array<[string, string]> = [
    ["Pedido", escapeHtml(o.order_number)],
    ["Producto", items],
    ...(o.coupon_code && o.discount_cents ? ([["Cupón", `${escapeHtml(o.coupon_code)} · −${formatMXN(o.discount_cents)}`]] as Array<[string, string]>) : []),
    ["Total", `<strong>${formatMXN(o.total_cents)}</strong>`],
  ];
  if (o.booking) rows.push(["Tu sesión", escapeHtml(formatWhenEs(o.booking.starts_at))]);
  if (o.shipping) rows.push(["Envío a", escapeHtml(`${o.shipping.street} ${o.shipping.ext_number}${o.shipping.int_number ? ` int. ${o.shipping.int_number}` : ""}, ${o.shipping.neighborhood}, ${o.shipping.city}, ${o.shipping.state}, CP ${o.shipping.postal_code}`)]);
  if (o.needs_invoice && o.invoice) rows.push(["Factura", `RFC ${escapeHtml(o.invoice.rfc)} (te la enviamos por correo)`]);
  const reads = opts.readLinks ?? [];
  const downloads = reads.length
    ? `${p(reads.length > 1 ? "<strong>Tus libros digitales</strong> ya están listos. Léelos en línea, desde cualquier dispositivo:" : `<strong>${escapeHtml(reads[0].title)}</strong> ya está listo. Léelo en línea, desde cualquier dispositivo:`)}${reads.map((r) => emailButton(r.url, reads.length > 1 ? `Leer ${r.title}` : "Leer mi libro")).join("")}${small(`El botón te abre el libro directo (funciona una vez, ${LOGIN_LINK_DAYS} días). Después lo encuentras siempre en <a href="${APP_URL}/cuenta/libros" style="color:${BRAND_NAVY};">Mi cuenta → Mis libros</a>, entrando con tu correo. Tu libro es personal: puedes leerlo en hasta ${EBOOK_MAX_DEVICES} dispositivos.`)}`
    : opts.downloadLinks.length
    ? `${p("<strong>Tu libro digital</strong> ya está listo:")}${opts.downloadLinks.map((d) => emailButton(d.url, `Descargar ${d.format.toUpperCase()}`)).join("")}${small(`Los enlaces funcionan ${DOWNLOAD_TTL_DAYS} días. También puedes descargarlo cuando quieras desde <a href="${APP_URL}/cuenta/pedidos" style="color:${BRAND_NAVY};">tu cuenta</a>.`)}`
    : o.downloads.length
      ? p("Tu libro digital estará disponible en tu cuenta muy pronto. Te avisaremos por correo.")
      : "";
  const session = o.booking
    ? `${p(`<strong>Tu sesión:</strong> ${escapeHtml(formatWhenEs(o.booking.starts_at))}. Te adjunto la invitación para tu calendario.`)}${opts.meetingUrl ? emailButton(opts.meetingUrl, "Enlace de la videollamada") : p("Te enviaré el enlace de la videollamada antes de la sesión.")}${opts.manageUrl ? small(`¿Necesitas cambiar la fecha? <a href="${escapeHtml(opts.manageUrl)}" style="color:${BRAND_NAVY};">Reprogramar o cancelar</a> (hasta 24 horas antes).`) : ""}`
    : "";
  const shipping = o.shipping ? p("Te enviaremos el número de rastreo en cuanto tu libro salga. El envío es gratis dentro de México.") : "";
  const html = emailLayout({
    title: subject,
    preheader: `Gracias por tu compra. Pedido ${o.order_number}.`,
    bodyHtml: `${h1("¡Gracias por tu compra!")}${p(hola(o.contact_name))}${p("Recibí tu pago. Estos son los detalles:")}${detailTable(rows)}${downloads}${session}${shipping}`,
  });
  return { subject, html };
}

export function tplBookGranted(opts: { name: string | null; title: string; url: string }): { subject: string; html: string } {
  const subject = `Tu libro digital: ${opts.title}`;
  const html = emailLayout({
    title: subject,
    preheader: `Ya puedes leer ${opts.title} en línea.`,
    bodyHtml: `${h1("Tu libro ya está listo")}${p(hola(opts.name ?? ""))}${p(`Te di acceso a <strong>${escapeHtml(opts.title)}</strong>. Léelo en línea, desde cualquier dispositivo:`)}${emailButton(opts.url, "Leer mi libro")}${small(`El botón funciona una vez (${LOGIN_LINK_DAYS} días). Después lo encuentras siempre en <a href="${APP_URL}/cuenta/libros" style="color:${BRAND_NAVY};">Mi cuenta → Mis libros</a>.`)}`,
  });
  return { subject, html };
}

export function tplShipped(opts: { order: Order }): { subject: string; html: string } {
  const o = opts.order;
  const subject = `Tu libro va en camino · ${o.order_number}`;
  const html = emailLayout({
    title: subject,
    bodyHtml: `${h1("¡Tu libro va en camino!")}${p(hola(o.contact_name))}${detailTable([
      ["Paquetería", escapeHtml(o.carrier || "")],
      ["Guía", escapeHtml(o.tracking_number || "")],
    ])}${emailButton(`${APP_URL}/cuenta/pedidos`, "Ver mi pedido")}`,
  });
  return { subject, html };
}

export function tplBookingChange(opts: { kind: "rescheduled" | "cancelled" | "reminder"; booking: Booking; manageUrl: string | null; meetingUrl: string | null }): { subject: string; html: string } {
  const b = opts.booking;
  const when = escapeHtml(formatWhenEs(b.starts_at));
  const subject =
    opts.kind === "cancelled" ? "Tu sesión fue cancelada" : opts.kind === "rescheduled" ? "Tu sesión tiene nueva fecha" : `Recordatorio: tu sesión es mañana`;
  const body =
    opts.kind === "cancelled"
      ? `${p(`Cancelamos tu sesión <strong>${escapeHtml(b.product_name)}</strong> del ${when}.`)}${p("Si fue un error o quieres agendar otra fecha, con gusto te ayudo.")}${emailButton(`${APP_URL}/agendar`, "Agendar otra fecha")}`
      : `${p(`<strong>${escapeHtml(b.product_name)}</strong>: ${when}.`)}${opts.meetingUrl ? emailButton(opts.meetingUrl, "Entrar a la videollamada") : ""}${opts.manageUrl ? small(`¿Necesitas cambiarla? <a href="${escapeHtml(opts.manageUrl)}" style="color:${BRAND_NAVY};">Reprogramar o cancelar</a> (hasta 24 horas antes).`) : ""}`;
  const html = emailLayout({ title: subject, bodyHtml: `${h1(subject)}${p(hola(b.customer_name))}${body}` });
  return { subject, html };
}

const ADMIN_ROLE_LABEL: Record<AdminRole, string> = { owner: "Dueña / dueño", admin: "Administración", content: "Contenido" };

export function tplAdminInvite(opts: { firstName: string | null; role: AdminRole; invitedBy: string | null; loginUrl: string }): { subject: string; html: string } {
  const subject = "Tienes acceso al panel de Silvia Mercado";
  const html = emailLayout({
    title: subject,
    preheader: "Entra con tu correo, sin contraseña.",
    bodyHtml: `${h1(hola(opts.firstName))}${p(`${opts.invitedBy ? `${escapeHtml(opts.invitedBy)} te dio` : "Tienes"} acceso al panel de administración como <strong>${ADMIN_ROLE_LABEL[opts.role]}</strong>.`)}${p("Entra con este mismo correo: te enviaremos un código de 6 dígitos cada vez, no necesitas contraseña.")}${emailButton(opts.loginUrl, "Entrar al panel")}${small("Si no esperabas este correo, ignóralo.")}`,
  });
  return { subject, html };
}

export function tplAdminNotice(opts: { title: string; rows: Array<[string, string]>; link?: string }): { subject: string; html: string } {
  const subject = `[Sitio] ${opts.title}`;
  const html = emailLayout({
    title: subject,
    bodyHtml: `${h1(escapeHtml(opts.title))}${detailTable(opts.rows.map(([k, v]) => [k, escapeHtml(v)]))}${opts.link ? emailButton(opts.link, "Abrir en el panel") : ""}`,
  });
  return { subject, html };
}

export function tplAutoReply(opts: { name: string; kind: "contact" | "corporate" }): { subject: string; html: string } {
  const subject = opts.kind === "corporate" ? "Recibí tu solicitud de cotización" : "Recibí tu mensaje";
  const html = emailLayout({
    title: subject,
    bodyHtml: `${h1(hola(opts.name))}${p(opts.kind === "corporate" ? "Gracias por tu interés en llevar el bienestar financiero a tu equipo. Te respondo con una propuesta en un máximo de 2 días hábiles." : "Gracias por escribirme. Te respondo en un máximo de 2 días hábiles.")}${p("Un abrazo,<br/><strong>Silvia Mercado</strong>")}`,
  });
  return { subject, html };
}

async function deliverEmail(repo: Repo, msg: EmailMessage): Promise<{ ok: boolean; dryRun?: boolean }> {
  if (emailFailures > 0 && process.env.VITEST === "true") {
    emailFailures--;
    await repo.logEmail({ to_email: msg.to, template: msg.template, subject: msg.subject, provider_id: null, status: "failed", error: "test outage" }).catch(() => undefined);
    return { ok: false };
  }
  const client = resend();
  if (!shouldDeliverEmail() || !client) {
    emailDryRuns.push({ ...msg, at: new Date().toISOString() });
    await repo.logEmail({ to_email: msg.to, template: msg.template, subject: msg.subject, provider_id: null, status: "dry_run", error: null }).catch(() => undefined);
    return { ok: true, dryRun: true };
  }
  try {
    const result = await client.emails.send({
      from: smtpFrom(),
      to: msg.to,
      subject: msg.subject,
      html: msg.html,
      ...(msg.replyTo ? { replyTo: msg.replyTo } : {}),
      ...(msg.attachments?.length ? { attachments: msg.attachments.map((a) => ({ filename: a.filename, content: Buffer.from(a.content).toString("base64"), contentType: a.contentType })) } : {}),
    });
    if (result.error) throw new Error(result.error.message);
    await repo.logEmail({ to_email: msg.to, template: msg.template, subject: msg.subject, provider_id: result.data?.id ?? null, status: "sent", error: null }).catch(() => undefined);
    return { ok: true };
  } catch (e: any) {
    console.error(`[email] ${msg.template} to ${msg.to} failed:`, e?.message ?? e);
    await repo.logEmail({ to_email: msg.to, template: msg.template, subject: msg.subject, provider_id: null, status: "failed", error: String(e?.message ?? e).slice(0, 500) }).catch(() => undefined);
    return { ok: false };
  }
}

// ─── 4. Repo (data access) ───────────────────────────────────────────────────

export type UserRow = {
  id: number;
  email: string;
  first_name: string | null;
  last_name: string | null;
  phone: string | null;
  role: UserRole;
  marketing_opt_in: boolean;
  last_login_at: string | null;
  created_at: string;
};

export type AdminRow = { id: number; email: string; first_name: string | null; last_name: string | null; role: AdminRole; active: boolean; last_login_at: string | null; created_by: number | null; created_at: string };
export type OtpRow = { id: number; user_id: number; code_hash: string; attempts: number; expires_at: string; consumed_at: string | null; created_at: string };

export type BookingRow = {
  id: number;
  user_id: number;
  product_id: number;
  product_name: string;
  order_id: number | null;
  starts_at: string;
  ends_at: string;
  status: BookingStatus;
  goal: string | null;
  manage_token_hash: string;
  meeting_url: string | null;
  hold_expires_at: string | null;
  reminder_sent_at: string | null;
  cancelled_at: string | null;
  reschedule_count: number;
  customer_name: string;
  customer_email: string;
  customer_phone: string | null;
  created_at: string;
};

export type NewBlock = Omit<AvailabilityBlock, "id">;

export type EbookRow = { id: number; slug: string; title: string; subtitle: string | null; cover_url: string | null; file_path: string | null; bytes: number; pages: number | null; allow_download: boolean; active: boolean; product_ids: number[]; created_at: string; updated_at: string };
export type EbookWrite = Pick<EbookRow, "slug" | "title" | "subtitle" | "cover_url" | "file_path" | "bytes" | "pages" | "allow_download" | "active">;
export type EbookAccessRow = { id: number; ebook_id: number; user_id: number; order_id: number | null; source: "purchase" | "grant"; revoked_at: string | null; last_page: number; last_read_at: string | null; created_at: string };
export type EbookReaderRow = EbookAccessRow & { email: string; first_name: string | null; last_name: string | null; order_number: string | null; devices: number };

export type NewBooking = Pick<BookingRow, "user_id" | "product_id" | "order_id" | "starts_at" | "ends_at" | "status" | "goal" | "manage_token_hash" | "hold_expires_at">;

export type OrderRow = {
  id: number;
  order_number: string;
  user_id: number;
  kind: "book" | "service";
  status: OrderStatus;
  subtotal_cents: number;
  shipping_cents: number;
  total_cents: number;
  coupon_id: number | null;
  coupon_code: string | null;
  discount_cents: number;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  shipping: ShippingAddress | null;
  carrier: string | null;
  tracking_number: string | null;
  shipped_at: string | null;
  needs_invoice: boolean;
  invoice: InvoiceRequest | null;
  invoice_sent_at: string | null;
  stripe_session_id: string | null;
  stripe_payment_intent: string | null;
  stripe_subscription_id: string | null;
  payment_method: string | null;
  paid_at: string | null;
  notes: string | null;
  created_at: string;
};

export type NewOrder = Omit<OrderRow, "id" | "created_at" | "carrier" | "tracking_number" | "shipped_at" | "invoice_sent_at" | "stripe_payment_intent" | "stripe_subscription_id" | "payment_method" | "paid_at" | "notes" | "stripe_session_id">;
export type OrderPatch = Partial<Omit<OrderRow, "id" | "order_number" | "user_id" | "created_at" | "shipping" | "invoice">>;

export type DownloadTokenRow = { id: number; order_id: number; token_hash: string; asset_key: DownloadFormat; expires_at: string; download_count: number; max_downloads: number };

export type LeadRow = Lead & { confirm_token_hash: string | null; unsubscribe_token: string; nurture_last_at: string | null; unsubscribed_at: string | null };

// ─── Admin grids (server-side search / filter / sort / pages) ────────────────
export type GridEntity = "orders" | "bookings" | "leads" | "contact" | "corporate" | "posts" | "testimonials" | "coupons" | "admins";
export type GridQuery = { q: string; filters: Record<string, string>; sort: string; dir: "asc" | "desc"; limit: number; offset: number; now: string };
export type GridPage<T = any> = { rows: T[]; total: number };

export interface Repo {
  // users + passwordless auth
  getUserByEmail(email: string): Promise<UserRow | null>;
  getUserById(id: number): Promise<UserRow | null>;
  createUser(u: { email: string; first_name: string | null; last_name: string | null; phone: string | null; role: UserRole }): Promise<UserRow>;
  updateUser(id: number, patch: Partial<Pick<UserRow, "first_name" | "last_name" | "phone" | "role" | "marketing_opt_in" | "last_login_at">>): Promise<void>;
  countOtpsSince(userId: number, sinceIso: string): Promise<number>;
  createOtp(o: { user_id: number; code_hash: string; purpose: "login" | "checkout"; expires_at: string; ip: string | null }): Promise<number>;
  getActiveOtp(userId: number, nowIso: string): Promise<OtpRow | null>;
  bumpOtpAttempts(id: number): Promise<void>;
  consumeOtp(id: number): Promise<void>;
  createSession(s: { user_id: number; token_hash: string; expires_at: string; ip: string | null; ua: string | null }): Promise<void>;
  getSessionUser(tokenHash: string, nowIso: string): Promise<UserRow | null>;
  deleteSession(tokenHash: string): Promise<void>;
  purgeExpiredAuth(nowIso: string): Promise<void>;
  /** One page of an admin list, filtered / searched / sorted on the server (spec: GRID). */
  grid(entity: GridEntity, query: GridQuery): Promise<GridPage>;
  // Staff (table admins + admin_otp_codes + admin_sessions)
  getAdminByEmail(email: string): Promise<AdminRow | null>;
  getAdminById(id: number): Promise<AdminRow | null>;
  listAdmins(): Promise<AdminRow[]>;
  createAdmin(a: { email: string; first_name: string | null; last_name: string | null; role: AdminRole; created_by: number | null }): Promise<AdminRow>;
  updateAdmin(id: number, patch: Partial<Pick<AdminRow, "first_name" | "last_name" | "role" | "active" | "last_login_at">>): Promise<void>;
  countAdminOtpsSince(adminId: number, sinceIso: string): Promise<number>;
  createAdminOtp(o: { admin_id: number; code_hash: string; expires_at: string; ip: string | null }): Promise<number>;
  getActiveAdminOtp(adminId: number, nowIso: string): Promise<OtpRow | null>;
  bumpAdminOtpAttempts(id: number): Promise<void>;
  consumeAdminOtp(id: number): Promise<void>;
  createAdminSession(s: { admin_id: number; token_hash: string; expires_at: string; ip: string | null; ua: string | null }): Promise<void>;
  /** Only active staff: deactivating someone ends their access on the next request. */
  getSessionAdmin(tokenHash: string, nowIso: string): Promise<AdminRow | null>;
  deleteAdminSession(tokenHash: string): Promise<void>;
  deleteAdminSessionsFor(adminId: number): Promise<void>;
  // settings
  getSettings(): Promise<Record<string, string>>;
  setSettings(values: Record<string, string>): Promise<void>;
  // catalog
  listProducts(): Promise<Product[]>;
  getProductBySku(sku: string): Promise<Product | null>;
  getProductById(id: number): Promise<Product | null>;
  updateProduct(sku: string, patch: AdminProductPatch): Promise<void>;
  // availability
  getAvailabilityRules(): Promise<AvailabilityRule[]>;
  replaceAvailabilityRules(rules: AvailabilityRule[]): Promise<void>;
  // ── Digital books ──
  listEbooks(): Promise<EbookRow[]>;
  getEbook(id: number): Promise<EbookRow | null>;
  getEbookBySlug(slug: string): Promise<EbookRow | null>;
  createEbook(e: EbookWrite): Promise<number>;
  updateEbook(id: number, e: EbookWrite): Promise<void>;
  setEbookProducts(id: number, productIds: number[]): Promise<void>;
  ebookIdsForProducts(productIds: number[]): Promise<number[]>;
  /** Insert or re-activate (un-revoke) access; returns the access id. */
  grantEbookAccess(a: { ebook_id: number; user_id: number; order_id: number | null; source: "purchase" | "grant" }): Promise<number>;
  getEbookAccess(ebookId: number, userId: number): Promise<EbookAccessRow | null>;
  listUserEbookAccess(userId: number): Promise<EbookAccessRow[]>;
  listEbookReaders(ebookId: number): Promise<EbookReaderRow[]>;
  countEbookReaders(): Promise<Map<number, number>>;
  setEbookAccessRevoked(accessId: number, revoked: boolean): Promise<void>;
  resetEbookDevices(accessId: number): Promise<void>;
  /** Registers / refreshes a device; false when it's a new device over the limit. */
  touchEbookDevice(accessId: number, deviceHash: string, label: string | null, max: number): Promise<boolean>;
  saveReadingProgress(accessId: number, page: number, atIso: string): Promise<void>;
  /** Paid orders that include any of these products (to unlock a book for past buyers). */
  paidOrdersWithProducts(productIds: number[]): Promise<Array<{ order_id: number; user_id: number }>>;
  createLoginLink(l: { user_id: number; token_hash: string; redirect: string; expires_at: string }): Promise<void>;
  /** Single use: returns the link once (unused, unexpired), never again. */
  consumeLoginLink(tokenHash: string, nowIso: string): Promise<{ user_id: number; redirect: string } | null>;
  listBlocks(fromIso: string, toIso: string): Promise<AvailabilityBlock[]>;
  getBlock(id: number): Promise<AvailabilityBlock | null>;
  /** One row per occurrence (repeats share series_id); returns the new ids. */
  createBlocks(rows: NewBlock[], createdBy: number | null): Promise<number[]>;
  updateBlock(id: number, b: NewBlock): Promise<void>;
  deleteBlock(id: number): Promise<void>;
  /** Deletes the series' occurrences starting at or after `fromIso`; returns how many. */
  deleteBlockSeries(seriesId: string, fromIso: string): Promise<number>;
  /** Orders paid inside [from, to) (for the calendar). */
  listOrdersPaidBetween(fromIso: string, toIso: string, limit: number): Promise<OrderRow[]>;
  /** Published or scheduled posts whose (publish|schedule) time falls inside [from, to). */
  listBlogCalendar(fromIso: string, toIso: string): Promise<Array<{ id: number; slug: string; title: string; status: BlogStatus; at: string }>>;
  listBusyRanges(fromIso: string, toIso: string, nowIso: string, excludeBookingId?: number): Promise<Range[]>;
  // bookings (create / reschedule serialize on a lock so two clients can't take the same slot)
  createBookingIfFree(b: NewBooking, nowIso: string): Promise<number | null>;
  rescheduleBookingIfFree(id: number, starts_at: string, ends_at: string, nowIso: string): Promise<boolean>;
  getBooking(id: number): Promise<BookingRow | null>;
  getBookingByManageHash(hash: string): Promise<BookingRow | null>;
  updateBooking(id: number, patch: Partial<Pick<BookingRow, "status" | "meeting_url" | "reminder_sent_at" | "cancelled_at" | "order_id" | "hold_expires_at" | "manage_token_hash">> & { cancel_reason?: string | null }): Promise<void>;
  listBookings(filter: { user_id?: number; order_id?: number; from?: string; to?: string; statuses?: BookingStatus[]; limit?: number; desc?: boolean }): Promise<BookingRow[]>;
  /** Marks lapsed holds expired; returns their order ids. */
  expireHolds(nowIso: string): Promise<number[]>;
  /** Confirms a held / expired booking only if its slot is still free (booking lock). */
  confirmBookingIfFree(id: number, nowIso: string): Promise<boolean>;
  // orders
  createOrder(o: NewOrder, items: Array<OrderItem & { product_id: number }>): Promise<number>;
  getOrder(id: number): Promise<OrderRow | null>;
  getOrderByNumber(num: string): Promise<OrderRow | null>;
  /** Order by Stripe PaymentIntent or Subscription id. */
  getOrderByPaymentRef(stripeId: string): Promise<OrderRow | null>;
  updateOrder(id: number, patch: OrderPatch): Promise<void>;
  /** Atomic status change; false when the order was not in one of `from` (another request won). */
  transitionOrder(id: number, from: OrderStatus[], patch: OrderPatch & { status: OrderStatus }): Promise<boolean>;
  listOrders(filter: { user_id?: number; status?: OrderStatus; statuses?: OrderStatus[]; limit?: number }): Promise<OrderRow[]>;
  getOrderItems(orderIds: number[]): Promise<Map<number, OrderItem[]>>;
  // downloads
  createDownloadToken(t: Omit<DownloadTokenRow, "id" | "download_count">): Promise<void>;
  getDownloadToken(hash: string): Promise<DownloadTokenRow | null>;
  bumpDownload(id: number): Promise<void>;
  // stripe idempotency
  markStripeEvent(eventId: string, type: string): Promise<boolean>;
  // leads
  getLeadByEmail(email: string): Promise<LeadRow | null>;
  createLead(l: { email: string; first_name: string | null; source: LeadSource; status: LeadStatus; confirm_token_hash: string | null; unsubscribe_token: string; confirmed_at: string | null; ip: string | null }): Promise<number>;
  updateLead(id: number, patch: Partial<Pick<LeadRow, "first_name" | "status" | "confirm_token_hash" | "confirmed_at" | "unsubscribed_at" | "nurture_step" | "nurture_last_at">>): Promise<void>;
  getLeadByConfirmHash(hash: string): Promise<LeadRow | null>;
  getLeadByUnsubscribeToken(token: string): Promise<LeadRow | null>;
  listLeads(limit: number): Promise<LeadRow[]>;
  listLeadsForNurture(step: number, lastBeforeIso: string, limit: number): Promise<LeadRow[]>;
  // forms
  createContactMessage(m: ContactRequest & { ip: string | null }): Promise<number>;
  listContactMessages(limit: number): Promise<ContactMessage[]>;
  updateContactMessage(id: number, status: ContactMessage["status"]): Promise<boolean>;
  createCorporateRequest(r: CorporateRequest & { ip: string | null }): Promise<number>;
  listCorporateRequests(limit: number): Promise<CorporateLead[]>;
  updateCorporateRequest(id: number, status: CorporateLead["status"]): Promise<boolean>;
  // content
  listTestimonials(publishedOnly: boolean): Promise<Testimonial[]>;
  createTestimonial(t: Omit<Testimonial, "id">): Promise<number>;
  updateTestimonial(id: number, t: Omit<Testimonial, "id">): Promise<boolean>;
  deleteTestimonial(id: number): Promise<boolean>;
  /** Public listing: visible posts (published, or scheduled and due), newest first, with search / filters / pages. */
  listBlogPosts(opts: { visibleAt: string; category?: BlogCategory; tag?: string; q?: string; limit: number; offset?: number }): Promise<{ rows: BlogSummaryRow[]; total: number }>;
  getBlogPostBySlug(slug: string): Promise<BlogPostRow | null>;
  getBlogPost(id: number): Promise<BlogPostRow | null>;
  createBlogPost(p: BlogWrite & { published_at: string | null }): Promise<number>;
  updateBlogPost(id: number, p: BlogWrite & { published_at: string | null }): Promise<boolean>;
  deleteBlogPost(id: number): Promise<boolean>;
  relatedBlogPosts(post: { id: number; category: BlogCategory; tags: BlogTag[] }, visibleAt: string, limit: number): Promise<BlogSummaryRow[]>;
  listBlogTags(visibleAt: string): Promise<Array<BlogTag & { count: number }>>;
  addBlogRevision(postId: number, snapshot: Record<string, unknown>, adminId: number | null, keep: number): Promise<void>;
  listBlogRevisions(postId: number): Promise<BlogRevisionRow[]>;
  getBlogRevision(id: number): Promise<BlogRevisionRow | null>;
  /** Old slug → post (renamed posts 301). Renaming back to an old slug drops that redirect (no loops). */
  recordSlugChange(oldSlug: string, newSlug: string, postId: number): Promise<void>;
  getSlugRedirect(slug: string): Promise<number | null>;
  publishDueBlogPosts(nowIso: string): Promise<number>;
  /** One preview per post (updated in place, so a shared link keeps showing the latest version); new posts get their own. */
  saveBlogPreview(p: { post_id: number | null; payload: string; created_by: number | null; expires_at: string }): Promise<number>;
  getBlogPreview(id: number): Promise<{ id: number; post_id: number | null; payload: string; expires_at: string } | null>;
  purgeBlogPreviews(nowIso: string): Promise<number>;
  getMediaBySha(sha: string): Promise<MediaRow | null>;
  getMedia(id: number): Promise<MediaRow | null>;
  createMedia(m: Omit<MediaRow, "id" | "created_at">, createdBy: number | null): Promise<MediaRow>;
  listMedia(limit: number): Promise<MediaRow[]>;
  // coupons
  listCoupons(): Promise<Coupon[]>;
  getCoupon(id: number): Promise<Coupon | null>;
  getCouponByCode(code: string): Promise<Coupon | null>;
  createCoupon(c: CouponInput): Promise<number>;
  updateCoupon(id: number, c: CouponInput): Promise<boolean>;
  /** "in_use" when it already has redemptions (deactivate instead). */
  deleteCoupon(id: number): Promise<"ok" | "not_found" | "in_use">;
  countCouponRedemptions(couponId: number, userId?: number): Promise<number>;
  /** One redemption per order + uses_count + 1, atomically. False when this order was already counted. */
  redeemCoupon(r: { coupon_id: number; order_id: number; user_id: number; discount_cents: number }): Promise<boolean>;
  // log + stats
  logEmail(e: { to_email: string; template: string; subject: string; provider_id: string | null; status: "sent" | "dry_run" | "failed"; error: string | null }): Promise<void>;
  adminStats(monthStartIso: string, nowIso: string): Promise<AdminStats>;
}

// ── TiDB implementation ──

export function createPool(): Pool {
  const sslOff = process.env.DB_SSL === "false";
  return mysql.createPool({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT || 4000),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    ssl: sslOff ? undefined : { minVersion: "TLSv1.2" },
    waitForConnections: true,
    connectionLimit: process.env.VITEST === "true" ? 2 : 5,
    // TiDB Cloud's gateway silently drops idle connections.
    enableKeepAlive: true,
    keepAliveInitialDelay: 10_000,
    idleTimeout: 60_000,
    maxIdle: process.env.VITEST === "true" ? 2 : 5,
    connectTimeout: 20_000,
    timezone: "Z",
    dateStrings: false,
  });
}

const toIso = (v: unknown): string | null => (v == null ? null : v instanceof Date ? v.toISOString() : new Date(String(v).replace(" ", "T") + (String(v).includes("Z") ? "" : "Z")).toISOString());
const toSqlDate = (iso: string | null | undefined): string | null => (iso ? new Date(iso).toISOString().slice(0, 19).replace("T", " ") : null);
const bool = (v: unknown) => v === 1 || v === true || v === "1";
const json = <T>(v: unknown, fallback: T): T => {
  if (v == null) return fallback;
  if (typeof v === "object") return v as T;
  try {
    return JSON.parse(String(v)) as T;
  } catch {
    return fallback;
  }
};

function mapAdmin(r: RowDataPacket): AdminRow {
  return { id: Number(r.id), email: r.email, first_name: r.first_name ?? null, last_name: r.last_name ?? null, role: r.role, active: Boolean(Number(r.active)), last_login_at: toIso(r.last_login_at), created_by: r.created_by == null ? null : Number(r.created_by), created_at: toIso(r.created_at)! };
}

function mapUser(r: RowDataPacket): UserRow {
  return {
    id: Number(r.id),
    email: r.email,
    first_name: r.first_name,
    last_name: r.last_name,
    phone: r.phone,
    role: r.role,
    marketing_opt_in: bool(r.marketing_opt_in),
    last_login_at: toIso(r.last_login_at),
    created_at: toIso(r.created_at)!,
  };
}

function mapProduct(r: RowDataPacket): Product {
  return {
    id: Number(r.id),
    sku: r.sku,
    kind: r.kind,
    name: r.name,
    description: r.description,
    price_cents: Number(r.price_cents),
    compare_at_cents: r.compare_at_cents == null ? null : Number(r.compare_at_cents),
    billing: r.billing,
    duration_min: r.duration_min == null ? null : Number(r.duration_min),
    is_physical: bool(r.is_physical),
    includes_digital: bool(r.includes_digital),
    includes_session_sku: r.includes_session_sku,
    features: json<string[]>(r.features_json, []),
    popular: bool(r.popular),
    active: bool(r.active),
    sort_order: Number(r.sort_order),
  };
}

const BOOKING_SELECT = `SELECT b.*, p.name AS product_name, TRIM(CONCAT(COALESCE(u.first_name,''),' ',COALESCE(u.last_name,''))) AS customer_name, u.email AS customer_email, u.phone AS customer_phone
  FROM bookings b JOIN products p ON p.id = b.product_id JOIN users u ON u.id = b.user_id`;

function mapEbook(r: RowDataPacket): EbookRow {
  return {
    id: Number(r.id), slug: r.slug, title: r.title, subtitle: r.subtitle ?? null, cover_url: r.cover_url ?? null, file_path: r.file_path ?? null, bytes: Number(r.bytes ?? 0), pages: r.pages == null ? null : Number(r.pages),
    allow_download: Boolean(Number(r.allow_download)), active: Boolean(Number(r.active)), product_ids: r.product_ids ? String(r.product_ids).split(",").map(Number).sort((a, b) => a - b) : [],
    created_at: toIso(r.created_at)!, updated_at: toIso(r.updated_at)!,
  };
}
function mapEbookAccess(r: RowDataPacket): EbookAccessRow {
  return { id: Number(r.id), ebook_id: Number(r.ebook_id), user_id: Number(r.user_id), order_id: r.order_id == null ? null : Number(r.order_id), source: r.source, revoked_at: toIso(r.revoked_at), last_page: Number(r.last_page ?? 1), last_read_at: toIso(r.last_read_at), created_at: toIso(r.created_at)! };
}

function mapBlock(r: RowDataPacket): AvailabilityBlock {
  return { id: Number(r.id), starts_at: toIso(r.starts_at)!, ends_at: toIso(r.ends_at)!, reason: r.reason ?? null, kind: (r.kind ?? "other") as BlockKind, all_day: Boolean(Number(r.all_day ?? 0)), series_id: r.series_id ?? null };
}

function mapBooking(r: RowDataPacket): BookingRow {
  return {
    id: Number(r.id),
    user_id: Number(r.user_id),
    product_id: Number(r.product_id),
    product_name: r.product_name,
    order_id: r.order_id == null ? null : Number(r.order_id),
    starts_at: toIso(r.starts_at)!,
    ends_at: toIso(r.ends_at)!,
    status: r.status,
    goal: r.goal,
    manage_token_hash: r.manage_token_hash,
    meeting_url: r.meeting_url,
    hold_expires_at: toIso(r.hold_expires_at),
    reminder_sent_at: toIso(r.reminder_sent_at),
    cancelled_at: toIso(r.cancelled_at),
    reschedule_count: Number(r.reschedule_count || 0),
    customer_name: r.customer_name,
    customer_email: r.customer_email,
    customer_phone: r.customer_phone,
    created_at: toIso(r.created_at)!,
  };
}

function mapOrder(r: RowDataPacket): OrderRow {
  return {
    id: Number(r.id),
    order_number: r.order_number,
    user_id: Number(r.user_id),
    kind: r.kind,
    status: r.status,
    subtotal_cents: Number(r.subtotal_cents),
    shipping_cents: Number(r.shipping_cents),
    total_cents: Number(r.total_cents),
    coupon_id: r.coupon_id == null ? null : Number(r.coupon_id),
    coupon_code: r.coupon_code ?? null,
    discount_cents: Number(r.discount_cents || 0),
    contact_name: r.contact_name,
    contact_email: r.contact_email,
    contact_phone: r.contact_phone,
    shipping: r.ship_street
      ? {
          street: r.ship_street,
          ext_number: r.ship_ext_number,
          int_number: r.ship_int_number || undefined,
          neighborhood: r.ship_neighborhood,
          city: r.ship_city,
          state: r.ship_state,
          postal_code: r.ship_postal_code,
          references: r.ship_references || undefined,
        }
      : null,
    carrier: r.carrier,
    tracking_number: r.tracking_number,
    shipped_at: toIso(r.shipped_at),
    needs_invoice: bool(r.needs_invoice),
    invoice: r.invoice_rfc ? { rfc: r.invoice_rfc, legal_name: r.invoice_legal_name, tax_regime: r.invoice_tax_regime, postal_code: r.invoice_postal_code, cfdi_use: r.invoice_cfdi_use } : null,
    invoice_sent_at: toIso(r.invoice_sent_at),
    stripe_session_id: r.stripe_session_id,
    stripe_payment_intent: r.stripe_payment_intent,
    stripe_subscription_id: r.stripe_subscription_id,
    payment_method: r.payment_method,
    paid_at: toIso(r.paid_at),
    notes: r.notes,
    created_at: toIso(r.created_at)!,
  };
}

function mapCoupon(r: RowDataPacket): Coupon {
  return {
    id: Number(r.id),
    code: r.code,
    description: r.description,
    discount_type: r.discount_type,
    discount_value: Number(r.discount_value),
    applies_to: r.applies_to,
    product_skus: json<string[]>(r.product_skus, []),
    starts_at: toIso(r.starts_at),
    expires_at: toIso(r.expires_at),
    max_uses: r.max_uses == null ? null : Number(r.max_uses),
    once_per_customer: bool(r.once_per_customer),
    min_purchase_cents: r.min_purchase_cents == null ? null : Number(r.min_purchase_cents),
    active: bool(r.active),
    uses_count: Number(r.uses_count),
    created_at: toIso(r.created_at)!,
  };
}

function mapLead(r: RowDataPacket): LeadRow {
  return {
    id: Number(r.id),
    email: r.email,
    first_name: r.first_name,
    source: r.source,
    status: r.status,
    nurture_step: Number(r.nurture_step),
    confirmed_at: toIso(r.confirmed_at),
    created_at: toIso(r.created_at)!,
    confirm_token_hash: r.confirm_token_hash,
    unsubscribe_token: r.unsubscribe_token,
    nurture_last_at: toIso(r.nurture_last_at),
    unsubscribed_at: toIso(r.unsubscribed_at),
  };
}

/** A blog post as stored (bodies raw; the DTO adds sanitized HTML, toc and cover image). */
export type BlogPostRow = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  body_md: string;
  body_html: string | null;
  body_editor?: string | null;
  category: BlogCategory;
  cover_url: string | null;
  cover_alt: string | null;
  cover_media_id: number | null;
  cta: BlogCta;
  status: BlogStatus;
  published_at: string | null;
  scheduled_at: string | null;
  updated_at: string;
  seo_title: string | null;
  seo_description: string | null;
  focus_keyword: string | null;
  word_count: number;
  reading_minutes: number;
  tags: BlogTag[];
};
export type BlogSummaryRow = Omit<BlogPostRow, "body_md" | "body_html" | "body_editor">;
export type MediaRow = { id: number; sha: string; base_url: string; variants: Array<{ w: number; url: string }>; og_url: string | null; width: number; height: number; bytes: number; alt: string | null; created_at: string };
export type BlogRevisionRow = { id: number; post_id: number; snapshot: Record<string, unknown>; admin_id: number | null; admin_name: string | null; created_at: string };

function mapBlog(r: RowDataPacket): BlogPostRow {
  return {
    id: Number(r.id),
    slug: r.slug,
    title: r.title,
    excerpt: r.excerpt,
    body_md: r.body_md ?? "",
    body_html: r.body_html ?? null,
    ...(r.body_editor !== undefined ? { body_editor: r.body_editor ?? null } : {}),
    category: r.category,
    cover_url: r.cover_url ?? null,
    cover_alt: r.cover_alt ?? null,
    cover_media_id: r.cover_media_id == null ? null : Number(r.cover_media_id),
    cta: r.cta,
    status: r.status,
    published_at: toIso(r.published_at),
    scheduled_at: toIso(r.scheduled_at),
    updated_at: toIso(r.updated_at)!,
    seo_title: r.seo_title ?? null,
    seo_description: r.seo_description ?? null,
    focus_keyword: r.focus_keyword ?? null,
    word_count: Number(r.word_count ?? 0),
    reading_minutes: Number(r.reading_minutes ?? 1),
    tags: [],
  };
}

function mapMedia(r: RowDataPacket): MediaRow {
  return { id: Number(r.id), sha: r.sha, base_url: r.base_url, variants: json<Array<{ w: number; url: string }>>(r.variants, []), og_url: r.og_url ?? null, width: Number(r.width), height: Number(r.height), bytes: Number(r.bytes), alt: r.alt ?? null, created_at: toIso(r.created_at)! };
}

function mapContact(r: RowDataPacket): ContactMessage {
  return { id: Number(r.id), name: r.name, email: r.email, phone: r.phone || undefined, topic: r.topic, message: r.message, status: r.status, created_at: toIso(r.created_at)! };
}

function mapCorporate(r: RowDataPacket): CorporateLead {
  return {
    id: Number(r.id),
    company: r.company,
    contact_name: r.contact_name,
    email: r.email,
    phone: r.phone || undefined,
    employees_range: r.employees_range,
    format: r.format,
    topics: json<string[]>(r.topics_json, []),
    tentative_date: r.tentative || undefined,
    city: r.city,
    message: r.message || undefined,
    status: r.status,
    created_at: toIso(r.created_at)!,
  };
}

function mapTestimonial(r: RowDataPacket): Testimonial {
  return {
    id: Number(r.id),
    first_name: r.first_name,
    city: r.city,
    quote: r.quote,
    photo_url: r.photo_url,
    permission_confirmed: bool(r.permission_confirmed),
    published: bool(r.published),
    sort_order: Number(r.sort_order),
  };
}

/** Columns a patch may touch, mapped to SQL. Unknown keys are ignored (never interpolated). */
function sqlSet(patch: Record<string, unknown>, columns: Record<string, (v: any) => unknown>): { sql: string; params: unknown[] } {
  const sets: string[] = [];
  const params: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !(k in columns)) continue;
    sets.push(`\`${k}\` = ?`);
    params.push(columns[k](v));
  }
  return { sql: sets.join(", "), params };
}

const same = (v: unknown) => v;
const dt = (v: string | null) => toSqlDate(v);
const b01 = (v: boolean) => (v ? 1 : 0);


/**
 * Admin grid specs: ONE definition per list drives the TiDB query (sql) and the in-memory test repo
 * (field / test), so both behave the same. Only whitelisted filters and sort keys exist; anything
 * else in the query string is ignored. Search = case-insensitive "contains" over the listed columns.
 */
type GridFilter = { values: readonly string[]; sql: (v: string, now: string) => [string, unknown[]]; test: (row: any, v: string, now: string) => boolean };
export type GridSpec = {
  from: string;
  /** Primary key column for the stable tie-break (qualified when the query joins tables). */
  idCol?: string;
  map: (r: RowDataPacket) => any;
  search: Array<[sql: string, field: (row: any) => string | null | undefined]>;
  filters: Record<string, GridFilter>;
  /** Applied when the filter isn't in the query (e.g. orders hide abandoned checkouts by default). */
  defaults?: Record<string, string>;
  sorts: Record<string, [sql: string, field: (row: any) => string | number | null]>;
  defaultSort: [string, "asc" | "desc"] | ((filters: Record<string, string>) => [string, "asc" | "desc"]);
};
const eq = (col: string, field: string, values: readonly string[]): GridFilter => ({ values, sql: (v) => [`${col} = ?`, [v]], test: (r, v) => String(r[field]) === v });
const yesNo = (col: string, field: string): GridFilter => ({ values: ["yes", "no"], sql: (v) => [`${col} = ?`, [v === "yes" ? 1 : 0]], test: (r, v) => Boolean(r[field]) === (v === "yes") });
const SOLD: OrderStatus[] = ["paid", "fulfilled", "shipped", "refunded", "cancelled"];
const ORDER_STATUSES = ["pending", "paid", "fulfilled", "shipped", "cancelled", "refunded", "expired"] as const;
const t0 = (iso: string | null | undefined) => (iso ? new Date(iso).getTime() : 0);

export const GRID: Record<GridEntity, GridSpec> = {
  orders: {
    from: "SELECT o.* FROM orders o",
    idCol: "o.id",
    map: (r) => mapOrder(r),
    search: [["o.order_number", (r) => r.order_number], ["o.contact_name", (r) => r.contact_name], ["o.contact_email", (r) => r.contact_email], ["o.coupon_code", (r) => r.coupon_code]],
    filters: {
      status: {
        values: ["sold", "all", ...ORDER_STATUSES, "to_ship", "invoice_pending"],
        sql: (v) =>
          v === "all" ? ["1 = 1", []]
          : v === "sold" ? [`o.status IN (${SOLD.map(() => "?").join(",")})`, SOLD]
          : v === "to_ship" ? ["o.status = 'paid' AND o.ship_street IS NOT NULL", []]
          : v === "invoice_pending" ? ["o.needs_invoice = 1 AND o.invoice_sent_at IS NULL AND o.status IN ('paid','fulfilled','shipped')", []]
          : ["o.status = ?", [v]],
        test: (r, v) =>
          v === "all" ? true
          : v === "sold" ? SOLD.includes(r.status)
          : v === "to_ship" ? r.status === "paid" && Boolean(r.shipping)
          : v === "invoice_pending" ? Boolean(r.needs_invoice) && !r.invoice_sent_at && ["paid", "fulfilled", "shipped"].includes(r.status)
          : r.status === v,
      },
      kind: eq("o.kind", "kind", ["book", "service"]),
      from: { values: [], sql: (v) => ["o.created_at >= ?", [toSqlDate(zonedToUtc(v, "00:00").toISOString())]], test: (r, v) => t0(r.created_at) >= zonedToUtc(v, "00:00").getTime() },
      to: { values: [], sql: (v) => ["o.created_at < ?", [toSqlDate(zonedToUtc(addDaysToDate(v, 1), "00:00").toISOString())]], test: (r, v) => t0(r.created_at) < zonedToUtc(addDaysToDate(v, 1), "00:00").getTime() },
    },
    defaults: { status: "sold" },
    sorts: { created_at: ["o.created_at", (r) => t0(r.created_at)], total: ["o.total_cents", (r) => r.total_cents], number: ["o.order_number", (r) => r.order_number], status: ["o.status", (r) => r.status], customer: ["o.contact_name", (r) => r.contact_name?.toLowerCase() ?? ""] },
    defaultSort: ["created_at", "desc"],
  },
  bookings: {
    from: BOOKING_SELECT,
    idCol: "b.id",
    map: (r) => mapBooking(r),
    search: [["u.email", (r) => r.customer_email], ["u.first_name", (r) => r.customer_name], ["u.last_name", (r) => r.customer_name], ["p.name", (r) => r.product_name]],
    filters: {
      scope: {
        values: ["upcoming", "past", "all"],
        sql: (v, now) => (v === "upcoming" ? ["b.starts_at >= ? AND b.status = 'confirmed'", [toSqlDate(now)]] : v === "past" ? ["b.starts_at < ? AND b.status IN ('confirmed','completed','cancelled','no_show')", [toSqlDate(now)]] : ["b.status IN ('confirmed','completed','cancelled','no_show')", []]),
        test: (r, v, now) => (v === "upcoming" ? t0(r.starts_at) >= t0(now) && r.status === "confirmed" : v === "past" ? t0(r.starts_at) < t0(now) && ["confirmed", "completed", "cancelled", "no_show"].includes(r.status) : ["confirmed", "completed", "cancelled", "no_show"].includes(r.status)),
      },
      status: eq("b.status", "status", ["confirmed", "completed", "cancelled", "no_show"]),
    },
    defaults: { scope: "upcoming" },
    sorts: { starts_at: ["b.starts_at", (r) => t0(r.starts_at)], created_at: ["b.created_at", (r) => t0(r.created_at)], customer: ["u.first_name", (r) => r.customer_name?.toLowerCase() ?? ""], status: ["b.status", (r) => r.status] },
    defaultSort: (f) => ["starts_at", f.scope === "upcoming" ? "asc" : "desc"],
  },
  leads: {
    from: "SELECT * FROM leads",
    map: (r) => mapLead(r),
    search: [["email", (r) => r.email], ["first_name", (r) => r.first_name]],
    filters: { source: eq("source", "source", ["free_chapter", "newsletter", "checkout", "contact", "coming_soon"]), status: eq("status", "status", ["pending", "confirmed", "unsubscribed"] satisfies readonly LeadStatus[]) },
    sorts: { created_at: ["created_at", (r) => t0(r.created_at)], email: ["email", (r) => r.email], step: ["nurture_step", (r) => r.nurture_step] },
    defaultSort: ["created_at", "desc"],
  },
  contact: {
    from: "SELECT * FROM contact_messages",
    map: (r) => mapContact(r),
    search: [["name", (r) => r.name], ["email", (r) => r.email], ["message", (r) => r.message]],
    filters: { status: eq("status", "status", ["new", "replied", "archived"]), topic: eq("topic", "topic", ["consulta", "libro", "empresas", "otro"] satisfies readonly ContactTopic[]) },
    sorts: { created_at: ["created_at", (r) => t0(r.created_at)], name: ["name", (r) => r.name?.toLowerCase() ?? ""], status: ["status", (r) => r.status] },
    defaultSort: ["created_at", "desc"],
  },
  corporate: {
    from: "SELECT *, DATE_FORMAT(tentative_date, '%Y-%m-%d') AS tentative FROM corporate_requests",
    map: (r) => mapCorporate(r),
    search: [["company", (r) => r.company], ["contact_name", (r) => r.contact_name], ["email", (r) => r.email], ["city", (r) => r.city]],
    filters: { status: eq("status", "status", ["new", "quoted", "won", "lost", "archived"]), format: eq("format", "format", ["presencial", "en_linea", "platica", "multisesion"] satisfies readonly CorporateFormat[]), size: eq("employees_range", "employees_range", ["1-50", "51-200", "201-500", "500+"] satisfies readonly EmployeesRange[]) },
    sorts: { created_at: ["created_at", (r) => t0(r.created_at)], company: ["company", (r) => r.company?.toLowerCase() ?? ""], status: ["status", (r) => r.status] },
    defaultSort: ["created_at", "desc"],
  },
  posts: {
    from: "SELECT id, slug, title, excerpt, '' AS body_md, NULL AS body_html, category, cover_url, cover_alt, cover_media_id, cta, status, published_at, scheduled_at, updated_at, seo_title, seo_description, focus_keyword, word_count, reading_minutes FROM blog_posts",
    map: (r) => { const { body_md: _b, body_html: _h, ...p } = mapBlog(r); return p; },
    search: [["title", (r) => r.title], ["slug", (r) => r.slug], ["excerpt", (r) => r.excerpt]],
    filters: { status: eq("status", "status", ["draft", "scheduled", "published"]), category: eq("category", "category", ["ahorro", "inversion", "deudas", "retiro", "habitos"] satisfies readonly BlogCategory[]) },
    sorts: { updated_at: ["updated_at", (r) => t0(r.updated_at)], published_at: ["published_at", (r) => t0(r.published_at)], title: ["title", (r) => r.title?.toLowerCase() ?? ""] },
    defaultSort: ["updated_at", "desc"],
  },
  testimonials: {
    from: "SELECT * FROM testimonials",
    map: (r) => mapTestimonial(r),
    search: [["first_name", (r) => r.first_name], ["city", (r) => r.city], ["quote", (r) => r.quote]],
    filters: { published: yesNo("published", "published"), permission: yesNo("permission_confirmed", "permission_confirmed") },
    sorts: { order: ["sort_order", (r) => r.sort_order], name: ["first_name", (r) => r.first_name?.toLowerCase() ?? ""] },
    defaultSort: ["order", "asc"],
  },
  coupons: {
    from: "SELECT * FROM coupons",
    map: (r) => mapCoupon(r),
    search: [["code", (r) => r.code], ["description", (r) => r.description]],
    filters: {
      state: {
        values: ["live", "expired", "inactive", "used_up"],
        sql: (v, now) =>
          v === "live" ? ["active = 1 AND (expires_at IS NULL OR expires_at > ?) AND (max_uses IS NULL OR uses_count < max_uses)", [toSqlDate(now)]]
          : v === "expired" ? ["expires_at IS NOT NULL AND expires_at <= ?", [toSqlDate(now)]]
          : v === "used_up" ? ["max_uses IS NOT NULL AND uses_count >= max_uses", []]
          : ["active = 0", []],
        test: (r, v, now) =>
          v === "live" ? r.active && (!r.expires_at || t0(r.expires_at) > t0(now)) && (r.max_uses == null || r.uses_count < r.max_uses)
          : v === "expired" ? Boolean(r.expires_at) && t0(r.expires_at) <= t0(now)
          : v === "used_up" ? r.max_uses != null && r.uses_count >= r.max_uses
          : !r.active,
      },
      type: eq("discount_type", "discount_type", ["percent", "fixed"]),
    },
    sorts: { created_at: ["created_at", (r) => t0(r.created_at)], code: ["code", (r) => r.code], uses: ["uses_count", (r) => r.uses_count], expires_at: ["expires_at", (r) => t0(r.expires_at)] },
    defaultSort: ["created_at", "desc"],
  },
  admins: {
    from: "SELECT * FROM admins",
    map: (r) => mapAdmin(r),
    search: [["email", (r) => r.email], ["first_name", (r) => r.first_name], ["last_name", (r) => r.last_name]],
    filters: { role: eq("role", "role", ["owner", "admin", "content"]), active: yesNo("active", "active") },
    sorts: { email: ["email", (r) => r.email], last_login: ["last_login_at", (r) => t0(r.last_login_at)], role: ["(1 - active) * 10 + FIELD(role, 'owner', 'admin', 'content')", (r) => (r.active ? 0 : 10) + ["owner", "admin", "content"].indexOf(r.role) + 1] },
    defaultSort: ["role", "asc"],
  },
};

/** Resolve filters (validated + defaults), sort and direction for a grid query. */
export function gridPlan(entity: GridEntity, q: GridQuery) {
  const spec = GRID[entity];
  const filters: Record<string, string> = {};
  for (const [k, f] of Object.entries(spec.filters)) {
    const v = q.filters[k] ?? spec.defaults?.[k];
    if (v === undefined || v === "") continue;
    const ok = f.values.length ? f.values.includes(v) : /^\d{4}-\d{2}-\d{2}$/.test(v) && isRealDate(v);
    if (ok) filters[k] = v;
  }
  const [defKey, defDir] = typeof spec.defaultSort === "function" ? spec.defaultSort(filters) : spec.defaultSort;
  const sort = spec.sorts[q.sort] ? q.sort : defKey;
  const dir = spec.sorts[q.sort] ? q.dir : defDir;
  return { spec, filters, sort, dir, search: q.q.trim().toLowerCase().slice(0, 100) };
}

/** In-memory twin of the SQL grid (used by the test repo; same spec, same results). */
export function gridInMemory(entity: GridEntity, all: any[], q: GridQuery): GridPage {
  const { spec, filters, sort, dir, search } = gridPlan(entity, q);
  let rows = all.filter((r) => Object.entries(filters).every(([k, v]) => spec.filters[k].test(r, v, q.now)));
  if (search) rows = rows.filter((r) => spec.search.some(([, field]) => String(field(r) ?? "").toLowerCase().includes(search)));
  const key = spec.sorts[sort][1];
  rows = [...rows].sort((a, b) => {
    const x = key(a);
    const y = key(b);
    const c = x === y ? b.id - a.id : x == null ? -1 : y == null ? 1 : x < y ? -1 : 1;
    return x === y ? c : dir === "asc" ? c : -c;
  });
  return { rows: rows.slice(q.offset, q.offset + q.limit), total: rows.length };
}

export function createSqlRepo(pool: Pool): Repo {
  const q = async <T extends RowDataPacket[]>(sql: string, params: unknown[] = []) => (await pool.query<T>(sql, params))[0];
  const exec = async (sql: string, params: unknown[] = []) => (await pool.execute<ResultSetHeader>(sql, params as any[]))[0];
  /** Fill `tags` for a set of posts in one query. */
  const attachTags = async (posts: Array<{ id: number; tags: BlogTag[] }>) => {
    if (!posts.length) return;
    const rows = await q<RowDataPacket[]>(`SELECT pt.post_id, t.slug, t.name FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id IN (${posts.map(() => "?").join(",")}) ORDER BY t.name`, posts.map((p) => p.id));
    for (const p of posts) p.tags = rows.filter((r) => Number(r.post_id) === p.id).map((r) => ({ slug: r.slug, name: r.name }));
  };
  const setPostTags = async (postId: number, tags: BlogTag[]) => {
    await exec(`DELETE FROM blog_post_tags WHERE post_id = ?`, [postId]);
    for (const t of tags) {
      await exec(`INSERT INTO blog_tags (slug, name) VALUES (?, ?) ON DUPLICATE KEY UPDATE name = name`, [t.slug, t.name]);
      await exec(`INSERT IGNORE INTO blog_post_tags (post_id, tag_id) SELECT ?, id FROM blog_tags WHERE slug = ?`, [postId, t.slug]);
    }
  };

  /** Serialize slot-taking writes: lock one settings row for the transaction. */
  async function withBookingLock<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
    const conn = await pool.getConnection();
    try {
      await conn.beginTransaction();
      await conn.query(`INSERT IGNORE INTO system_settings (setting_key, setting_value, description) VALUES ('booking_lock', '1', 'Row lock that serializes booking writes.')`);
      await conn.query(`SELECT setting_key FROM system_settings WHERE setting_key = 'booking_lock' FOR UPDATE`);
      const out = await fn(conn);
      await conn.commit();
      return out;
    } catch (e) {
      await conn.rollback().catch(() => undefined);
      throw e;
    } finally {
      conn.release();
    }
  }

  const BUSY_WHERE = `(status = 'confirmed' OR (status = 'pending_payment' AND hold_expires_at > ?)) AND starts_at < ? AND ends_at > ?`;

  return {
    async getUserByEmail(email) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM users WHERE email = ? LIMIT 1`, [email]);
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async getUserById(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM users WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async createUser(u) {
      try {
        await exec(`INSERT INTO users (email, first_name, last_name, phone, role) VALUES (?, ?, ?, ?, ?)`, [u.email, u.first_name, u.last_name, u.phone, u.role]);
      } catch (e: any) {
        if (e?.code !== "ER_DUP_ENTRY") throw e;
      }
      return (await this.getUserByEmail(u.email))!;
    },
    async updateUser(id, patch) {
      const s = sqlSet(patch as any, { first_name: same, last_name: same, phone: same, role: same, marketing_opt_in: b01, last_login_at: dt });
      if (s.sql) await exec(`UPDATE users SET ${s.sql} WHERE id = ?`, [...s.params, id]);
    },
    async countOtpsSince(userId, sinceIso) {
      const rows = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM otp_codes WHERE user_id = ? AND created_at >= ?`, [userId, toSqlDate(sinceIso)]);
      return Number(rows[0]?.n || 0);
    },
    async createOtp(o) {
      const r = await exec(`INSERT INTO otp_codes (user_id, code_hash, purpose, expires_at, ip_address) VALUES (?, ?, ?, ?, ?)`, [o.user_id, o.code_hash, o.purpose, toSqlDate(o.expires_at), o.ip]);
      return r.insertId;
    },
    async getActiveOtp(userId, nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM otp_codes WHERE user_id = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1`, [userId, toSqlDate(nowIso)]);
      const r = rows[0];
      return r ? { id: Number(r.id), user_id: Number(r.user_id), code_hash: r.code_hash, attempts: Number(r.attempts), expires_at: toIso(r.expires_at)!, consumed_at: toIso(r.consumed_at), created_at: toIso(r.created_at)! } : null;
    },
    async bumpOtpAttempts(id) {
      await exec(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?`, [id]);
    },
    async consumeOtp(id) {
      await exec(`UPDATE otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ?`, [id]);
    },
    async createSession(s) {
      await exec(`INSERT INTO sessions (user_id, token_hash, expires_at, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)`, [s.user_id, s.token_hash, toSqlDate(s.expires_at), s.ip, s.ua]);
    },
    async getSessionUser(tokenHash, nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ? LIMIT 1`, [tokenHash, toSqlDate(nowIso)]);
      return rows[0] ? mapUser(rows[0]) : null;
    },
    async deleteSession(tokenHash) {
      await exec(`DELETE FROM sessions WHERE token_hash = ?`, [tokenHash]);
    },
    async purgeExpiredAuth(nowIso) {
      await exec(`DELETE FROM sessions WHERE expires_at < ?`, [toSqlDate(nowIso)]);
      await exec(`DELETE FROM otp_codes WHERE expires_at < DATE_SUB(?, INTERVAL 1 DAY)`, [toSqlDate(nowIso)]);
      await exec(`DELETE FROM admin_sessions WHERE expires_at < ?`, [toSqlDate(nowIso)]);
      await exec(`DELETE FROM admin_otp_codes WHERE expires_at < DATE_SUB(?, INTERVAL 1 DAY)`, [toSqlDate(nowIso)]);
    },
    async grid(entity, query) {
      const { spec, filters, sort, dir, search } = gridPlan(entity, query);
      const where: string[] = [];
      const args: unknown[] = [];
      for (const [k, v] of Object.entries(filters)) {
        const [clause, a] = spec.filters[k].sql(v, query.now);
        where.push(`(${clause})`);
        args.push(...a);
      }
      if (search) {
        where.push(`(${spec.search.map(([col]) => `LOWER(${col}) LIKE ?`).join(" OR ")})`);
        const like = `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        args.push(...spec.search.map(() => like));
      }
      const whereSql = where.length ? ` WHERE ${where.join(" AND ")}` : "";
      const base = `${spec.from}${whereSql}`;
      const [countRow] = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM (${base}) AS g`, args);
      const order = `${spec.sorts[sort][0]} ${dir === "asc" ? "ASC" : "DESC"}`;
      const rows = await q<RowDataPacket[]>(`${base} ORDER BY ${order}, ${spec.idCol ?? "id"} DESC LIMIT ? OFFSET ?`, [...args, query.limit, query.offset]);
      return { rows: rows.map(spec.map), total: Number(countRow?.n ?? 0) };
    },
    async getAdminByEmail(email) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM admins WHERE email = ? LIMIT 1`, [email]);
      return rows[0] ? mapAdmin(rows[0]) : null;
    },
    async getAdminById(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM admins WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapAdmin(rows[0]) : null;
    },
    async listAdmins() {
      return (await q<RowDataPacket[]>(`SELECT * FROM admins ORDER BY active DESC, FIELD(role, 'owner', 'admin', 'content'), email`)).map(mapAdmin);
    },
    async createAdmin(a) {
      const r = await exec(`INSERT INTO admins (email, first_name, last_name, role, created_by) VALUES (?, ?, ?, ?, ?)`, [a.email, a.first_name, a.last_name, a.role, a.created_by]);
      const rows = await q<RowDataPacket[]>(`SELECT * FROM admins WHERE id = ? LIMIT 1`, [r.insertId]);
      return mapAdmin(rows[0]);
    },
    async updateAdmin(id, patch) {
      const s = sqlSet(patch as any, { first_name: same, last_name: same, role: same, active: b01, last_login_at: dt });
      if (s.sql) await exec(`UPDATE admins SET ${s.sql} WHERE id = ?`, [...s.params, id]);
    },
    async countAdminOtpsSince(adminId, sinceIso) {
      const rows = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM admin_otp_codes WHERE admin_id = ? AND created_at >= ?`, [adminId, toSqlDate(sinceIso)]);
      return Number(rows[0]?.n || 0);
    },
    async createAdminOtp(o) {
      const r = await exec(`INSERT INTO admin_otp_codes (admin_id, code_hash, expires_at, ip_address) VALUES (?, ?, ?, ?)`, [o.admin_id, o.code_hash, toSqlDate(o.expires_at), o.ip]);
      return r.insertId;
    },
    async getActiveAdminOtp(adminId, nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM admin_otp_codes WHERE admin_id = ? AND consumed_at IS NULL AND expires_at > ? ORDER BY id DESC LIMIT 1`, [adminId, toSqlDate(nowIso)]);
      const r = rows[0];
      return r ? { id: Number(r.id), user_id: Number(r.admin_id), code_hash: r.code_hash, attempts: Number(r.attempts), expires_at: toIso(r.expires_at)!, consumed_at: toIso(r.consumed_at), created_at: toIso(r.created_at)! } : null;
    },
    async bumpAdminOtpAttempts(id) {
      await exec(`UPDATE admin_otp_codes SET attempts = attempts + 1 WHERE id = ?`, [id]);
    },
    async consumeAdminOtp(id) {
      await exec(`UPDATE admin_otp_codes SET consumed_at = UTC_TIMESTAMP() WHERE id = ?`, [id]);
    },
    async createAdminSession(x) {
      await exec(`INSERT INTO admin_sessions (admin_id, token_hash, expires_at, ip_address, user_agent) VALUES (?, ?, ?, ?, ?)`, [x.admin_id, x.token_hash, toSqlDate(x.expires_at), x.ip, x.ua]);
    },
    async getSessionAdmin(tokenHash, nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT a.* FROM admin_sessions s JOIN admins a ON a.id = s.admin_id WHERE s.token_hash = ? AND s.expires_at > ? AND a.active = 1 LIMIT 1`, [tokenHash, toSqlDate(nowIso)]);
      return rows[0] ? mapAdmin(rows[0]) : null;
    },
    async deleteAdminSession(tokenHash) {
      await exec(`DELETE FROM admin_sessions WHERE token_hash = ?`, [tokenHash]);
    },
    async deleteAdminSessionsFor(adminId) {
      await exec(`DELETE FROM admin_sessions WHERE admin_id = ?`, [adminId]);
    },
    async getSettings() {
      const rows = await q<RowDataPacket[]>(`SELECT setting_key, setting_value FROM system_settings`);
      return Object.fromEntries(rows.map((r) => [r.setting_key, r.setting_value ?? ""]));
    },
    async setSettings(values) {
      for (const [k, v] of Object.entries(values)) {
        await exec(`INSERT INTO system_settings (setting_key, setting_value) VALUES (?, ?) ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`, [k, v]);
      }
    },
    async listProducts() {
      return (await q<RowDataPacket[]>(`SELECT * FROM products ORDER BY kind, sort_order, id`)).map(mapProduct);
    },
    async getProductBySku(sku) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM products WHERE sku = ? LIMIT 1`, [sku]);
      return rows[0] ? mapProduct(rows[0]) : null;
    },
    async getProductById(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM products WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapProduct(rows[0]) : null;
    },
    async updateProduct(sku, patch) {
      const { features, ...rest } = patch;
      const s = sqlSet({ ...rest, ...(features ? { features_json: features } : {}) } as any, {
        name: same,
        description: same,
        price_cents: same,
        compare_at_cents: same,
        popular: b01,
        active: b01,
        features_json: (v: string[]) => JSON.stringify(v),
      });
      if (s.sql) await exec(`UPDATE products SET ${s.sql} WHERE sku = ?`, [...s.params, sku]);
    },
    async getAvailabilityRules() {
      const rows = await q<RowDataPacket[]>(`SELECT id, weekday, TIME_FORMAT(start_time, '%H:%i') AS start_time, TIME_FORMAT(end_time, '%H:%i') AS end_time FROM availability_rules ORDER BY weekday, start_time`);
      return rows.map((r) => ({ id: Number(r.id), weekday: Number(r.weekday), start_time: r.start_time, end_time: r.end_time }));
    },
    async replaceAvailabilityRules(rules) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.query(`DELETE FROM availability_rules`);
        for (const r of rules) await conn.execute(`INSERT INTO availability_rules (weekday, start_time, end_time) VALUES (?, ?, ?)`, [r.weekday, r.start_time, r.end_time]);
        await conn.commit();
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    },
    async listEbooks() {
      const rows = await q<RowDataPacket[]>(`SELECT e.*, (SELECT GROUP_CONCAT(product_id) FROM ebook_products ep WHERE ep.ebook_id = e.id) AS product_ids FROM ebooks e ORDER BY e.title, e.id`);
      return rows.map(mapEbook);
    },
    async getEbook(id) {
      const rows = await q<RowDataPacket[]>(`SELECT e.*, (SELECT GROUP_CONCAT(product_id) FROM ebook_products ep WHERE ep.ebook_id = e.id) AS product_ids FROM ebooks e WHERE e.id = ?`, [id]);
      return rows[0] ? mapEbook(rows[0]) : null;
    },
    async getEbookBySlug(slug) {
      const rows = await q<RowDataPacket[]>(`SELECT e.*, (SELECT GROUP_CONCAT(product_id) FROM ebook_products ep WHERE ep.ebook_id = e.id) AS product_ids FROM ebooks e WHERE e.slug = ?`, [slug]);
      return rows[0] ? mapEbook(rows[0]) : null;
    },
    async createEbook(e) {
      return (await exec(`INSERT INTO ebooks (slug, title, subtitle, cover_url, file_path, bytes, pages, allow_download, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [e.slug, e.title, e.subtitle, e.cover_url, e.file_path, e.bytes, e.pages, e.allow_download ? 1 : 0, e.active ? 1 : 0])).insertId;
    },
    async updateEbook(id, e) {
      await exec(`UPDATE ebooks SET slug = ?, title = ?, subtitle = ?, cover_url = ?, file_path = ?, bytes = ?, pages = ?, allow_download = ?, active = ? WHERE id = ?`, [e.slug, e.title, e.subtitle, e.cover_url, e.file_path, e.bytes, e.pages, e.allow_download ? 1 : 0, e.active ? 1 : 0, id]);
    },
    async setEbookProducts(id, productIds) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        await conn.execute(`DELETE FROM ebook_products WHERE ebook_id = ?`, [id]);
        for (const pid of productIds) await conn.execute(`INSERT INTO ebook_products (ebook_id, product_id) VALUES (?, ?)`, [id, pid]);
        await conn.commit();
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    },
    async ebookIdsForProducts(productIds) {
      if (!productIds.length) return [];
      const rows = await q<RowDataPacket[]>(`SELECT DISTINCT ep.ebook_id FROM ebook_products ep JOIN ebooks e ON e.id = ep.ebook_id WHERE e.active = 1 AND ep.product_id IN (?) ORDER BY ep.ebook_id`, [productIds]);
      return rows.map((r) => Number(r.ebook_id));
    },
    async grantEbookAccess(a) {
      await exec(
        `INSERT INTO ebook_access (ebook_id, user_id, order_id, source) VALUES (?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE revoked_at = NULL, order_id = COALESCE(order_id, VALUES(order_id))`,
        [a.ebook_id, a.user_id, a.order_id, a.source],
      );
      const rows = await q<RowDataPacket[]>(`SELECT id FROM ebook_access WHERE ebook_id = ? AND user_id = ?`, [a.ebook_id, a.user_id]);
      return Number(rows[0].id);
    },
    async getEbookAccess(ebookId, userId) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM ebook_access WHERE ebook_id = ? AND user_id = ?`, [ebookId, userId]);
      return rows[0] ? mapEbookAccess(rows[0]) : null;
    },
    async listUserEbookAccess(userId) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM ebook_access WHERE user_id = ? AND revoked_at IS NULL ORDER BY created_at, id`, [userId]);
      return rows.map(mapEbookAccess);
    },
    async listEbookReaders(ebookId) {
      const rows = await q<RowDataPacket[]>(
        `SELECT a.*, u.email, u.first_name, u.last_name, o.order_number, (SELECT COUNT(*) FROM ebook_devices d WHERE d.access_id = a.id) AS devices
           FROM ebook_access a JOIN users u ON u.id = a.user_id LEFT JOIN orders o ON o.id = a.order_id
          WHERE a.ebook_id = ? ORDER BY a.created_at DESC, a.id DESC LIMIT 2000`,
        [ebookId],
      );
      return rows.map((r) => ({ ...mapEbookAccess(r), email: r.email, first_name: r.first_name ?? null, last_name: r.last_name ?? null, order_number: r.order_number ?? null, devices: Number(r.devices) }));
    },
    async countEbookReaders() {
      const rows = await q<RowDataPacket[]>(`SELECT ebook_id, COUNT(*) AS n FROM ebook_access WHERE revoked_at IS NULL GROUP BY ebook_id`);
      return new Map(rows.map((r) => [Number(r.ebook_id), Number(r.n)]));
    },
    async setEbookAccessRevoked(accessId, revoked) {
      await exec(`UPDATE ebook_access SET revoked_at = ${revoked ? "UTC_TIMESTAMP()" : "NULL"} WHERE id = ?`, [accessId]);
    },
    async resetEbookDevices(accessId) {
      await exec(`DELETE FROM ebook_devices WHERE access_id = ?`, [accessId]);
    },
    async touchEbookDevice(accessId, deviceHash, label, max) {
      const known = await q<RowDataPacket[]>(`SELECT id FROM ebook_devices WHERE access_id = ? AND device_hash = ?`, [accessId, deviceHash]);
      if (known[0]) {
        await exec(`UPDATE ebook_devices SET last_seen_at = UTC_TIMESTAMP() WHERE id = ?`, [known[0].id]);
        return true;
      }
      const count = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM ebook_devices WHERE access_id = ?`, [accessId]);
      if (Number(count[0].n) >= max) return false;
      await exec(`INSERT IGNORE INTO ebook_devices (access_id, device_hash, label) VALUES (?, ?, ?)`, [accessId, deviceHash, label]);
      return true;
    },
    async saveReadingProgress(accessId, page, atIso) {
      await exec(`UPDATE ebook_access SET last_page = ?, last_read_at = ? WHERE id = ?`, [page, toSqlDate(atIso), accessId]);
    },
    async paidOrdersWithProducts(productIds) {
      if (!productIds.length) return [];
      const rows = await q<RowDataPacket[]>(
        `SELECT DISTINCT o.id AS order_id, o.user_id FROM orders o JOIN order_items i ON i.order_id = o.id
          WHERE o.status IN ('paid','fulfilled','shipped') AND i.product_id IN (?) ORDER BY o.id`,
        [productIds],
      );
      return rows.map((r) => ({ order_id: Number(r.order_id), user_id: Number(r.user_id) }));
    },
    async createLoginLink(l) {
      await exec(`INSERT INTO login_links (user_id, token_hash, redirect, expires_at) VALUES (?, ?, ?, ?)`, [l.user_id, l.token_hash, l.redirect, toSqlDate(l.expires_at)]);
    },
    async consumeLoginLink(tokenHash, nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT id, user_id, redirect FROM login_links WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?`, [tokenHash, toSqlDate(nowIso)]);
      if (!rows[0]) return null;
      const r = await exec(`UPDATE login_links SET used_at = ? WHERE id = ? AND used_at IS NULL`, [toSqlDate(nowIso), rows[0].id]);
      return r.affectedRows ? { user_id: Number(rows[0].user_id), redirect: String(rows[0].redirect) } : null;
    },
    async listBlocks(fromIso, toIsoArg) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM availability_blocks WHERE ends_at > ? AND starts_at < ? ORDER BY starts_at, id`, [toSqlDate(fromIso), toSqlDate(toIsoArg)]);
      return rows.map(mapBlock);
    },
    async getBlock(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM availability_blocks WHERE id = ?`, [id]);
      return rows[0] ? mapBlock(rows[0]) : null;
    },
    async createBlocks(list, createdBy) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const ids: number[] = [];
        for (const b of list) {
          const [r] = await conn.execute<ResultSetHeader>(
            `INSERT INTO availability_blocks (starts_at, ends_at, reason, kind, all_day, series_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [toSqlDate(b.starts_at), toSqlDate(b.ends_at), b.reason, b.kind, b.all_day ? 1 : 0, b.series_id, createdBy],
          );
          ids.push(r.insertId);
        }
        await conn.commit();
        return ids;
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    },
    async updateBlock(id, b) {
      await exec(`UPDATE availability_blocks SET starts_at = ?, ends_at = ?, reason = ?, kind = ?, all_day = ?, series_id = ? WHERE id = ?`, [toSqlDate(b.starts_at), toSqlDate(b.ends_at), b.reason, b.kind, b.all_day ? 1 : 0, b.series_id, id]);
    },
    async deleteBlock(id) {
      await exec(`DELETE FROM availability_blocks WHERE id = ?`, [id]);
    },
    async deleteBlockSeries(seriesId, fromIso) {
      return (await exec(`DELETE FROM availability_blocks WHERE series_id = ? AND starts_at >= ?`, [seriesId, toSqlDate(fromIso)])).affectedRows;
    },
    async listOrdersPaidBetween(fromIso, toIsoArg, limit) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM orders WHERE paid_at >= ? AND paid_at < ? ORDER BY paid_at, id LIMIT ?`, [toSqlDate(fromIso), toSqlDate(toIsoArg), limit]);
      return rows.map(mapOrder);
    },
    async listBlogCalendar(fromIso, toIsoArg) {
      const rows = await q<RowDataPacket[]>(
        `SELECT id, slug, title, status, COALESCE(published_at, scheduled_at) AS at FROM blog_posts
          WHERE (status = 'published' AND published_at >= ? AND published_at < ?) OR (status = 'scheduled' AND scheduled_at >= ? AND scheduled_at < ?)
          ORDER BY at, id LIMIT 500`,
        [toSqlDate(fromIso), toSqlDate(toIsoArg), toSqlDate(fromIso), toSqlDate(toIsoArg)],
      );
      return rows.map((r) => ({ id: Number(r.id), slug: r.slug, title: r.title, status: r.status as BlogStatus, at: toIso(r.at)! }));
    },
    async listBusyRanges(fromIso, toIsoArg, nowIso, excludeBookingId) {
      const rows = await q<RowDataPacket[]>(`SELECT starts_at, ends_at FROM bookings WHERE ${BUSY_WHERE}${excludeBookingId ? " AND id <> ?" : ""}`, [toSqlDate(nowIso), toSqlDate(toIsoArg), toSqlDate(fromIso), ...(excludeBookingId ? [excludeBookingId] : [])]);
      return rows.map((r) => ({ starts_at: toIso(r.starts_at)!, ends_at: toIso(r.ends_at)! }));
    },
    async createBookingIfFree(b, nowIso) {
      return withBookingLock(async (conn) => {
        const [clash] = await conn.query<RowDataPacket[]>(`SELECT id FROM bookings WHERE ${BUSY_WHERE} LIMIT 1`, [toSqlDate(nowIso), toSqlDate(b.ends_at), toSqlDate(b.starts_at)]);
        if (clash.length) return null;
        const [blk] = await conn.query<RowDataPacket[]>(`SELECT id FROM availability_blocks WHERE starts_at < ? AND ends_at > ? LIMIT 1`, [toSqlDate(b.ends_at), toSqlDate(b.starts_at)]);
        if (blk.length) return null;
        const [r] = await conn.execute<ResultSetHeader>(
          `INSERT INTO bookings (user_id, product_id, order_id, starts_at, ends_at, status, goal, manage_token_hash, hold_expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [b.user_id, b.product_id, b.order_id, toSqlDate(b.starts_at), toSqlDate(b.ends_at), b.status, b.goal, b.manage_token_hash, toSqlDate(b.hold_expires_at)],
        );
        return r.insertId;
      });
    },
    async rescheduleBookingIfFree(id, starts_at, ends_at, nowIso) {
      return withBookingLock(async (conn) => {
        const [clash] = await conn.query<RowDataPacket[]>(`SELECT id FROM bookings WHERE ${BUSY_WHERE} AND id <> ? LIMIT 1`, [toSqlDate(nowIso), toSqlDate(ends_at), toSqlDate(starts_at), id]);
        if (clash.length) return false;
        const [r] = await conn.execute<ResultSetHeader>(
          `UPDATE bookings SET starts_at = ?, ends_at = ?, reminder_sent_at = NULL, reschedule_count = reschedule_count + 1 WHERE id = ? AND status = 'confirmed'`,
          [toSqlDate(starts_at), toSqlDate(ends_at), id],
        );
        return r.affectedRows === 1;
      });
    },
    async getBooking(id) {
      const rows = await q<RowDataPacket[]>(`${BOOKING_SELECT} WHERE b.id = ? LIMIT 1`, [id]);
      return rows[0] ? mapBooking(rows[0]) : null;
    },
    async getBookingByManageHash(hash) {
      const rows = await q<RowDataPacket[]>(`${BOOKING_SELECT} WHERE b.manage_token_hash = ? LIMIT 1`, [hash]);
      return rows[0] ? mapBooking(rows[0]) : null;
    },
    async updateBooking(id, patch) {
      const s = sqlSet(patch as any, { status: same, meeting_url: same, reminder_sent_at: dt, cancelled_at: dt, order_id: same, hold_expires_at: dt, manage_token_hash: same, cancel_reason: same });
      if (s.sql) await exec(`UPDATE bookings SET ${s.sql} WHERE id = ?`, [...s.params, id]);
    },
    async listBookings(f) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (f.user_id) (where.push("b.user_id = ?"), params.push(f.user_id));
      if (f.order_id) (where.push("b.order_id = ?"), params.push(f.order_id));
      if (f.from) (where.push("b.starts_at >= ?"), params.push(toSqlDate(f.from)));
      if (f.to) (where.push("b.starts_at < ?"), params.push(toSqlDate(f.to)));
      if (f.statuses?.length) (where.push(`b.status IN (${f.statuses.map(() => "?").join(",")})`), params.push(...f.statuses));
      const rows = await q<RowDataPacket[]>(`${BOOKING_SELECT} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY b.starts_at ${f.desc ? "DESC" : "ASC"} LIMIT ?`, [...params, f.limit ?? 200]);
      return rows.map(mapBooking);
    },
    async expireHolds(nowIso) {
      const rows = await q<RowDataPacket[]>(`SELECT id, order_id FROM bookings WHERE status = 'pending_payment' AND hold_expires_at < ?`, [toSqlDate(nowIso)]);
      if (!rows.length) return [];
      await exec(`UPDATE bookings SET status = 'expired' WHERE id IN (${rows.map(() => "?").join(",")}) AND status = 'pending_payment'`, rows.map((x) => x.id));
      return rows.map((x) => Number(x.order_id)).filter(Boolean);
    },
    async confirmBookingIfFree(id, nowIso) {
      return withBookingLock(async (conn) => {
        const [own] = await conn.query<RowDataPacket[]>(`SELECT starts_at, ends_at, status FROM bookings WHERE id = ?`, [id]);
        if (!own[0]) return false;
        if (own[0].status === "confirmed") return true;
        const [clash] = await conn.query<RowDataPacket[]>(`SELECT id FROM bookings WHERE ${BUSY_WHERE} AND id <> ? LIMIT 1`, [toSqlDate(nowIso), own[0].ends_at, own[0].starts_at, id]);
        if (clash.length) return false;
        await conn.execute(`UPDATE bookings SET status = 'confirmed' WHERE id = ? AND status IN ('pending_payment','expired')`, [id]);
        return true;
      });
    },
    async createOrder(o, items) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        const s = o.shipping;
        const inv = o.invoice;
        const [r] = await conn.execute<ResultSetHeader>(
          `INSERT INTO orders (order_number, user_id, kind, status, subtotal_cents, shipping_cents, total_cents, coupon_id, coupon_code, discount_cents, contact_name, contact_email, contact_phone,
             ship_street, ship_ext_number, ship_int_number, ship_neighborhood, ship_city, ship_state, ship_postal_code, ship_references,
             needs_invoice, invoice_rfc, invoice_legal_name, invoice_tax_regime, invoice_postal_code, invoice_cfdi_use)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            o.order_number, o.user_id, o.kind, o.status, o.subtotal_cents, o.shipping_cents, o.total_cents, o.coupon_id, o.coupon_code, o.discount_cents, o.contact_name, o.contact_email, o.contact_phone,
            s?.street ?? null, s?.ext_number ?? null, s?.int_number ?? null, s?.neighborhood ?? null, s?.city ?? null, s?.state ?? null, s?.postal_code ?? null, s?.references ?? null,
            o.needs_invoice ? 1 : 0, inv?.rfc ?? null, inv?.legal_name ?? null, inv?.tax_regime ?? null, inv?.postal_code ?? null, inv?.cfdi_use ?? null,
          ],
        );
        for (const it of items) {
          await conn.execute(`INSERT INTO order_items (order_id, product_id, sku, name, unit_price_cents, quantity) VALUES (?, ?, ?, ?, ?, ?)`, [r.insertId, it.product_id, it.sku, it.name, it.unit_price_cents, it.quantity]);
        }
        await conn.commit();
        return r.insertId;
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    },
    async getOrder(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM orders WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapOrder(rows[0]) : null;
    },
    async getOrderByNumber(num) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM orders WHERE order_number = ? LIMIT 1`, [num]);
      return rows[0] ? mapOrder(rows[0]) : null;
    },
    async getOrderByPaymentRef(stripeId) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM orders WHERE stripe_payment_intent = ? OR stripe_subscription_id = ? LIMIT 1`, [stripeId, stripeId]);
      return rows[0] ? mapOrder(rows[0]) : null;
    },
    async updateOrder(id, patch) {
      const s = sqlSet(patch as any, ORDER_COLUMNS);
      if (s.sql) await exec(`UPDATE orders SET ${s.sql} WHERE id = ?`, [...s.params, id]);
    },
    async transitionOrder(id, from, patch) {
      const s = sqlSet(patch as any, ORDER_COLUMNS);
      const r = await exec(`UPDATE orders SET ${s.sql} WHERE id = ? AND status IN (${from.map(() => "?").join(",")})`, [...s.params, id, ...from]);
      return r.affectedRows === 1;
    },
    async listOrders(f) {
      const where: string[] = [];
      const params: unknown[] = [];
      if (f.user_id) (where.push("user_id = ?"), params.push(f.user_id));
      if (f.status) (where.push("status = ?"), params.push(f.status));
      if (f.statuses?.length) (where.push(`status IN (${f.statuses.map(() => "?").join(",")})`), params.push(...f.statuses));
      const rows = await q<RowDataPacket[]>(`SELECT * FROM orders ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC, id DESC LIMIT ?`, [...params, f.limit ?? 200]);
      return rows.map(mapOrder);
    },
    async getOrderItems(orderIds) {
      const out = new Map<number, OrderItem[]>();
      if (!orderIds.length) return out;
      const rows = await q<RowDataPacket[]>(`SELECT order_id, sku, name, unit_price_cents, quantity FROM order_items WHERE order_id IN (?) ORDER BY id`, [orderIds]);
      for (const r of rows) {
        const list = out.get(Number(r.order_id)) || [];
        list.push({ sku: r.sku, name: r.name, unit_price_cents: Number(r.unit_price_cents), quantity: Number(r.quantity) });
        out.set(Number(r.order_id), list);
      }
      return out;
    },
    async createDownloadToken(t) {
      await exec(`INSERT INTO download_tokens (order_id, token_hash, asset_key, expires_at, max_downloads) VALUES (?, ?, ?, ?, ?)`, [t.order_id, t.token_hash, t.asset_key, toSqlDate(t.expires_at), t.max_downloads]);
    },
    async getDownloadToken(hash) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM download_tokens WHERE token_hash = ? LIMIT 1`, [hash]);
      const r = rows[0];
      return r ? { id: Number(r.id), order_id: Number(r.order_id), token_hash: r.token_hash, asset_key: r.asset_key, expires_at: toIso(r.expires_at)!, download_count: Number(r.download_count), max_downloads: Number(r.max_downloads) } : null;
    },
    async bumpDownload(id) {
      await exec(`UPDATE download_tokens SET download_count = download_count + 1 WHERE id = ?`, [id]);
    },
    async markStripeEvent(eventId, type) {
      try {
        await exec(`INSERT INTO stripe_events (event_id, type) VALUES (?, ?)`, [eventId, type]);
        return true;
      } catch (e: any) {
        if (e?.code === "ER_DUP_ENTRY") return false;
        throw e;
      }
    },
    async getLeadByEmail(email) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM leads WHERE email = ? LIMIT 1`, [email]);
      return rows[0] ? mapLead(rows[0]) : null;
    },
    async createLead(l) {
      return (
        await exec(`INSERT INTO leads (email, first_name, source, status, confirm_token_hash, unsubscribe_token, confirmed_at, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, [
          l.email, l.first_name, l.source, l.status, l.confirm_token_hash, l.unsubscribe_token, toSqlDate(l.confirmed_at), l.ip,
        ])
      ).insertId;
    },
    async updateLead(id, patch) {
      const s = sqlSet(patch as any, { first_name: same, status: same, confirm_token_hash: same, confirmed_at: dt, unsubscribed_at: dt, nurture_step: same, nurture_last_at: dt });
      if (s.sql) await exec(`UPDATE leads SET ${s.sql} WHERE id = ?`, [...s.params, id]);
    },
    async getLeadByConfirmHash(hash) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM leads WHERE confirm_token_hash = ? LIMIT 1`, [hash]);
      return rows[0] ? mapLead(rows[0]) : null;
    },
    async getLeadByUnsubscribeToken(token) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM leads WHERE unsubscribe_token = ? LIMIT 1`, [token]);
      return rows[0] ? mapLead(rows[0]) : null;
    },
    async listLeads(limit) {
      return (await q<RowDataPacket[]>(`SELECT * FROM leads ORDER BY created_at DESC LIMIT ?`, [limit])).map(mapLead);
    },
    async listLeadsForNurture(step, lastBeforeIso, limit) {
      const rows = await q<RowDataPacket[]>(
        `SELECT * FROM leads WHERE status = 'confirmed' AND nurture_step = ? AND COALESCE(nurture_last_at, confirmed_at) <= ? ORDER BY id LIMIT ?`,
        [step, toSqlDate(lastBeforeIso), limit],
      );
      return rows.map(mapLead);
    },
    async createContactMessage(m) {
      return (await exec(`INSERT INTO contact_messages (name, email, phone, topic, message, ip_address) VALUES (?, ?, ?, ?, ?, ?)`, [m.name, m.email, m.phone ?? null, m.topic, m.message, m.ip])).insertId;
    },
    async listContactMessages(limit) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM contact_messages ORDER BY created_at DESC LIMIT ?`, [limit]);
      return rows.map(mapContact);
    },
    async updateContactMessage(id, status) {
      return (await exec(`UPDATE contact_messages SET status = ? WHERE id = ?`, [status, id])).affectedRows === 1;
    },
    async createCorporateRequest(r) {
      return (
        await exec(
          `INSERT INTO corporate_requests (company, contact_name, email, phone, employees_range, format, topics_json, tentative_date, city, message, ip_address) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [r.company, r.contact_name, r.email, r.phone ?? null, r.employees_range, r.format, JSON.stringify(r.topics), r.tentative_date ?? null, r.city, r.message ?? null, r.ip],
        )
      ).insertId;
    },
    async listCorporateRequests(limit) {
      const rows = await q<RowDataPacket[]>(`SELECT *, DATE_FORMAT(tentative_date, '%Y-%m-%d') AS tentative FROM corporate_requests ORDER BY created_at DESC LIMIT ?`, [limit]);
      return rows.map(mapCorporate);
    },
    async updateCorporateRequest(id, status) {
      return (await exec(`UPDATE corporate_requests SET status = ? WHERE id = ?`, [status, id])).affectedRows === 1;
    },
    async listTestimonials(publishedOnly) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM testimonials ${publishedOnly ? "WHERE published = 1 AND permission_confirmed = 1" : ""} ORDER BY sort_order, id`);
      return rows.map(mapTestimonial);
    },
    async createTestimonial(t) {
      return (
        await exec(`INSERT INTO testimonials (first_name, city, quote, photo_url, permission_confirmed, published, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)`, [
          t.first_name, t.city, t.quote, t.photo_url, t.permission_confirmed ? 1 : 0, t.published ? 1 : 0, t.sort_order,
        ])
      ).insertId;
    },
    async updateTestimonial(id, t) {
      const r = await exec(`UPDATE testimonials SET first_name = ?, city = ?, quote = ?, photo_url = ?, permission_confirmed = ?, published = ?, sort_order = ? WHERE id = ?`, [
        t.first_name, t.city, t.quote, t.photo_url, t.permission_confirmed ? 1 : 0, t.published ? 1 : 0, t.sort_order, id,
      ]);
      return r.affectedRows === 1;
    },
    async deleteTestimonial(id) {
      return (await exec(`DELETE FROM testimonials WHERE id = ?`, [id])).affectedRows === 1;
    },
    async listBlogPosts(o) {
      const where = ["(p.status = 'published' OR (p.status = 'scheduled' AND p.scheduled_at <= ?))"];
      const params: unknown[] = [toSqlDate(o.visibleAt)];
      if (o.category) (where.push("p.category = ?"), params.push(o.category));
      if (o.tag) (where.push("EXISTS (SELECT 1 FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND t.slug = ?)"), params.push(o.tag));
      if (o.q?.trim()) {
        const like = `%${o.q.trim().toLowerCase().slice(0, 100).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
        where.push("(LOWER(p.title) LIKE ? OR LOWER(p.excerpt) LIKE ? OR EXISTS (SELECT 1 FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND LOWER(t.name) LIKE ?))");
        params.push(like, like, like);
      }
      const w = `WHERE ${where.join(" AND ")}`;
      const [count] = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM blog_posts p ${w}`, params);
      const rows = await q<RowDataPacket[]>(
        `SELECT p.id, p.slug, p.title, p.excerpt, NULL AS body_md, NULL AS body_html, p.category, p.cover_url, p.cover_alt, p.cover_media_id, p.cta, p.status, p.published_at, p.scheduled_at, p.updated_at, p.seo_title, p.seo_description, p.focus_keyword, p.word_count, p.reading_minutes
         FROM blog_posts p ${w} ORDER BY COALESCE(p.published_at, p.scheduled_at) DESC, p.id DESC LIMIT ? OFFSET ?`,
        [...params, o.limit, o.offset ?? 0],
      );
      const posts = rows.map((r) => { const { body_md: _a, body_html: _b, ...rest } = mapBlog(r); return rest; });
      await attachTags(posts);
      return { rows: posts, total: Number(count?.n ?? 0) };
    },
    async getBlogPostBySlug(slug) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM blog_posts WHERE slug = ? LIMIT 1`, [slug]);
      if (!rows[0]) return null;
      const post = mapBlog(rows[0]);
      await attachTags([post]);
      return post;
    },
    async getBlogPost(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM blog_posts WHERE id = ? LIMIT 1`, [id]);
      if (!rows[0]) return null;
      const post = mapBlog(rows[0]);
      await attachTags([post]);
      return post;
    },
    async createBlogPost(p) {
      const id = (
        await exec(
          `INSERT INTO blog_posts (slug, title, excerpt, body_md, body_html, body_editor, category, cover_url, cover_alt, cover_media_id, cta, status, published_at, scheduled_at, seo_title, seo_description, focus_keyword, word_count, reading_minutes)
           VALUES (?, ?, ?, '', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [p.slug, p.title, p.excerpt, p.body_html, p.body_editor ?? null, p.category, p.cover_url, p.cover_alt, p.cover_media_id, p.cta, p.status, toSqlDate(p.published_at), toSqlDate(p.scheduled_at), p.seo_title, p.seo_description, p.focus_keyword, p.word_count, p.reading_minutes],
        )
      ).insertId;
      await setPostTags(id, p.tags);
      return id;
    },
    async updateBlogPost(id, p) {
      const r = await exec(
        `UPDATE blog_posts SET slug = ?, title = ?, excerpt = ?, body_html = ?, body_editor = ?, category = ?, cover_url = ?, cover_alt = ?, cover_media_id = ?, cta = ?, status = ?, published_at = ?, scheduled_at = ?, seo_title = ?, seo_description = ?, focus_keyword = ?, word_count = ?, reading_minutes = ? WHERE id = ?`,
        [p.slug, p.title, p.excerpt, p.body_html, p.body_editor ?? null, p.category, p.cover_url, p.cover_alt, p.cover_media_id, p.cta, p.status, toSqlDate(p.published_at), toSqlDate(p.scheduled_at), p.seo_title, p.seo_description, p.focus_keyword, p.word_count, p.reading_minutes, id],
      );
      if (r.affectedRows !== 1) return false;
      await setPostTags(id, p.tags);
      return true;
    },
    async deleteBlogPost(id) {
      return (await exec(`DELETE FROM blog_posts WHERE id = ?`, [id])).affectedRows === 1;
    },
    async relatedBlogPosts(post, visibleAt, limit) {
      // Shared tags weigh most, then same category; newest first.
      const tagSlugs = post.tags.map((t) => t.slug);
      const rows = await q<RowDataPacket[]>(
        `SELECT p.id, p.slug, p.title, p.excerpt, NULL AS body_md, NULL AS body_html, p.category, p.cover_url, p.cover_alt, p.cover_media_id, p.cta, p.status, p.published_at, p.scheduled_at, p.updated_at, p.seo_title, p.seo_description, p.focus_keyword, p.word_count, p.reading_minutes,
                (SELECT COUNT(*) FROM blog_post_tags pt JOIN blog_tags t ON t.id = pt.tag_id WHERE pt.post_id = p.id AND t.slug IN (${tagSlugs.length ? tagSlugs.map(() => "?").join(",") : "NULL"})) * 2 + (p.category = ?) AS score
         FROM blog_posts p
         WHERE p.id <> ? AND (p.status = 'published' OR (p.status = 'scheduled' AND p.scheduled_at <= ?))
         ORDER BY score DESC, COALESCE(p.published_at, p.scheduled_at) DESC LIMIT ?`,
        [...tagSlugs, post.category, post.id, toSqlDate(visibleAt), limit],
      );
      const posts = rows.map((r) => { const { body_md: _a, body_html: _b, ...rest } = mapBlog(r); return rest; });
      await attachTags(posts);
      return posts;
    },
    async listBlogTags(visibleAt) {
      const rows = await q<RowDataPacket[]>(
        `SELECT t.slug, t.name, COUNT(*) AS n FROM blog_tags t JOIN blog_post_tags pt ON pt.tag_id = t.id JOIN blog_posts p ON p.id = pt.post_id
         WHERE (p.status = 'published' OR (p.status = 'scheduled' AND p.scheduled_at <= ?)) GROUP BY t.id, t.slug, t.name ORDER BY n DESC, t.name LIMIT 60`,
        [toSqlDate(visibleAt)],
      );
      return rows.map((r) => ({ slug: r.slug, name: r.name, count: Number(r.n) }));
    },
    async addBlogRevision(postId, snapshot, adminId, keep) {
      await exec(`INSERT INTO blog_post_revisions (post_id, snapshot, admin_id) VALUES (?, ?, ?)`, [postId, JSON.stringify(snapshot), adminId]);
      // TiDB rejects a bound LIMIT inside a subquery: inline the (integer, clamped) count instead.
      const n = Math.min(500, Math.max(1, Math.trunc(Number(keep)) || 1));
      await exec(`DELETE FROM blog_post_revisions WHERE post_id = ? AND id NOT IN (SELECT id FROM (SELECT id FROM blog_post_revisions WHERE post_id = ? ORDER BY id DESC LIMIT ${n}) AS keep_rows)`, [postId, postId]);
    },
    async listBlogRevisions(postId) {
      const rows = await q<RowDataPacket[]>(
        `SELECT r.*, TRIM(CONCAT(COALESCE(a.first_name,''),' ',COALESCE(a.last_name,''))) AS admin_name FROM blog_post_revisions r LEFT JOIN admins a ON a.id = r.admin_id WHERE r.post_id = ? ORDER BY r.id DESC LIMIT 50`,
        [postId],
      );
      return rows.map((r) => ({ id: Number(r.id), post_id: Number(r.post_id), snapshot: json(r.snapshot, {}), admin_id: r.admin_id == null ? null : Number(r.admin_id), admin_name: r.admin_name || null, created_at: toIso(r.created_at)! }));
    },
    async getBlogRevision(id) {
      const rows = await q<RowDataPacket[]>(`SELECT r.*, NULL AS admin_name FROM blog_post_revisions r WHERE r.id = ? LIMIT 1`, [id]);
      const r = rows[0];
      return r ? { id: Number(r.id), post_id: Number(r.post_id), snapshot: json(r.snapshot, {}), admin_id: r.admin_id == null ? null : Number(r.admin_id), admin_name: null, created_at: toIso(r.created_at)! } : null;
    },
    async recordSlugChange(oldSlug, newSlug, postId) {
      if (oldSlug === newSlug) return;
      await exec(`DELETE FROM blog_slug_redirects WHERE old_slug = ?`, [newSlug]);
      await exec(`INSERT INTO blog_slug_redirects (old_slug, post_id) VALUES (?, ?) ON DUPLICATE KEY UPDATE post_id = VALUES(post_id)`, [oldSlug, postId]);
    },
    async getSlugRedirect(slug) {
      const rows = await q<RowDataPacket[]>(`SELECT post_id FROM blog_slug_redirects WHERE old_slug = ? LIMIT 1`, [slug]);
      return rows[0] ? Number(rows[0].post_id) : null;
    },
    async saveBlogPreview(p) {
      if (p.post_id) {
        const rows = await q<RowDataPacket[]>(`SELECT id FROM blog_previews WHERE post_id = ?`, [p.post_id]);
        if (rows[0]) {
          await exec(`UPDATE blog_previews SET payload = ?, created_by = ?, expires_at = ? WHERE id = ?`, [p.payload, p.created_by, toSqlDate(p.expires_at), rows[0].id]);
          return Number(rows[0].id);
        }
      }
      return (await exec(`INSERT INTO blog_previews (post_id, payload, created_by, expires_at) VALUES (?, ?, ?, ?)`, [p.post_id, p.payload, p.created_by, toSqlDate(p.expires_at)])).insertId;
    },
    async getBlogPreview(id) {
      const rows = await q<RowDataPacket[]>(`SELECT id, post_id, payload, expires_at FROM blog_previews WHERE id = ?`, [id]);
      const r = rows[0];
      return r ? { id: Number(r.id), post_id: r.post_id == null ? null : Number(r.post_id), payload: String(r.payload), expires_at: toIso(r.expires_at)! } : null;
    },
    async purgeBlogPreviews(nowIso) {
      return (await exec(`DELETE FROM blog_previews WHERE expires_at < ?`, [toSqlDate(nowIso)])).affectedRows;
    },
    async publishDueBlogPosts(nowIso) {
      return (await exec(`UPDATE blog_posts SET status = 'published', published_at = COALESCE(scheduled_at, ?) WHERE status = 'scheduled' AND scheduled_at <= ?`, [toSqlDate(nowIso), toSqlDate(nowIso)])).affectedRows;
    },
    async getMediaBySha(sha) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM media WHERE sha = ? LIMIT 1`, [sha]);
      return rows[0] ? mapMedia(rows[0]) : null;
    },
    async getMedia(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM media WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapMedia(rows[0]) : null;
    },
    async createMedia(m, createdBy) {
      const r = await exec(`INSERT INTO media (sha, base_url, variants, og_url, width, height, bytes, alt, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, [m.sha, m.base_url, JSON.stringify(m.variants), m.og_url, m.width, m.height, m.bytes, m.alt, createdBy]);
      const rows = await q<RowDataPacket[]>(`SELECT * FROM media WHERE id = ?`, [r.insertId]);
      return mapMedia(rows[0]);
    },
    async listMedia(limit) {
      return (await q<RowDataPacket[]>(`SELECT * FROM media ORDER BY id DESC LIMIT ?`, [limit])).map(mapMedia);
    },
    async listCoupons() {
      return (await q<RowDataPacket[]>(`SELECT * FROM coupons ORDER BY active DESC, created_at DESC, id DESC`)).map(mapCoupon);
    },
    async getCoupon(id) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM coupons WHERE id = ? LIMIT 1`, [id]);
      return rows[0] ? mapCoupon(rows[0]) : null;
    },
    async getCouponByCode(code) {
      const rows = await q<RowDataPacket[]>(`SELECT * FROM coupons WHERE code = ? LIMIT 1`, [code]);
      return rows[0] ? mapCoupon(rows[0]) : null;
    },
    async createCoupon(c) {
      return (
        await exec(
          `INSERT INTO coupons (code, description, discount_type, discount_value, applies_to, product_skus, starts_at, expires_at, max_uses, once_per_customer, min_purchase_cents, active) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [c.code, c.description, c.discount_type, c.discount_value, c.applies_to, JSON.stringify(c.product_skus), toSqlDate(c.starts_at), toSqlDate(c.expires_at), c.max_uses, c.once_per_customer ? 1 : 0, c.min_purchase_cents, c.active ? 1 : 0],
        )
      ).insertId;
    },
    async updateCoupon(id, c) {
      const r = await exec(
        `UPDATE coupons SET code = ?, description = ?, discount_type = ?, discount_value = ?, applies_to = ?, product_skus = ?, starts_at = ?, expires_at = ?, max_uses = ?, once_per_customer = ?, min_purchase_cents = ?, active = ? WHERE id = ?`,
        [c.code, c.description, c.discount_type, c.discount_value, c.applies_to, JSON.stringify(c.product_skus), toSqlDate(c.starts_at), toSqlDate(c.expires_at), c.max_uses, c.once_per_customer ? 1 : 0, c.min_purchase_cents, c.active ? 1 : 0, id],
      );
      return r.affectedRows === 1;
    },
    async deleteCoupon(id) {
      if (!(await this.getCoupon(id))) return "not_found";
      if (await this.countCouponRedemptions(id)) return "in_use";
      await exec(`UPDATE orders SET coupon_id = NULL WHERE coupon_id = ?`, [id]);
      await exec(`DELETE FROM coupons WHERE id = ?`, [id]);
      return "ok";
    },
    async countCouponRedemptions(couponId, userId) {
      const rows = await q<RowDataPacket[]>(`SELECT COUNT(*) AS n FROM coupon_redemptions WHERE coupon_id = ?${userId ? " AND user_id = ?" : ""}`, userId ? [couponId, userId] : [couponId]);
      return Number(rows[0]?.n || 0);
    },
    async redeemCoupon(rd) {
      const conn = await pool.getConnection();
      try {
        await conn.beginTransaction();
        try {
          await conn.execute(`INSERT INTO coupon_redemptions (coupon_id, order_id, user_id, discount_cents) VALUES (?, ?, ?, ?)`, [rd.coupon_id, rd.order_id, rd.user_id, rd.discount_cents]);
        } catch (e: any) {
          await conn.rollback();
          if (e?.code === "ER_DUP_ENTRY") return false;
          throw e;
        }
        await conn.execute(`UPDATE coupons SET uses_count = uses_count + 1 WHERE id = ?`, [rd.coupon_id]);
        await conn.commit();
        return true;
      } catch (e) {
        await conn.rollback().catch(() => undefined);
        throw e;
      } finally {
        conn.release();
      }
    },
    async logEmail(e) {
      await exec(`INSERT INTO email_log (to_email, template, subject, provider_id, status, error) VALUES (?, ?, ?, ?, ?, ?)`, [e.to_email, e.template, e.subject.slice(0, 255), e.provider_id, e.status, e.error]);
    },
    async adminStats(monthStartIso, nowIso) {
      // One round trip: every counter as a scalar subquery.
      const rows = await q<RowDataPacket[]>(
        `SELECT
          (SELECT COALESCE(SUM(total_cents),0) FROM orders WHERE paid_at >= ? AND status IN ('paid','fulfilled','shipped')) AS revenue_month_cents,
          (SELECT COUNT(*) FROM orders WHERE paid_at >= ? AND status IN ('paid','fulfilled','shipped')) AS orders_paid_month,
          (SELECT COUNT(*) FROM orders WHERE status = 'paid' AND ship_street IS NOT NULL) AS orders_to_ship,
          (SELECT COUNT(*) FROM orders WHERE needs_invoice = 1 AND invoice_sent_at IS NULL AND status IN ('paid','fulfilled','shipped')) AS invoices_pending,
          (SELECT COUNT(*) FROM bookings WHERE status = 'confirmed' AND starts_at >= ?) AS upcoming_bookings,
          (SELECT COUNT(*) FROM leads WHERE status = 'confirmed') AS leads_confirmed,
          (SELECT COUNT(*) FROM leads WHERE created_at >= ?) AS leads_month,
          (SELECT COUNT(*) FROM contact_messages WHERE status = 'new') + (SELECT COUNT(*) FROM corporate_requests WHERE status = 'new') AS messages_new`,
        [toSqlDate(monthStartIso), toSqlDate(monthStartIso), toSqlDate(nowIso), toSqlDate(monthStartIso)],
      );
      const r = rows[0] || {};
      return {
        revenue_month_cents: Number(r.revenue_month_cents || 0),
        orders_paid_month: Number(r.orders_paid_month || 0),
        orders_to_ship: Number(r.orders_to_ship || 0),
        invoices_pending: Number(r.invoices_pending || 0),
        upcoming_bookings: Number(r.upcoming_bookings || 0),
        leads_confirmed: Number(r.leads_confirmed || 0),
        leads_month: Number(r.leads_month || 0),
        messages_new: Number(r.messages_new || 0),
      };
    },
  };
}

const ORDER_COLUMNS: Record<string, (v: any) => unknown> = {
  status: same,
  carrier: same,
  tracking_number: same,
  shipped_at: dt,
  invoice_sent_at: dt,
  stripe_session_id: same,
  stripe_payment_intent: same,
  stripe_subscription_id: same,
  payment_method: same,
  paid_at: dt,
  notes: same,
};

let repoOverride: Repo | null = null;
let sqlRepo: Repo | null = null;
/** Tests: run the whole API on an in-memory repo (api/testMemoryRepo.ts). */
export function __testSetRepo(repo: Repo | null): void {
  repoOverride = repo;
  settingsCache = null;
}
function repo(): Repo {
  if (repoOverride) return repoOverride;
  if (!sqlRepo) sqlRepo = createSqlRepo(createPool());
  return sqlRepo;
}

// ── Settings (30s cache per instance; never cached under Vitest) ──

const SETTING_DEFAULTS: AdminSettings = {
  meeting_url: "",
  admin_notify_email: "",
  whatsapp_number: "",
  contact_email: "",
  social_instagram: "",
  social_facebook: "",
  social_linkedin: "",
  social_youtube: "",
  social_tiktok: "",
  free_chapter_url: "",
  asset_pdf_url: "",
  asset_epub_url: "",
  asset_mobi_url: "",
  booking_min_notice_hours: "24",
  booking_max_days_ahead: "60",
};
export const SETTING_KEYS = Object.keys(SETTING_DEFAULTS) as SettingKey[];
let settingsCache: { at: number; values: AdminSettings } | null = null;

async function readSettings(): Promise<AdminSettings> {
  if (settingsCache && Date.now() - settingsCache.at < 30_000 && process.env.VITEST !== "true") return settingsCache.values;
  const stored = await repo().getSettings();
  const values = { ...SETTING_DEFAULTS };
  for (const k of SETTING_KEYS) if (stored[k] != null) values[k] = String(stored[k]);
  settingsCache = { at: Date.now(), values };
  return values;
}

function forgetSettings() {
  settingsCache = null;
}

const intSetting = (v: string, fallback: number) => (Number.isFinite(Number(v)) && v !== "" ? Math.max(0, Math.trunc(Number(v))) : fallback);

async function adminNotifyEmails(): Promise<string[]> {
  const s = await readSettings();
  const list = (s.admin_notify_email || "").split(",").map(normalizeEmail).filter(isValidEmail);
  if (list.length) return list;
  // No notification address configured: tell the active owners.
  return (await repo().listAdmins()).filter((a) => a.active && a.role === "owner").map((a) => a.email);
}

async function notifyAdmins(title: string, rows: Array<[string, string]>, linkPath?: string) {
  const r = repo();
  const t = tplAdminNotice({ title, rows, link: linkPath ? `${APP_URL}${linkPath}` : undefined });
  for (const to of await adminNotifyEmails()) await deliverEmail(r, { to, subject: t.subject, html: t.html, template: "admin_notice" });
}

// ─── 5. Payments gateway (Stripe Payment Element: PaymentIntents + subscriptions) ───

export type PaymentMethodKind = "card" | "oxxo";
export type CreatePaymentInput = {
  orderId: number;
  orderNumber: string;
  sku: string;
  email: string;
  name: string;
  description: string;
  amountCents: number;
  /** Subscriptions: coupon discount on the first invoice only (one-time Stripe coupon). */
  firstPeriodDiscountCents?: number;
  mode: "payment" | "subscription";
  /** OXXO only for books: a held consultation slot can't wait days for a cash voucher. */
  methods: PaymentMethodKind[];
};
/** Our handle on a Stripe payment: a PaymentIntent (one-time) or a Subscription (Coaching VIP). */
export type PaymentRef = { kind: "payment_intent"; id: string } | { kind: "subscription"; id: string };
export type PaymentInfo = {
  status: "paid" | "processing" | "requires_payment" | "canceled";
  payment_intent: string | null;
  subscription: string | null;
  payment_method: string | null;
};
export type WebhookEvent = { id: string; type: string; ref: PaymentRef | null; info: PaymentInfo | null };

export interface PaymentsApi {
  createPayment(input: CreatePaymentInput): Promise<{ ref: PaymentRef; clientSecret: string }>;
  retrievePayment(ref: PaymentRef): Promise<PaymentInfo>;
  /** Cancels an unpaid payment (expired slot hold). Never throws. */
  cancelPayment(ref: PaymentRef): Promise<void>;
  /** Verifies the webhook signature; throws when invalid. */
  parseWebhook(raw: Buffer, signature: string): WebhookEvent;
}

function stripeClient(): Stripe {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw Object.assign(new Error("payments not configured"), { status: 503, key: "errors.paymentsUnavailable" });
  return new Stripe(key);
}

/** Maps a PaymentIntent to our status. An OXXO voucher waiting to be paid in store counts as "processing". */
export function paymentInfoFromIntent(pi: { id: string; status: string; next_action?: { type?: string } | null; payment_method?: unknown }, subscription: string | null = null): PaymentInfo {
  const status: PaymentInfo["status"] =
    pi.status === "succeeded"
      ? "paid"
      : pi.status === "processing" || (pi.status === "requires_action" && pi.next_action?.type === "oxxo_display_details")
        ? "processing"
        : pi.status === "canceled"
          ? "canceled"
          : "requires_payment";
  const pm = pi.payment_method as { type?: string } | string | null | undefined;
  return { status, payment_intent: pi.id, subscription, payment_method: (pm && typeof pm === "object" ? pm.type : null) ?? null };
}

/** Coaching VIP needs a Stripe Product; one per SKU with a stable id (created once, reused). */
async function ensureStripeProduct(stripe: Stripe, sku: string, name: string): Promise<string> {
  const id = `sm_${sku}`;
  try {
    await stripe.products.retrieve(id);
  } catch {
    await stripe.products.create({ id, name, metadata: { sku } });
  }
  return id;
}

const stripePayments: PaymentsApi = {
  async createPayment(i) {
    const stripe = stripeClient();
    const metadata = { order_id: String(i.orderId), order_number: i.orderNumber, sku: i.sku };
    if (i.mode === "payment") {
      const pi = await stripe.paymentIntents.create({
        amount: i.amountCents,
        currency: "mxn",
        // Explicit list: the account's shared payment-method configuration is never touched.
        allowed_payment_method_types: i.methods,
        ...(i.methods.includes("oxxo") ? { payment_method_options: { oxxo: { expires_after_days: 3 } } } : {}),
        receipt_email: i.email,
        description: `${i.orderNumber} · ${i.description}`,
        statement_descriptor_suffix: "FINANZAS FELICES",
        metadata,
      });
      return { ref: { kind: "payment_intent", id: pi.id }, clientSecret: pi.client_secret! };
    }
    const customer = await stripe.customers.create({ email: i.email, name: i.name, metadata: { order_number: i.orderNumber } });
    const product = await ensureStripeProduct(stripe, i.sku, i.description);
    const firstPeriod = i.firstPeriodDiscountCents
      ? await stripe.coupons.create({ amount_off: i.firstPeriodDiscountCents, currency: "mxn", duration: "once", max_redemptions: 1, name: `Cupón ${i.orderNumber}`, metadata })
      : null;
    const sub = await stripe.subscriptions.create({
      ...(firstPeriod ? { discounts: [{ coupon: firstPeriod.id }] } : {}),
      customer: customer.id,
      items: [{ price_data: { currency: "mxn", product, unit_amount: i.amountCents, recurring: { interval: "month" } } }],
      payment_behavior: "default_incomplete",
      payment_settings: { payment_method_types: ["card"], save_default_payment_method: "on_subscription" },
      metadata,
      expand: ["latest_invoice.confirmation_secret"],
    });
    const invoice = sub.latest_invoice as Stripe.Invoice;
    const secret = invoice?.confirmation_secret?.client_secret;
    if (!secret) throw new Error("subscription without confirmation secret");
    return { ref: { kind: "subscription", id: sub.id }, clientSecret: secret };
  },
  async retrievePayment(ref) {
    const stripe = stripeClient();
    if (ref.kind === "payment_intent") return paymentInfoFromIntent(await stripe.paymentIntents.retrieve(ref.id, { expand: ["payment_method"] }));
    const sub = await stripe.subscriptions.retrieve(ref.id);
    const status: PaymentInfo["status"] = sub.status === "active" || sub.status === "trialing" ? "paid" : sub.status === "incomplete_expired" || sub.status === "canceled" ? "canceled" : "requires_payment";
    return { status, payment_intent: null, subscription: sub.id, payment_method: "card" };
  },
  async cancelPayment(ref) {
    try {
      const stripe = stripeClient();
      if (ref.kind === "payment_intent") await stripe.paymentIntents.cancel(ref.id);
      else await stripe.subscriptions.cancel(ref.id);
    } catch (e: any) {
      console.warn(`[stripe] cancel ${ref.id} skipped:`, e?.message ?? e);
    }
  },
  parseWebhook(raw, signature) {
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!secret) throw Object.assign(new Error("webhook secret missing"), { status: 503 });
    const event = stripeClient().webhooks.constructEvent(raw, signature, secret);
    const obj = event.data.object as any;
    if (obj?.object === "payment_intent") return { id: event.id, type: event.type, ref: { kind: "payment_intent", id: obj.id }, info: paymentInfoFromIntent(obj) };
    if (obj?.object === "subscription") {
      const paid = obj.status === "active" || obj.status === "trialing";
      return { id: event.id, type: event.type, ref: { kind: "subscription", id: obj.id }, info: { status: paid ? "paid" : obj.status === "canceled" || obj.status === "incomplete_expired" ? "canceled" : "requires_payment", payment_intent: null, subscription: obj.id, payment_method: "card" } };
    }
    if (obj?.object === "invoice") {
      const subId = obj.parent?.subscription_details?.subscription ?? obj.subscription ?? null;
      const sub = typeof subId === "string" ? subId : subId?.id ?? null;
      if (sub) return { id: event.id, type: event.type, ref: { kind: "subscription", id: sub }, info: { status: obj.status === "paid" ? "paid" : "requires_payment", payment_intent: null, subscription: sub, payment_method: "card" } };
    }
    return { id: event.id, type: event.type, ref: null, info: null };
  },
};

let paymentsOverride: PaymentsApi | null = null;
export function __testSetPayments(p: PaymentsApi | null): void {
  paymentsOverride = p;
}
function payments(): PaymentsApi {
  return paymentsOverride || stripePayments;
}

function orderPaymentRef(o: OrderRow): PaymentRef | null {
  if (o.stripe_subscription_id) return { kind: "subscription", id: o.stripe_subscription_id };
  if (o.stripe_payment_intent) return { kind: "payment_intent", id: o.stripe_payment_intent };
  return null;
}

// ─── Domain services ─────────────────────────────────────────────────────────

function toAuthUser(u: UserRow): AuthUser {
  return { id: u.id, email: u.email, first_name: u.first_name, last_name: u.last_name, phone: u.phone, role: "customer" };
}

function toAuthAdmin(a: AdminRow): AuthUser {
  return { id: a.id, email: a.email, first_name: a.first_name, last_name: a.last_name, phone: null, role: a.role };
}

function toAdminMember(a: AdminRow): AdminMember {
  return { id: a.id, email: a.email, first_name: a.first_name, last_name: a.last_name, role: a.role, active: a.active, last_login_at: a.last_login_at, created_at: a.created_at };
}

function toBookingDto(b: BookingRow): Booking {
  return {
    id: b.id,
    user_id: b.user_id,
    product_id: b.product_id,
    product_name: b.product_name,
    order_id: b.order_id,
    starts_at: b.starts_at,
    ends_at: b.ends_at,
    status: b.status,
    goal: b.goal,
    meeting_url: b.status === "confirmed" ? b.meeting_url : null,
    reschedule_count: b.reschedule_count,
    customer_name: b.customer_name,
    customer_email: b.customer_email,
    customer_phone: b.customer_phone,
    created_at: b.created_at,
  };
}

const DIGITAL_FORMATS: DownloadFormat[] = ["pdf", "epub", "mobi"];
const assetSetting: Record<DownloadFormat, SettingKey> = { pdf: "asset_pdf_url", epub: "asset_epub_url", mobi: "asset_mobi_url" };

async function orderToDto(o: OrderRow, items?: OrderItem[], booking?: BookingRow | null): Promise<Order> {
  const r = repo();
  const its = items ?? (await r.getOrderItems([o.id])).get(o.id) ?? [];
  const bk = booking === undefined ? (await r.listBookings({ order_id: o.id, limit: 1 }))[0] ?? null : booking;
  const products = await Promise.all(its.map((i) => r.getProductBySku(i.sku)));
  const paid = ["paid", "fulfilled", "shipped"].includes(o.status);
  // Products with an online book: read in "Mis libros" (no file downloads for those).
  const bookIds = paid ? await r.ebookIdsForProducts(products.filter((p): p is Product => Boolean(p)).map((p) => p.id)) : [];
  const books = (await Promise.all(bookIds.map((id) => r.getEbook(id)))).filter((e): e is EbookRow => Boolean(e?.active && e.file_path));
  const digital = products.some((p) => p?.includes_digital) && !books.length;
  const settings = await readSettings();
  return {
    id: o.id,
    order_number: o.order_number,
    kind: o.kind,
    status: o.status,
    currency: "MXN",
    subtotal_cents: o.subtotal_cents,
    discount_cents: o.discount_cents,
    coupon_code: o.coupon_code,
    shipping_cents: o.shipping_cents,
    total_cents: o.total_cents,
    contact_name: o.contact_name,
    contact_email: o.contact_email,
    contact_phone: o.contact_phone,
    shipping: o.shipping,
    carrier: o.carrier,
    tracking_number: o.tracking_number,
    shipped_at: o.shipped_at,
    needs_invoice: o.needs_invoice,
    invoice: o.invoice,
    invoice_sent_at: o.invoice_sent_at,
    payment_method: o.payment_method,
    paid_at: o.paid_at,
    notes: o.notes,
    items: its,
    booking: bk ? toBookingDto(bk) : null,
    downloads: digital && paid ? DIGITAL_FORMATS.map((format) => ({ format, available: Boolean(settings[assetSetting[format]]) })) : [],
    ebooks: books.map((b) => ({ slug: b.slug, title: b.title })),
    created_at: o.created_at,
  };
}

/** Coupon check for a signed-in customer (once-per-customer counts paid redemptions). */
async function evaluateCoupon(rawCode: unknown, product: Product, userId: number, now: Date): Promise<{ coupon: Coupon; preview: CouponPreview }> {
  const r = repo();
  const code = normalizeCouponCode(rawCode);
  if (!isValidCouponCode(code)) throw new HttpError(400, "errors.couponNotFound");
  const coupon = await r.getCouponByCode(code);
  const customerUses = coupon?.once_per_customer ? await r.countCouponRedemptions(coupon.id, userId) : 0;
  const out = priceWithCoupon({ coupon, product, now, customerUses });
  if (!out.ok) throw new HttpError(400, out.error);
  return { coupon: coupon!, preview: out.value };
}

async function availabilityFor(durationMin: number, fromDate: string, days: number, now: Date, excludeBookingId?: number): Promise<DaySlots[]> {
  const r = repo();
  const s = await readSettings();
  const fromIso = zonedToUtc(fromDate, "00:00").toISOString();
  const toIsoV = zonedToUtc(addDaysToDate(fromDate, days), "00:00").toISOString();
  const [rules, blocks, busy] = await Promise.all([r.getAvailabilityRules(), r.listBlocks(fromIso, toIsoV), r.listBusyRanges(fromIso, toIsoV, now.toISOString(), excludeBookingId)]);
  return computeSlots({
    rules,
    blocks,
    busy,
    fromDate,
    days,
    durationMin,
    now,
    minNoticeHours: intSetting(s.booking_min_notice_hours, 24),
    maxDaysAhead: intSetting(s.booking_max_days_ahead, 60),
  });
}

async function isSlotBookable(durationMin: number, startsAt: string, now: Date, excludeBookingId?: number): Promise<boolean> {
  const date = localDate(new Date(startsAt));
  const days = await availabilityFor(durationMin, date, 1, now, excludeBookingId);
  return days[0]?.slots.includes(new Date(startsAt).toISOString()) ?? false;
}

async function issueDownloadLinks(orderId: number): Promise<Array<{ format: DownloadFormat; url: string }>> {
  const r = repo();
  const s = await readSettings();
  const out: Array<{ format: DownloadFormat; url: string }> = [];
  for (const format of DIGITAL_FORMATS) {
    if (!s[assetSetting[format]]) continue;
    const token = randomToken(24);
    await r.createDownloadToken({ order_id: orderId, token_hash: sha256(token), asset_key: format, expires_at: new Date(Date.now() + DOWNLOAD_TTL_DAYS * 86400_000).toISOString(), max_downloads: DOWNLOAD_MAX });
    out.push({ format, url: `${APP_URL}/api/downloads/${token}` });
  }
  return out;
}

// ── Digital books: access + one-use sign-in links ──
export const LOGIN_LINK_DAYS = 30;

/** "Leer mi libro" in emails: a one-use link that signs the reader in and opens the book. */
export async function readerLink(userId: number, slug: string): Promise<string> {
  const token = randomToken(32);
  await repo().createLoginLink({ user_id: userId, token_hash: sha256(token), redirect: `/cuenta/libros/${slug}`, expires_at: new Date(Date.now() + LOGIN_LINK_DAYS * 86400_000).toISOString() });
  return `${APP_URL}/acceso/${token}`;
}

/** Unlocks the books tied to these products for the buyer (idempotent). */
export async function grantEbooksForOrder(orderId: number, userId: number, productIds: number[]): Promise<EbookRow[]> {
  const r = repo();
  const ids = await r.ebookIdsForProducts(productIds);
  const out: EbookRow[] = [];
  for (const id of ids) {
    const e = await r.getEbook(id);
    if (!e || !e.active || !e.file_path) continue;
    await r.grantEbookAccess({ ebook_id: id, user_id: userId, order_id: orderId, source: "purchase" });
    out.push(e);
  }
  return out;
}

export function ebookDto(e: EbookRow, readers = 0): Ebook {
  return { id: e.id, slug: e.slug, title: e.title, subtitle: e.subtitle, cover_url: e.cover_url, pages: e.pages, bytes: e.bytes, has_file: Boolean(e.file_path), allow_download: e.allow_download, active: e.active, product_ids: e.product_ids, readers, updated_at: e.updated_at };
}

/** Admin form → stored fields (the file is checked separately: it must really be in storage). */
export function validateEbook(raw: any): Valid<Omit<EbookWrite, "file_path" | "bytes"> & { product_ids: number[] }> {
  const title = clampText(raw?.title, 200);
  const slug = slugify(raw?.slug || title).slice(0, 120);
  if (!title || !slug) return { ok: false, error: "validation.titleRequired" };
  const cover = clampText(raw?.cover_url, 500) || null;
  if (cover && !/^https:\/\//.test(cover) && !(cover.startsWith("/") && !cover.startsWith("//"))) return { ok: false, error: "validation.url" };
  const ids = Array.isArray(raw?.product_ids) ? [...new Set(raw.product_ids.map(Number).filter((n: number) => Number.isInteger(n) && n > 0))] as number[] : [];
  const pages = Number(raw?.pages);
  return {
    ok: true,
    value: { title, slug, subtitle: clampText(raw?.subtitle, 300) || null, cover_url: cover, pages: Number.isInteger(pages) && pages > 0 && pages < 100_000 ? pages : null, allow_download: raw?.allow_download === true, active: raw?.active !== false, product_ids: ids },
  };
}

/**
 * Stable manage link for a booking: `<id>.<signature>` (HMAC with the server secret). The same link is
 * valid in every email and on the account page; it used to be re-minted (and the old ones killed) each
 * time a link was shown. Can't be guessed or forged; links sent before this format still work (hash lookup).
 */
export function manageToken(bookingId: number): string {
  return `${bookingId}.${crypto.createHmac("sha256", pepper()).update(`booking-manage:${bookingId}`).digest("base64url").slice(0, 32)}`;
}

/** Private blog preview link: `<previewId>.<signature>` (stable per post, so a shared link keeps working). */
export function blogPreviewToken(previewId: number): string {
  return `${previewId}.${crypto.createHmac("sha256", pepper()).update(`blog-preview:${previewId}`).digest("base64url").slice(0, 32)}`;
}
export function blogPreviewIdFromToken(token: string): number | null {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const expected = Buffer.from(blogPreviewToken(Number(m[1])).split(".")[1]);
  const given = Buffer.from(m[2]);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? Number(m[1]) : null;
}

/** Booking id from a signed manage token, or null if it isn't one / the signature is wrong. */
export function bookingIdFromManageToken(token: string): number | null {
  const m = /^(\d{1,12})\.([A-Za-z0-9_-]{32})$/.exec(token);
  if (!m) return null;
  const expected = Buffer.from(manageToken(Number(m[1])).split(".")[1]);
  const given = Buffer.from(m[2]);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given) ? Number(m[1]) : null;
}

async function freshManageUrl(bookingId: number): Promise<string> {
  return `${APP_URL}/reserva/${manageToken(bookingId)}`;
}

function bookingIcs(b: BookingRow, meetingUrl: string | null, method: "REQUEST" | "CANCEL" = "REQUEST"): EmailAttachment {
  return {
    filename: method === "CANCEL" ? "cancelacion.ics" : "invitacion.ics",
    contentType: `text/calendar; charset=utf-8; method=${method}`,
    content: buildIcs({
      uid: `booking-${b.id}`,
      startsAt: b.starts_at,
      endsAt: b.ends_at,
      title: `${b.product_name} con Silvia Mercado`,
      description: meetingUrl ? `Videollamada: ${meetingUrl}` : "Te enviaré el enlace de la videollamada antes de la sesión.",
      url: meetingUrl,
      method,
      sequence: b.reschedule_count,
    }),
  };
}

/**
 * Marks an order paid and runs fulfillment exactly once (webhook and the success page may race:
 * the atomic transition decides the winner).
 */
export async function finalizePaidOrder(orderId: number, info: PaymentInfo): Promise<OrderRow | null> {
  const r = repo();
  const order = await r.getOrder(orderId);
  if (!order) return null;
  if (info.status !== "paid") return order;
  // Nothing to ship (digital books, consultations): straight to "fulfilled" in the same atomic write,
  // so nobody ever sees a half-finished "paid" order while the emails go out.
  const patch = {
    status: (order.shipping ? "paid" : "fulfilled") as OrderStatus,
    paid_at: new Date().toISOString(),
    ...(info.payment_intent ? { stripe_payment_intent: info.payment_intent } : {}),
    ...(info.subscription ? { stripe_subscription_id: info.subscription } : {}),
    payment_method: info.payment_method,
  };
  let won = await r.transitionOrder(orderId, ["pending", "expired"], patch);
  // Money always wins: an order we cancelled while its payment was settling ("Cambiar algo", a lapsed hold)
  // is revived. Only orders that were never paid: a refunded / admin-cancelled paid order stays closed.
  if (!won && order.status === "cancelled" && !order.paid_at) won = await r.transitionOrder(orderId, ["cancelled"], patch);
  if (!won) return r.getOrder(orderId);
  // Uses are counted only now that the order is paid (one redemption per order, even if this runs twice).
  if (order.coupon_id) await r.redeemCoupon({ coupon_id: order.coupon_id, order_id: orderId, user_id: order.user_id, discount_cents: order.discount_cents }).catch((e) => console.error("[coupon] redeem failed:", e?.message ?? e));

  const settings = await readSettings();
  const meetingUrl = settings.meeting_url || null;
  let booking: BookingRow | null = (await r.listBookings({ order_id: orderId, limit: 1 }))[0] ?? null;
  let slotLost = false;
  if (booking && booking.status !== "confirmed") {
    // Paid after the hold lapsed: confirm only if nobody took the slot meanwhile (same lock as new bookings).
    if (await r.confirmBookingIfFree(booking.id, new Date().toISOString())) await r.updateBooking(booking.id, { meeting_url: meetingUrl, hold_expires_at: null });
    else {
      slotLost = true;
      await r.updateOrder(orderId, { notes: "Pago recibido, pero el horario ya estaba ocupado: reagendar con la clienta." });
      booking = null;
    }
  }
  const items = (await r.getOrderItems([orderId])).get(orderId) ?? [];
  const product = items[0] ? await r.getProductBySku(items[0].sku) : null;
  const paidOrder = (await r.getOrder(orderId))!;
  const freshBooking = booking ? await r.getBooking(booking.id) : null;
  const dto = await orderToDto(paidOrder, items, freshBooking);
  // Books read online (admin "Libros digitales") win; otherwise the legacy download links (Ajustes) still work.
  const itemProducts = (await Promise.all(items.map((i) => r.getProductBySku(i.sku)))).filter((x): x is Product => Boolean(x));
  const books = await grantEbooksForOrder(orderId, paidOrder.user_id, itemProducts.map((x) => x.id));
  const readLinks = await Promise.all(books.map(async (b) => ({ title: b.title, url: await readerLink(paidOrder.user_id, b.slug) })));
  const downloadLinks = product?.includes_digital && !books.length ? await issueDownloadLinks(orderId) : [];
  const manageUrl = freshBooking ? await freshManageUrl(freshBooking.id) : null;
  const t = tplOrderConfirmation({ order: dto, downloadLinks, readLinks, manageUrl, meetingUrl });
  await deliverEmail(r, {
    to: paidOrder.contact_email,
    subject: t.subject,
    html: t.html,
    template: "order_confirmation",
    attachments: freshBooking ? [bookingIcs(freshBooking, meetingUrl)] : undefined,
    replyTo: settings.contact_email || null,
  });
  await notifyAdmins(
    `Nueva compra ${paidOrder.order_number}`,
    [
      ["Cliente", `${paidOrder.contact_name} · ${paidOrder.contact_email}`],
      ["Teléfono", paidOrder.contact_phone || ""],
      ["Producto", items.map((i) => i.name).join(", ")],
      ["Total", formatMXN(paidOrder.total_cents)],
      ...(paidOrder.coupon_code ? ([["Cupón", `${paidOrder.coupon_code} (−${formatMXN(paidOrder.discount_cents)})`]] as Array<[string, string]>) : []),
      ...(paidOrder.payment_method === "coupon" ? ([["Pago", "Pedido gratis con cupón (sin cobro)"]] as Array<[string, string]>) : []),
      ...(freshBooking ? ([["Sesión", formatWhenEs(freshBooking.starts_at)]] as Array<[string, string]>) : []),
      ...(slotLost ? ([["⚠️ Horario", "El horario elegido se ocupó antes del pago. Contáctala para reagendar."]] as Array<[string, string]>) : []),
      ...(paidOrder.shipping ? ([["Envío", "Pendiente de enviar"]] as Array<[string, string]>) : []),
      ...(paidOrder.needs_invoice && paidOrder.invoice ? ([["Factura", `RFC ${paidOrder.invoice.rfc} · ${paidOrder.invoice.legal_name} · régimen ${paidOrder.invoice.tax_regime} · uso ${paidOrder.invoice.cfdi_use} · CP ${paidOrder.invoice.postal_code}`]] as Array<[string, string]>) : []),
    ],
    `/admin/pedidos/${orderId}`,
  );
  return r.getOrder(orderId);
}

async function expireOrder(orderId: number, status: "expired" | "cancelled" = "expired", notes?: string): Promise<void> {
  const r = repo();
  if (await r.transitionOrder(orderId, ["pending"], { status, ...(notes ? { notes } : {}) })) {
    for (const b of await r.listBookings({ order_id: orderId, statuses: ["pending_payment"] })) await r.updateBooking(b.id, { status: "expired" });
  }
}

/** Cron: release lapsed slot holds and cancel their unpaid PaymentIntents so a late attempt fails cleanly. */
export async function expireStaleHolds(now: Date): Promise<number> {
  const r = repo();
  const orderIds = await r.expireHolds(now.toISOString());
  for (const id of orderIds) {
    const o = await r.getOrder(id);
    if (!o || o.status !== "pending") continue;
    await expireOrder(id);
    const ref = orderPaymentRef(o);
    if (ref) await payments().cancelPayment(ref);
  }
  return orderIds.length;
}

/** Lead capture with double opt-in. Already-confirmed contacts get the chapter right away. */
async function captureLead(email: string, firstName: string | null, source: CapturableSource, ip: string | null): Promise<"pending" | "confirmed"> {
  const r = repo();
  const existing = await r.getLeadByEmail(email);
  if (existing && existing.status === "confirmed") {
    if (source === "free_chapter") await sendFreeChapter(existing);
    return "confirmed";
  }
  const token = randomToken(24);
  let lead: LeadRow;
  if (existing) {
    await r.updateLead(existing.id, { status: "pending", confirm_token_hash: sha256(token), first_name: firstName || existing.first_name, unsubscribed_at: null });
    lead = (await r.getLeadByEmail(email))!;
  } else {
    await r.createLead({ email, first_name: firstName, source, status: "pending", confirm_token_hash: sha256(token), unsubscribe_token: randomToken(16).slice(0, 32), confirmed_at: null, ip });
    lead = (await r.getLeadByEmail(email))!;
  }
  const t = tplLeadConfirm({ firstName: lead.first_name, confirmUrl: `${APP_URL}/api/leads/confirm?token=${token}`, source });
  await deliverEmail(r, { to: email, subject: t.subject, html: t.html, template: "lead_confirm" });
  return "pending";
}

async function sendFreeChapter(lead: LeadRow) {
  const s = await readSettings();
  const t = tplFreeChapter({ firstName: lead.first_name, chapterUrl: s.free_chapter_url || null, unsubscribeUrl: `${APP_URL}/api/leads/unsubscribe?token=${lead.unsubscribe_token}` });
  await deliverEmail(repo(), { to: lead.email, subject: t.subject, html: t.html, template: "free_chapter", replyTo: s.contact_email || null });
}

export async function runNurture(now: Date): Promise<number> {
  // Nurture emails link to the book and services; hold them until the site opens.
  if (comingSoonOn()) return 0;
  const r = repo();
  let sent = 0;
  for (let step = 0; step < NURTURE_STEPS.length; step++) {
    const gap = NURTURE_GAP_DAYS[step + 1];
    const leads = await r.listLeadsForNurture(step, new Date(now.getTime() - gap * 86400_000).toISOString(), 200);
    for (const lead of leads) {
      const t = tplNurture(step + 1, { firstName: lead.first_name, unsubscribeUrl: `${APP_URL}/api/leads/unsubscribe?token=${lead.unsubscribe_token}` });
      const out = await deliverEmail(r, { to: lead.email, subject: t.subject, html: t.html, template: `nurture_${step + 1}` });
      if (out.ok) {
        await r.updateLead(lead.id, { nurture_step: step + 1, nurture_last_at: now.toISOString() });
        sent++;
      }
    }
  }
  return sent;
}

export async function runBookingReminders(now: Date): Promise<number> {
  const r = repo();
  const s = await readSettings();
  const from = new Date(now.getTime() + 23 * 3600_000).toISOString();
  const to = new Date(now.getTime() + 25 * 3600_000).toISOString();
  let sent = 0;
  for (const b of await r.listBookings({ from, to, statuses: ["confirmed"] })) {
    if (b.reminder_sent_at) continue;
    const meetingUrl = b.meeting_url || s.meeting_url || null;
    const t = tplBookingChange({ kind: "reminder", booking: toBookingDto(b), manageUrl: await freshManageUrl(b.id), meetingUrl });
    const out = await deliverEmail(r, { to: b.customer_email, subject: t.subject, html: t.html, template: "booking_reminder" });
    if (out.ok) {
      await r.updateBooking(b.id, { reminder_sent_at: now.toISOString() });
      sent++;
    }
  }
  return sent;
}

// ─── SEO: server-rendered blog pages + sitemap (mirrors client/seo/pages.ts; parity tested) ───

const SEO_SITE = "https://silviamercadofinanzas.com";
const SEO_NAME = "Silvia Mercado · Finanzas Felices";
const SEO_DEFAULT_IMAGE = "/images/og-silvia-mercado.jpg";

/** Public, prerendered pages: [path, priority, changefreq, share image]. Must match SEO_PAGES (tested). */
export const SEO_SITEMAP: Array<[string, number, "weekly" | "monthly" | "yearly", string]> = [
  ["/", 1, "weekly", "/images/og-silvia-mercado.jpg"],
  ["/sobre-mi", 0.8, "monthly", "/images/og-sobre-mi.jpg"],
  ["/libro", 0.9, "weekly", "/images/og-libro.jpg"],
  ["/servicios", 0.9, "weekly", "/images/og-servicios.jpg"],
  ["/agendar", 0.8, "weekly", "/images/og-servicios.jpg"],
  ["/empresas", 0.8, "monthly", "/images/og-empresas.jpg"],
  ["/blog", 0.7, "weekly", "/images/og-silvia-mercado.jpg"],
  ["/contacto", 0.6, "yearly", "/images/og-silvia-mercado.jpg"],
  ["/capitulo-gratis", 0.8, "monthly", "/images/og-capitulo.jpg"],
  ["/aviso-de-privacidad", 0.2, "yearly", "/images/og-silvia-mercado.jpg"],
  ["/terminos", 0.2, "yearly", "/images/og-silvia-mercado.jpg"],
  ["/reembolsos", 0.2, "yearly", "/images/og-silvia-mercado.jpg"],
];

export const BLOG_CATEGORY_LABELS: Record<BlogCategory, string> = { ahorro: "Ahorro", inversion: "Inversión", deudas: "Deudas", retiro: "Retiro", habitos: "Hábitos" };

const seoAbs = (p: string) => (/^https?:\/\//i.test(p) ? p : `${SEO_SITE}${p.startsWith("/") ? p : `/${p}`}`);
export const seoSafeJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** Same escape-first Markdown subset as client/lib/markdown.ts (output parity is tested). */
export function renderMarkdownServer(md: string): string {
  const esc = (x: string) => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const inline = (text: string) => {
    let out = esc(text);
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/(^|[^*])\*([^*]+)\*/g, "$1<em>$2</em>");
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, href: string) => {
      const ok = /^https:\/\//.test(href) || /^\/(?!\/)/.test(href);
      if (!ok) return label;
      const ext = href.startsWith("https://");
      return `<a href="${href}"${ext ? ' target="_blank" rel="noopener noreferrer"' : ""}>${label}</a>`;
    });
    return out;
  };
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let list: "ul" | "ol" | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) html.push(`<p>${inline(para.join(" "))}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) html.push(`</${list}>`);
    list = null;
  };
  for (const raw of lines) {
    const line = raw.trim();
    let m: RegExpExecArray | null;
    if (!line) {
      flushPara();
      closeList();
    } else if ((m = /^(#{2,3})\s+(.*)$/.exec(line))) {
      flushPara();
      closeList();
      html.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`);
    } else if (/^(-{3,}|\*{3,})$/.test(line)) {
      flushPara();
      closeList();
      html.push("<hr />");
    } else if ((m = /^>\s?(.*)$/.exec(line))) {
      flushPara();
      closeList();
      html.push(`<blockquote>${inline(m[1])}</blockquote>`);
    } else if ((m = /^[-*]\s+(.*)$/.exec(line))) {
      flushPara();
      if (list !== "ul") (closeList(), html.push("<ul>"), (list = "ul"));
      html.push(`<li>${inline(m[1])}</li>`);
    } else if ((m = /^\d+[.)]\s+(.*)$/.exec(line))) {
      flushPara();
      if (list !== "ol") (closeList(), html.push("<ol>"), (list = "ol"));
      html.push(`<li>${inline(m[1])}</li>`);
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara();
  closeList();
  return html.join("\n");
}

type SeoHead = { title: string; description: string; path: string; image?: string; imageAlt?: string; imageWidth?: number; imageHeight?: number; ogType?: "website" | "article"; published?: string | null; modified?: string | null; noIndex?: boolean; jsonLd?: object; tags?: string[]; section?: string; prev?: string | null; next?: string | null };

/** <head> tags for server-rendered pages (same shape and data-seo marker as the prerendered ones). */
export function seoHeadHtml(h: SeoHead): string {
  const a = (v: string) => escapeHtml(v);
  if (h.noIndex) return [`<title data-seo>${a(h.title)}</title>`, `<meta name="robots" content="noindex, nofollow" data-seo />`].join("\n    ");
  const url = h.path === "/" ? `${SEO_SITE}/` : `${SEO_SITE}${h.path}`;
  const img = seoAbs(h.image || SEO_DEFAULT_IMAGE);
  const alt = h.imageAlt || h.title;
  const tags = [
    `<title data-seo>${a(h.title)}</title>`,
    `<meta name="description" content="${a(h.description)}" data-seo />`,
    `<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1" data-seo />`,
    `<meta name="author" content="Silvia Mercado" data-seo />`,
    `<link rel="canonical" href="${a(url)}" data-seo />`,
    `<link rel="alternate" hreflang="es-MX" href="${a(url)}" data-seo />`,
    `<link rel="alternate" hreflang="x-default" href="${a(url)}" data-seo />`,
    `<meta property="og:site_name" content="${a(SEO_NAME)}" data-seo />`,
    `<meta property="og:locale" content="es_MX" data-seo />`,
    `<meta property="og:type" content="${h.ogType || "website"}" data-seo />`,
    `<meta property="og:title" content="${a(h.title)}" data-seo />`,
    `<meta property="og:description" content="${a(h.description)}" data-seo />`,
    `<meta property="og:url" content="${a(url)}" data-seo />`,
    `<meta property="og:image" content="${a(img)}" data-seo />`,
    `<meta property="og:image:secure_url" content="${a(img)}" data-seo />`,
    // Sizes let WhatsApp / Facebook show the large card on the first share (no re-scrape needed).
    ...(h.imageWidth && h.imageHeight ? [`<meta property="og:image:width" content="${h.imageWidth}" data-seo />`, `<meta property="og:image:height" content="${h.imageHeight}" data-seo />`] : !h.image ? [`<meta property="og:image:width" content="1200" data-seo />`, `<meta property="og:image:height" content="630" data-seo />`] : []),
    `<meta property="og:image:alt" content="${a(alt)}" data-seo />`,
    ...(h.published ? [`<meta property="article:published_time" content="${a(h.published)}" data-seo />`] : []),
    ...(h.modified ? [`<meta property="article:modified_time" content="${a(h.modified)}" data-seo />`] : []),
    ...(h.ogType === "article" ? [`<meta property="article:author" content="${SEO_SITE}/sobre-mi" data-seo />`] : []),
    `<meta name="twitter:card" content="summary_large_image" data-seo />`,
    `<meta name="twitter:title" content="${a(h.title)}" data-seo />`,
    `<meta name="twitter:description" content="${a(h.description)}" data-seo />`,
    `<meta name="twitter:image" content="${a(img)}" data-seo />`,
    ...(h.section ? [`<meta property="article:section" content="${a(h.section)}" data-seo />`] : []),
    ...(h.tags ?? []).map((t) => `<meta property="article:tag" content="${a(t)}" data-seo />`),
    ...(h.prev ? [`<link rel="prev" href="${a(seoAbs(h.prev))}" data-seo />`] : []),
    ...(h.next ? [`<link rel="next" href="${a(seoAbs(h.next))}" data-seo />`] : []),
    `<meta name="twitter:image:alt" content="${a(alt)}" data-seo />`,
    ...(h.jsonLd ? [`<script type="application/ld+json" data-seo>${seoSafeJson(h.jsonLd)}</script>`] : []),
  ];
  return tags.join("\n    ");
}

/** Article + breadcrumb JSON-LD (the API is the single source: crawler HTML and the live app both use it). */
export function blogPostJsonLd(post: BlogPost): object {
  const url = `${SEO_SITE}/blog/${post.slug}`;
  const faq = faqFromHtml(post.body_html);
  const image = post.cover
    ? { "@type": "ImageObject", url: post.cover.og_url ?? post.cover.src, width: post.cover.og_url ? 1200 : post.cover.width, height: post.cover.og_url ? 630 : post.cover.height, caption: post.cover.alt ?? post.cover_alt ?? post.title }
    : seoAbs(post.cover_url || SEO_DEFAULT_IMAGE);
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${url}#article`,
        headline: post.title.slice(0, 110),
        description: post.seo_description || post.excerpt,
        image,
        datePublished: post.published_at,
        dateModified: post.updated_at,
        inLanguage: "es-MX",
        articleSection: BLOG_CATEGORY_LABELS[post.category],
        ...(post.tags.length ? { keywords: post.tags.map((t) => t.name).join(", ") } : {}),
        wordCount: post.word_count,
        timeRequired: `PT${post.reading_minutes}M`,
        mainEntityOfPage: { "@type": "WebPage", "@id": url },
        author: { "@type": "Person", "@id": `${SEO_SITE}/#silvia`, name: "Silvia Mercado", url: `${SEO_SITE}/sobre-mi`, jobTitle: "Coach financiera certificada" },
        publisher: { "@id": `${SEO_SITE}/#negocio` },
        isPartOf: { "@id": `${SEO_SITE}/blog#blog` },
      },
      ...(faq.length
        ? [{ "@type": "FAQPage", "@id": `${url}#faq`, mainEntity: faq.map((x) => ({ "@type": "Question", name: x.q.slice(0, 300), acceptedAnswer: { "@type": "Answer", text: x.a.slice(0, 2000) } })) }]
        : []),
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Inicio", item: `${SEO_SITE}/` },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${SEO_SITE}/blog` },
          { "@type": "ListItem", position: 3, name: BLOG_CATEGORY_LABELS[post.category], item: `${SEO_SITE}/blog?categoria=${post.category}` },
          { "@type": "ListItem", position: 4, name: post.title, item: url },
        ],
      },
    ],
  };
}

/** Everything the <head> of an article needs (served to the app too, so both always match). */
export function blogPostSeo(post: BlogPost) {
  return {
    title: `${post.seo_title || post.title} · Silvia Mercado`,
    description: post.seo_description || post.excerpt,
    image: post.cover?.og_url ?? post.cover?.src ?? post.cover_url ?? null,
    image_alt: post.cover?.alt ?? post.cover_alt ?? post.title,
    json_ld: blogPostJsonLd(post),
  };
}

const SEO_NAV = `<header><nav aria-label="Principal"><a href="/">Inicio</a> · <a href="/sobre-mi">Sobre mí</a> · <a href="/libro">Libro</a> · <a href="/servicios">Servicios</a> · <a href="/empresas">Empresas</a> · <a href="/blog">Blog</a> · <a href="/contacto">Contacto</a></nav></header>`;
const SEO_FOOTER = `<footer><a href="/capitulo-gratis">Capítulo gratis</a> · <a href="/agendar">Agendar consulta</a> · <a href="/aviso-de-privacidad">Aviso de privacidad</a> · <a href="/terminos">Términos</a></footer>`;

let shellCache: string | null = null;
/** Tests point this at a fixture; production reads dist/shell.html (bundled via vercel.json includeFiles). */
export function __testSetShell(html: string | null): void {
  shellCache = html;
}
function shellHtml(): string {
  if (shellCache) return shellCache;
  for (const file of [path.join(process.cwd(), "dist", "shell.html"), path.join(process.cwd(), "shell.html")]) {
    try {
      shellCache = fs.readFileSync(file, "utf8");
      return shellCache;
    } catch {
      /* next */
    }
  }
  // Degraded but valid page (crawlers still get head + content) if the template wasn't bundled.
  return `<!doctype html>\n<html lang="es-MX">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <!--seo:start--><!--seo:end-->\n  </head>\n  <body>\n    <div id="root"><!--app-html--></div>\n  </body>\n</html>`;
}

export function renderSeoPage(head: string, body: string): string {
  return shellHtml().replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, head).replace("<!--app-html-->", body);
}

// ── Automatic rebuild when data that lives in the prerendered pages changes (prices, testimonials, contact) ──
const rebuildRequests: string[] = [];
export function __testGetRebuilds(): string[] {
  return [...rebuildRequests];
}
let lastRebuildAt = 0;
async function requestRebuild(reason: string): Promise<void> {
  const hook = process.env.VERCEL_DEPLOY_HOOK_URL;
  if (notifySandbox() || !hook) {
    rebuildRequests.push(reason);
    return;
  }
  // One rebuild per minute per instance is plenty (Vercel queues the rest).
  if (Date.now() - lastRebuildAt < 60_000) return;
  lastRebuildAt = Date.now();
  try {
    await fetch(hook, { method: "POST", signal: AbortSignal.timeout(4000) });
  } catch (e: any) {
    console.warn("[seo] deploy hook failed:", e?.message ?? e);
  }
}


// ── "Próximamente" lock (COMING_SOON=true). Inline twin of shared/comingSoon.ts (the edge middleware's copy);
//    api/comingSoon.test.ts keeps them identical. Static pages are locked by middleware.ts; this guards the API,
//    the server-rendered blog/sitemap, and serves the teaser page with a 503 (temporary for search engines). ──
const PREVIEW_COOKIE = "sm_preview";
const PREVIEW_DAYS = 30;

export function comingSoonOn(): boolean {
  return /^(1|true|on|yes)$/i.test(String(process.env.COMING_SOON || "").trim());
}

export function isComingSoonAllowed(pathname: string): boolean {
  if (/^\/api\/(coming-soon\/|webhooks\/|cron\/|health$|leads\/(confirm|unsubscribe)$)/.test(pathname)) return true;
  if (/^\/(assets|images|fonts)\//.test(pathname)) return true;
  return /^\/(favicon[^/]*|apple-touch-icon\.png|icon-[^/]+\.png|site\.webmanifest|robots\.txt)$/.test(pathname);
}

function previewKey(): string | null {
  const pw = String(process.env.COMING_SOON_PASSWORD || "");
  return pw ? `sm-preview|${process.env.COMING_SOON_SECRET || process.env.JWT_SECRET || ""}|${pw}` : null;
}

export function signPreviewToken(now = Date.now()): string | null {
  const key = previewKey();
  if (!key) return null;
  const exp = Math.floor(now / 1000) + PREVIEW_DAYS * 86400;
  return `${exp}.${crypto.createHmac("sha256", key).update(`v1.${exp}`).digest("base64url")}`;
}

export function verifyPreviewToken(token: string | undefined, now = Date.now()): boolean {
  const key = previewKey();
  const m = key && token ? /^(\d{9,11})\.([A-Za-z0-9_-]{43})$/.exec(token) : null;
  if (!key || !m || Number(m[1]) * 1000 <= now) return false;
  const expected = Buffer.from(crypto.createHmac("sha256", key).update(`v1.${m[1]}`).digest("base64url"));
  return crypto.timingSafeEqual(expected, Buffer.from(m[2]));
}

/** Constant-time password check (hash first so lengths never leak). */
function previewPasswordOk(given: unknown): boolean {
  const pw = String(process.env.COMING_SOON_PASSWORD || "");
  if (!pw || typeof given !== "string" || !given) return false;
  return crypto.timingSafeEqual(crypto.createHash("sha256").update(pw).digest(), crypto.createHash("sha256").update(given.trim()).digest());
}

let comingSoonPageCache: string | null = null;
export function __testSetComingSoonPage(html: string | null): void {
  comingSoonPageCache = html;
}
function comingSoonPageHtml(): string {
  if (comingSoonPageCache) return comingSoonPageCache;
  for (const file of [path.join(process.cwd(), "dist", "proximamente.html"), path.join(process.cwd(), "proximamente.html")]) {
    try {
      comingSoonPageCache = fs.readFileSync(file, "utf8");
      return comingSoonPageCache;
    } catch {
      /* next */
    }
  }
  // Build artifact missing: still a branded, valid 503 page.
  return `<!doctype html><html lang="es-MX"><head><meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /><meta name="robots" content="noindex, nofollow" /><title>Próximamente · Silvia Mercado</title></head><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0b1530;color:#fff;font-family:Georgia,serif;text-align:center"><main><p style="letter-spacing:.3em;font-size:12px;color:#f9a8d4">SILVIA MERCADO</p><h1 style="font-size:48px;margin:8px 0">Próximamente</h1><p style="color:#cbd5e1;font-family:system-ui,sans-serif">Estoy preparando algo especial para tus finanzas.</p></main></body></html>`;
}

function sendComingSoonPage(res: Response) {
  res.status(503).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Retry-After": "86400", "X-Robots-Tag": "noindex, nofollow" }).send(comingSoonPageHtml());
}

function comingSoonGuard(req: Request, res: Response, next: NextFunction) {
  if (!comingSoonOn() || isComingSoonAllowed(req.path)) return next();
  if (verifyPreviewToken(parseCookies(req)[PREVIEW_COOKIE])) return next();
  if (req.path.startsWith("/api/")) {
    res.set({ "Retry-After": "86400", "X-Robots-Tag": "noindex" });
    return res.status(503).json({ error: "errors.comingSoon" });
  }
  sendComingSoonPage(res);
}


// ── Prerendered HTML served by the function (dist/**/*.html bundled via vercel.json includeFiles) ──
const PRIVATE_PAGE = /^\/(cuenta|admin|entrar|gracias|reserva|confirmacion|vista-previa|acceso)(\/.*)?$|^\/libro\/comprar$/;
const PAGE_CACHE = "public, max-age=0, s-maxage=600, stale-while-revalidate=86400";

export function pageFileFor(pathname: string): { name: string; status: number; cache: string; noindex: boolean } {
  const p = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (p === "/") return { name: "index.html", status: 200, cache: PAGE_CACHE, noindex: false };
  if (PRIVATE_PAGE.test(p)) return { name: "app.html", status: 200, cache: "no-cache, no-store, must-revalidate", noindex: true };
  if (SEO_SITEMAP.some(([path]) => path === p && path !== "/blog")) return { name: `${p.slice(1)}/index.html`, status: 200, cache: PAGE_CACHE, noindex: false };
  return { name: "404.html", status: 404, cache: "public, max-age=0, s-maxage=600", noindex: true };
}

const distHtmlCache = new Map<string, string>();
export function __testSetDistHtml(name: string, html: string | null): void {
  if (html === null) distHtmlCache.delete(name);
  else distHtmlCache.set(name, html);
}
function readDistHtml(name: string): string | null {
  const hit = distHtmlCache.get(name);
  if (hit) return hit;
  try {
    const html = fs.readFileSync(path.join(process.cwd(), "dist", name), "utf8");
    distHtmlCache.set(name, html);
    return html;
  } catch {
    return null;
  }
}


// ── Media: images uploaded from the editor, optimized once, stored in Vercel Blob ──
export type BlobStore = { put(pathname: string, body: Buffer, contentType: string): Promise<string> };
let blobOverride: BlobStore | null = null;
export function __testSetBlobStore(store: BlobStore | null): void {
  blobOverride = store;
}
function blobStore(): BlobStore {
  if (blobOverride) return blobOverride;
  const token = String(process.env.BLOB_READ_WRITE_TOKEN || "").trim();
  // `vercel env pull` writes sensitive values as a placeholder: treat that as "not configured".
  if (!token || token.includes("SENSITIVE")) throw new HttpError(503, "errors.storageUnavailable");
  return {
    async put(pathname, body, contentType) {
      const r = await blobPut(pathname, body, { access: "public", contentType, addRandomSuffix: false, cacheControlMaxAge: 31_536_000, token });
      return r.url;
    },
  };
}

// ── Digital book files: PRIVATE Blob storage, read back only in small byte ranges ──
export const EBOOK_MAX_BYTES = 200 * 1024 * 1024;
export const EBOOK_CHUNK = 1024 * 1024; // pdf.js asks for 1 MB ranges; responses stay far below Vercel's body limit
export const EBOOK_MAX_DEVICES = 3;
export type EbookStore = {
  /** How the admin's browser uploads: straight to Blob (client token) or, in tests, to our API. */
  /** "private": a private Blob store (EBOOKS_BLOB_READ_WRITE_TOKEN); "public": the media store, unguessable path. */
  access: "private" | "public";
  uploadTicket(pathname: string): Promise<{ mode: "blob"; token: string } | { mode: "direct" }>;
  putDirect(pathname: string, body: Buffer): Promise<void>;
  size(pathname: string): Promise<number | null>;
  /** Inclusive byte range. */
  readRange(pathname: string, start: number, end: number): Promise<Buffer>;
};
let ebookOverride: EbookStore | null = null;
export function __testSetEbookStore(store: EbookStore | null): void {
  ebookOverride = store;
}
const usableToken = (v: string | undefined) => {
  const t = String(v || "").trim();
  return t && !t.includes("SENSITIVE") ? t : null;
};
function ebookStore(): EbookStore {
  if (ebookOverride) return ebookOverride;
  // Best: a dedicated PRIVATE store (files can't be opened by URL at all). Fallback: the public media store,
  // with a 32-character random path that never leaves the server.
  // EBOOKS_… or the Vercel integration's name for a store connected with the "BLOB_SECRET" prefix.
  const privateToken = usableToken(process.env.EBOOKS_BLOB_READ_WRITE_TOKEN) ?? usableToken(process.env.BLOB_SECRET_READ_WRITE_TOKEN);
  const token = privateToken ?? usableToken(process.env.BLOB_READ_WRITE_TOKEN);
  if (!token) throw new HttpError(503, "errors.storageUnavailable");
  const access = privateToken ? "private" : "public";
  return {
    access,
    async uploadTicket(pathname) {
      const clientToken = await generateClientTokenFromReadWriteToken({ token, pathname, allowedContentTypes: ["application/pdf"], maximumSizeInBytes: EBOOK_MAX_BYTES, addRandomSuffix: false, allowOverwrite: false, validUntil: Date.now() + 60 * 60_000 });
      return { mode: "blob", token: clientToken };
    },
    async putDirect() {
      throw new HttpError(400, "errors.uploadMode");
    },
    async size(pathname) {
      try {
        return (await blobHead(pathname, { token })).size;
      } catch {
        return null;
      }
    },
    async readRange(pathname, start, end) {
      const r = await blobGet(pathname, { access, token, useCache: false, headers: { Range: `bytes=${start}-${end}` } });
      if (!r || !r.stream) throw new HttpError(404, "errors.notFound");
      const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
      // A store that ignores Range would send everything: cut it to what was asked.
      return buf.length > end - start + 1 ? buf.subarray(start, end + 1) : buf;
    },
  };
}

export const MEDIA_WIDTHS = [640, 1200, 1920];
export const MEDIA_MAX_BYTES = 4 * 1024 * 1024; // Vercel functions accept ~4.5 MB bodies; the editor downsizes first

/**
 * Decode with sharp (the real format decides, not the declared type), auto-rotate, strip EXIF/GPS,
 * WebP at 640/1200/1920 px (never upscaled) + a 1200×630 share crop. Content-addressed: the same
 * picture uploaded twice is stored once and never overwritten.
 */
export async function processImage(buf: Buffer, alt: string | null, adminId: number | null): Promise<MediaRow> {
  if (!buf.length || buf.length > MEDIA_MAX_BYTES) throw new HttpError(413, "errors.imageTooLarge");
  const sha = crypto.createHash("sha1").update(buf).digest("hex");
  const r = repo();
  const existing = await r.getMediaBySha(sha);
  if (existing) return existing;
  let meta: sharp.Metadata;
  try {
    meta = await sharp(buf, { failOn: "error" }).metadata();
  } catch {
    throw new HttpError(415, "errors.imageType");
  }
  if (!["jpeg", "png", "webp", "avif", "heif"].includes(String(meta.format)) || !meta.width || !meta.height) throw new HttpError(415, "errors.imageType");
  if (meta.width * meta.height > 40_000_000) throw new HttpError(413, "errors.imageTooLarge");
  const oriented = meta.orientation && meta.orientation >= 5 ? { w: meta.height, h: meta.width } : { w: meta.width, h: meta.height };
  const widths = [...new Set(MEDIA_WIDTHS.filter((w) => w <= oriented.w).concat(oriented.w < MEDIA_WIDTHS[0] ? [oriented.w] : []))];
  const store = blobStore();
  const key = sha.slice(0, 20);
  const variants: Array<{ w: number; url: string }> = [];
  for (const w of widths) {
    const out = await sharp(buf).rotate().resize({ width: w, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
    variants.push({ w, url: await store.put(`blog/${key}-w${w}.webp`, out, "image/webp") });
  }
  const og = await sharp(buf).rotate().resize({ width: 1200, height: 630, fit: "cover", position: "attention" }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
  const ogUrl = await store.put(`blog/${key}-og.jpg`, og, "image/jpeg");
  return r.createMedia({ sha, base_url: variants.at(-1)!.url, variants, og_url: ogUrl, width: oriented.w, height: oriented.h, bytes: buf.length, alt: alt ? clampText(alt, 200) : null }, adminId);
}

export function mediaDto(m: MediaRow): MediaImage {
  const best = m.variants.find((v) => v.w >= 1200) ?? m.variants.at(-1)!;
  return { id: m.id, src: best.url, srcset: m.variants.map((v) => `${v.url} ${v.w}w`).join(", "), width: m.width, height: m.height, alt: m.alt, og_url: m.og_url };
}

/** Headings already carrying ids (saved HTML) → table of contents. */
function tocFromHtml(html: string): TocItem[] {
  return [...html.matchAll(/<h([23]) id="([^"]+)">([\s\S]*?)<\/h\1>/g)].map((m) => ({ id: m[2], text: htmlToText(m[3]), level: Number(m[1]) as 2 | 3 }));
}

/** Stored row → what the app and crawlers get (legacy markdown is rendered + sanitized on the fly). */
export async function blogPostDto(row: BlogPostRow): Promise<BlogPost> {
  const prepared = row.body_html != null ? { html: row.body_html, toc: tocFromHtml(row.body_html) } : preparePostHtml(renderMarkdownServer(row.body_md));
  const media = row.cover_media_id ? await repo().getMedia(row.cover_media_id) : null;
  const { body_editor: _editor, ...rest } = row; // internal notes never leave the admin
  return { ...rest, body_html: prepared.html, toc: prepared.toc, cover: media ? mediaDto(media) : null };
}

/** Admin view of a post: the public DTO + the editor copy (with internal notes). */
async function adminPostDto(row: BlogPostRow): Promise<BlogPost> {
  return { ...(await blogPostDto(row)), editor_html: row.body_editor ?? null };
}

export async function blogSummaryDto(row: BlogSummaryRow): Promise<BlogPostSummary> {
  const media = row.cover_media_id ? await repo().getMedia(row.cover_media_id) : null;
  return { ...row, cover: media ? mediaDto(media) : null };
}

export const isPostVisible = (p: { status: BlogStatus; scheduled_at: string | null }, now = new Date()) => p.status === "published" || (p.status === "scheduled" && Boolean(p.scheduled_at) && new Date(p.scheduled_at!).getTime() <= now.getTime());
// ─── 6. Express app ──────────────────────────────────────────────────────────

type AuthedRequest = Request & { user?: UserRow; admin?: AdminRow; actor?: Actor };

class HttpError extends Error {
  constructor(public status: number, public key: string) {
    super(key);
  }
}

function clientIp(req: Request): string | null {
  return String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim().slice(0, 64) || null;
}

function parseCookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    try {
      if (k) out[k] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      continue;
    }
  }
  return out;
}

function cookieSecure(): boolean {
  return process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
}

function setSessionCookie(res: Response, actor: Actor, token: string, expires: Date) {
  const parts = [`${COOKIE[actor]}=${encodeURIComponent(token)}`, "Path=/", "HttpOnly", "SameSite=Lax", `Expires=${expires.toUTCString()}`];
  if (cookieSecure()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

function clearSessionCookie(res: Response, actor: Actor) {
  const parts = [`${COOKIE[actor]}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (cookieSecure()) parts.push("Secure");
  res.append("Set-Cookie", parts.join("; "));
}

async function sessionUser(req: Request): Promise<UserRow | null> {
  const token = parseCookies(req)[COOKIE.customer];
  return token ? repo().getSessionUser(sha256(token), new Date().toISOString()) : null;
}

async function sessionAdmin(req: Request): Promise<AdminRow | null> {
  const token = parseCookies(req)[COOKIE.admin];
  return token ? repo().getSessionAdmin(sha256(token), new Date().toISOString()) : null;
}

/**
 * Staff role per admin area. Mirrors shared/adminAccess.ts (the client hides what the API refuses);
 * api/admins.test.ts checks both stay identical.
 */
export const ADMIN_ROUTE_ROLES = {
  dashboard: ["owner", "admin"],
  orders: ["owner", "admin"],
  prices: ["owner"],
  coupons: ["owner", "admin"],
  agenda: ["owner", "admin"],
  messages: ["owner", "admin"],
  leads: ["owner", "admin"],
  blog: ["owner", "admin", "content"],
  testimonials: ["owner", "admin", "content"],
  settings: ["owner"],
  team: ["owner"],
  books: ["owner", "admin"],
} as const satisfies Record<string, readonly AdminRole[]>;

/** 401 without a staff session, 403 when the role can't use this area. */
function requireAdmin(area: keyof typeof ADMIN_ROUTE_ROLES) {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const a = await sessionAdmin(req);
      if (!a) return res.status(401).json({ error: "errors.unauthorized" });
      if (!(ADMIN_ROUTE_ROLES[area] as readonly string[]).includes(a.role)) return res.status(403).json({ error: "errors.forbidden" });
      req.admin = a;
      req.actor = "admin";
      next();
    } catch (e) {
      next(e);
    }
  };
}

function requireAuth(actor: "customer") {
  return async (req: AuthedRequest, res: Response, next: NextFunction) => {
    try {
      const user = await sessionUser(req);
      if (!user) return res.status(401).json({ error: "errors.unauthorized" });
      req.user = user;
      req.actor = actor;
      next();
    } catch (e) {
      next(e);
    }
  };
}

/** Wrap async handlers so thrown HttpErrors become friendly JSON (never raw driver messages). */
const h =
  (fn: (req: AuthedRequest, res: Response) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    fn(req as AuthedRequest, res).catch(next);
  };

function noStore(_req: Request, res: Response, next: NextFunction) {
  res.set("Cache-Control", "no-store");
  next();
}

/** JSON-only writes: a cross-site <form> can't send application/json without a CORS preflight. */
function csrfGuard(req: Request, res: Response, next: NextFunction) {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(req.method)) return next();
  if (req.path.startsWith("/api/webhooks/")) return next();
  // Image uploads send raw bytes: still not a "simple" CORS type, so a cross-site page can't send them.
  if (req.path === "/api/admin/media" && /^image\//.test(String(req.headers["content-type"] || ""))) return next();
  if (req.path === "/api/admin/ebooks/upload" && String(req.headers["content-type"] || "").startsWith("application/pdf")) return next();
  if (!String(req.headers["content-type"] || "").includes("application/json")) return res.status(415).json({ error: "errors.jsonRequired" });
  next();
}

function makeLimiter(windowMin: number, max: number) {
  return rateLimit({
    windowMs: windowMin * 60_000,
    limit: max,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => process.env.VITEST === "true" || process.env.E2E === "1",
    message: { error: "errors.tooManyRequests" },
  });
}

const parseId = (raw: unknown): number => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n <= 0) throw new HttpError(400, "errors.invalidId");
  return n;
};

/** Honeypot: bots fill every field; humans never see `website`. */
const isBot = (body: any) => Boolean(String(body?.website || "").trim());

function monthStartIso(now: Date): string {
  const local = localDate(now);
  return zonedToUtc(`${local.slice(0, 8)}01`, "00:00").toISOString();
}

// ── Admin grids over HTTP: ?q=&sort=&dir=&page=&page_size=&<filter>=…  (format=csv → every matching row) ──
const GRID_PAGE_MAX = 100;
const GRID_CSV_MAX = 5000;

function gridQueryFrom(req: Request, entity: GridEntity, csv: boolean): GridQuery & { page: number } {
  const n = (v: unknown, d: number) => (Number.isFinite(Number(v)) && Number(v) >= 1 ? Math.trunc(Number(v)) : d);
  const pageSize = Math.min(n(req.query.page_size, 25), GRID_PAGE_MAX);
  const page = n(req.query.page, 1);
  const filters: Record<string, string> = {};
  for (const k of Object.keys(GRID[entity].filters)) if (typeof req.query[k] === "string") filters[k] = String(req.query[k]);
  return {
    q: typeof req.query.q === "string" ? req.query.q : "",
    filters,
    sort: typeof req.query.sort === "string" ? req.query.sort : "",
    dir: req.query.dir === "asc" ? "asc" : "desc",
    limit: csv ? GRID_CSV_MAX : pageSize,
    offset: csv ? 0 : (page - 1) * pageSize,
    now: new Date().toISOString(),
    page,
  };
}

type GridCsv<T> = Array<[header: string, value: (row: T) => unknown]>;

/** Shared handler: one page as JSON ({ rows, total, page, page_size, <legacyKey> }) or the filtered set as CSV. */
function gridHandler<T>(entity: GridEntity, opts: { legacyKey: string; toDto?: (rows: any[]) => Promise<T[]> | T[]; csv: GridCsv<T>; filename: string; forceCsv?: boolean }) {
  return h(async (req, res) => {
    const csv = opts.forceCsv || req.query.format === "csv";
    const query = gridQueryFrom(req, entity, csv);
    const { rows, total } = await repo().grid(entity, query);
    const dtos = opts.toDto ? await opts.toDto(rows) : (rows as T[]);
    if (csv) {
      const lines = [opts.csv.map(([hdr]) => csvCell(hdr)).join(","), ...dtos.map((r) => opts.csv.map(([, v]) => csvCell(v(r))).join(","))];
      res.set("Content-Type", "text/csv; charset=utf-8");
      res.set("Content-Disposition", `attachment; filename="${opts.filename}-${localDate(new Date())}.csv"`);
      return res.send(`﻿${lines.join("\n")}`);
    }
    res.json({ rows: dtos, total, page: query.page, page_size: query.limit, [opts.legacyKey]: dtos });
  });
}

const leadDto = ({ confirm_token_hash: _a, unsubscribe_token: _b, nurture_last_at: _c, unsubscribed_at: _d, ...l }: LeadRow) => l;
const money = (c: number | null | undefined) => (c == null ? "" : (c / 100).toFixed(2));

function csvCell(v: unknown): string {
  const s = String(v ?? "");
  // Neutralize spreadsheet formulas.
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function buildApp(): Express {
  const app = express();
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(cors({ origin: APP_URL, credentials: true }));
  app.use(
    express.json({
      limit: "1mb",
      // Stripe signs the exact raw bytes.
      verify: (req, _res, buf) => {
        if ((req as Request).url?.startsWith("/api/webhooks/stripe")) (req as any).rawBody = Buffer.from(buf);
      },
    }),
  );
  app.use(csrfGuard);
  app.use("/api", noStore);
  app.use(comingSoonGuard);

  const authLimiter = makeLimiter(15, 20);
  const formLimiter = makeLimiter(60, 30);
  // Guessing the preview password: 10 tries / 15 min per IP.
  const unlockLimiter = makeLimiter(15, 10);


  // ── "Próximamente" preview unlock ──
  app.get("/api/coming-soon/status", (req, res) => {
    res.json({ enabled: comingSoonOn(), unlocked: comingSoonOn() && verifyPreviewToken(parseCookies(req)[PREVIEW_COOKIE]) });
  });
  app.get("/api/coming-soon/page", (req, res) => {
    // Reached via the edge middleware's rewrite; an unlocked visitor who lands here goes home.
    if (!comingSoonOn()) return res.redirect(302, "/");
    sendComingSoonPage(res);
  });
  app.post("/api/coming-soon/unlock", unlockLimiter, (req, res) => {
    if (!comingSoonOn()) return res.json({ ok: true });
    if (!process.env.COMING_SOON_PASSWORD) throw new HttpError(503, "errors.previewNotConfigured");
    if (!previewPasswordOk(req.body?.password)) throw new HttpError(401, "errors.previewPassword");
    const token = signPreviewToken()!;
    const parts = [`${PREVIEW_COOKIE}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${PREVIEW_DAYS * 86400}`];
    if (cookieSecure()) parts.push("Secure");
    res.append("Set-Cookie", parts.join("; "));
    res.json({ ok: true });
  });
  app.post("/api/coming-soon/lock", (_req, res) => {
    const parts = [`${PREVIEW_COOKIE}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
    if (cookieSecure()) parts.push("Secure");
    res.append("Set-Cookie", parts.join("; "));
    res.json({ ok: true });
  });

  // ── Health + public content ──
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true, name: APP_NAME });
  });

  app.get(
    "/api/public/site",
    h(async (_req, res) => {
      const r = repo();
      const [products, testimonials, s] = await Promise.all([r.listProducts(), r.listTestimonials(true), readSettings()]);
      const settings: PublicSettings = {
        whatsapp_number: s.whatsapp_number.replace(/\D/g, ""),
        contact_email: s.contact_email,
        social_instagram: s.social_instagram,
        social_facebook: s.social_facebook,
        social_linkedin: s.social_linkedin,
        social_youtube: s.social_youtube,
        social_tiktok: s.social_tiktok,
      };
      res.set("Cache-Control", "public, max-age=60, s-maxage=300");
      res.json({ products: products.filter((p) => p.active), testimonials, settings });
    }),
  );

  // ── Blog (public) ──
  const BLOG_PAGE = 12;
  const blogCat = (v: unknown) => (String(v || "") in BLOG_CATEGORY_LABELS ? (String(v) as BlogCategory) : undefined);
  const blogTag = (v: unknown) => (typeof v === "string" && /^[a-z0-9-]{1,60}$/.test(v) ? v : undefined);
  const blogPage = (v: unknown) => Math.min(500, Math.max(1, Math.trunc(Number(v)) || 1));

  app.get(
    "/api/public/blog",
    h(async (req, res) => {
      const page = blogPage(req.query.page);
      const now = new Date().toISOString();
      const [{ rows, total }, tags] = await Promise.all([
        repo().listBlogPosts({ visibleAt: now, category: blogCat(req.query.category), tag: blogTag(req.query.tag), q: typeof req.query.q === "string" ? req.query.q : undefined, limit: BLOG_PAGE, offset: (page - 1) * BLOG_PAGE }),
        repo().listBlogTags(now),
      ]);
      res.set("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
      res.json({ posts: await Promise.all(rows.map(blogSummaryDto)), total, page, page_size: BLOG_PAGE, tags } satisfies BlogListResponse & { tags: unknown });
    }),
  );

  app.get(
    "/api/public/blog-preview/:token",
    h(async (req, res) => {
      res.set("Cache-Control", "no-store");
      res.set("X-Robots-Tag", "noindex, nofollow");
      const id = blogPreviewIdFromToken(String(req.params.token));
      const row = id ? await repo().getBlogPreview(id) : null;
      if (!row) throw new HttpError(404, "errors.notFound");
      if (Date.parse(row.expires_at) < Date.now()) throw new HttpError(410, "errors.previewExpired");
      res.json({ ...JSON.parse(row.payload), expires_at: row.expires_at } satisfies BlogPreviewResponse);
    }),
  );

  app.get(
    "/api/public/blog/:slug",
    h(async (req, res) => {
      const r = repo();
      const slug = String(req.params.slug);
      let row = await r.getBlogPostBySlug(slug);
      if (!row) {
        // Renamed post: tell the app where it lives now (the SSR page answers 301).
        const pid = await r.getSlugRedirect(slug);
        const moved = pid ? await r.getBlogPost(pid) : null;
        if (moved && isPostVisible(moved)) return res.json({ redirect: moved.slug });
      }
      if (!row || !isPostVisible(row)) throw new HttpError(404, "errors.notFound");
      const post = await blogPostDto(row);
      const related = await r.relatedBlogPosts(row, new Date().toISOString(), 3);
      res.set("Cache-Control", "public, max-age=0, s-maxage=60, stale-while-revalidate=600");
      res.json({ post, related: await Promise.all(related.map(blogSummaryDto)), seo: blogPostSeo(post) });
    }),
  );

  app.get(
    "/sitemap.xml",
    h(async (_req, res) => {
      const now = new Date().toISOString();
      const [{ rows: posts }, tags] = await Promise.all([repo().listBlogPosts({ visibleAt: now, limit: 5000 }), repo().listBlogTags(now)]);
      const newest = posts.reduce((m, p) => (p.updated_at > m ? p.updated_at : m), "");
      const img = (src: string, title: string) => `<image:image><image:loc>${escapeHtml(seoAbs(src))}</image:loc><image:title>${escapeHtml(title)}</image:title></image:image>`;
      const summaries = await Promise.all(posts.map(blogSummaryDto));
      const urls = [
        ...SEO_SITEMAP.map(([p, priority, freq, image]) => `<url><loc>${SEO_SITE}${p === "/" ? "/" : p}</loc>${p === "/blog" && newest ? `<lastmod>${newest.slice(0, 10)}</lastmod>` : ""}<changefreq>${freq}</changefreq><priority>${priority.toFixed(1)}</priority>${img(image, SEO_NAME)}</url>`),
        ...summaries.map((p) => `<url><loc>${SEO_SITE}/blog/${escapeHtml(p.slug)}</loc><lastmod>${(p.updated_at || p.published_at || "").slice(0, 10)}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority>${img(p.cover?.src ?? p.cover_url ?? SEO_DEFAULT_IMAGE, p.cover?.alt ?? p.cover_alt ?? p.title)}</url>`),
        ...tags.filter((t) => t.count >= 2).map((t) => `<url><loc>${SEO_SITE}/blog/tema/${escapeHtml(t.slug)}</loc><changefreq>weekly</changefreq><priority>0.4</priority></url>`),
      ];
      res.set("Content-Type", "application/xml; charset=utf-8");
      res.set("Cache-Control", "public, max-age=600, s-maxage=3600, stale-while-revalidate=86400");
      res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${urls.join("\n")}\n</urlset>\n`);
    }),
  );

  // ── Server-rendered blog (crawlers + link previews see the article; the SPA takes over in the browser) ──
  const htmlCache = (res: Response, ok: boolean) => res.set("Cache-Control", ok ? "public, max-age=0, s-maxage=300, stale-while-revalidate=86400" : "public, max-age=0, s-maxage=60");
  const longDate = (iso: string) => new Intl.DateTimeFormat("es-MX", { timeZone: TZ, dateStyle: "long" }).format(new Date(iso));
  const postCard = (p: BlogPostSummary) =>
    `<li><article><h2><a href="/blog/${escapeHtml(p.slug)}">${escapeHtml(p.title)}</a></h2><p>${escapeHtml(p.excerpt)}</p><p>${p.published_at ? `<time datetime="${escapeHtml(p.published_at)}">${escapeHtml(longDate(p.published_at))}</time> · ` : ""}${p.reading_minutes} min de lectura</p></article></li>`;

  /** /blog, /blog?categoria=…&pagina=…, /blog/tema/:tag — one renderer. */
  const renderBlogList = async (req: Request, res: Response, tag?: string) => {
    const page = blogPage(req.query.pagina);
    const category = blogCat(req.query.categoria);
    const now = new Date().toISOString();
    const [{ rows, total }, tags] = await Promise.all([repo().listBlogPosts({ visibleAt: now, category, tag, limit: BLOG_PAGE, offset: (page - 1) * BLOG_PAGE }), repo().listBlogTags(now)]);
    const tagName = tag ? tags.find((t) => t.slug === tag)?.name : undefined;
    if (tag && !tagName) {
      htmlCache(res, false);
      return res.status(404).type("html").send(renderSeoPage(seoHeadHtml({ title: "Tema no encontrado · Silvia Mercado", description: "", path: "/blog", noIndex: true }), `${SEO_NAV}<main><h1>No encontramos este tema</h1><p><a href="/blog">Todos los artículos</a></p></main>${SEO_FOOTER}`));
    }
    const pages = Math.max(1, Math.ceil(total / BLOG_PAGE));
    const basePath = tag ? `/blog/tema/${tag}` : "/blog";
    const qs = (n: number) => {
      const q = new URLSearchParams();
      if (category) q.set("categoria", category);
      if (n > 1) q.set("pagina", String(n));
      return q.toString() ? `${basePath}?${q}` : basePath;
    };
    const summaries = await Promise.all(rows.map(blogSummaryDto));
    const heading = tagName ? `Artículos sobre ${tagName}` : category ? `${BLOG_CATEGORY_LABELS[category]}: artículos` : "Tu dinero, paso a paso";
    const head = seoHeadHtml({
      title: tagName ? `${tagName} · Blog de Silvia Mercado` : category ? `${BLOG_CATEGORY_LABELS[category]} · Blog de Silvia Mercado` : "Blog · Tu dinero, paso a paso",
      description: tagName ? `Artículos de Silvia Mercado sobre ${tagName}: ideas prácticas para ahorrar e invertir sin arriesgar tu patrimonio.` : "Artículos prácticos de ahorro, inversión, deudas, retiro y hábitos financieros.",
      path: qs(page),
      prev: page > 1 ? qs(page - 1) : null,
      next: page < pages ? qs(page + 1) : null,
      jsonLd: { "@context": "https://schema.org", "@graph": [{ "@type": tag || category ? "CollectionPage" : "Blog", "@id": `${SEO_SITE}${basePath}#blog`, name: heading, url: `${SEO_SITE}${qs(page)}`, inLanguage: "es-MX", ...(tag || category ? {} : { blogPost: summaries.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SEO_SITE}/blog/${p.slug}`, datePublished: p.published_at })) }) }] },
    });
    const cats = Object.entries(BLOG_CATEGORY_LABELS).map(([k, v]) => `<a href="/blog?categoria=${k}">${v}</a>`).join(" · ");
    const tagLinks = tags.slice(0, 20).map((t) => `<a href="/blog/tema/${escapeHtml(t.slug)}">${escapeHtml(t.name)}</a>`).join(" · ");
    const pager = pages > 1 ? `<nav aria-label="Páginas">${page > 1 ? `<a href="${qs(page - 1)}" rel="prev">Anteriores</a> ` : ""}Página ${page} de ${pages}${page < pages ? ` <a href="${qs(page + 1)}" rel="next">Siguientes</a>` : ""}</nav>` : "";
    const list = summaries.length ? `<ul>${summaries.map(postCard).join("")}</ul>${pager}` : `<p>Estamos preparando los primeros artículos.</p>`;
    htmlCache(res, true);
    res.type("html").send(renderSeoPage(head, `${SEO_NAV}<main><h1>${escapeHtml(heading)}</h1><p>Artículos prácticos para ahorrar, invertir y tomar mejores decisiones con tu dinero.</p><nav aria-label="Categorías">${cats}</nav>${tagLinks ? `<nav aria-label="Temas">${tagLinks}</nav>` : ""}${list}</main>${SEO_FOOTER}`));
  };

  app.get("/blog", h(async (req, res) => void (await renderBlogList(req, res))));
  app.get("/blog/tema/:tag", h(async (req, res) => void (await renderBlogList(req, res, blogTag(req.params.tag) ?? "-"))));

  app.get(
    "/blog/rss.xml",
    h(async (_req, res) => {
      const { rows } = await repo().listBlogPosts({ visibleAt: new Date().toISOString(), limit: 30 });
      const items = await Promise.all(
        rows.map(async (row) => {
          const full = await repo().getBlogPost(row.id);
          const post = await blogPostDto(full!);
          const img = post.cover?.og_url ?? post.cover?.src ?? null;
          return `<item><title>${escapeHtml(post.title)}</title><link>${SEO_SITE}/blog/${post.slug}</link><guid isPermaLink="true">${SEO_SITE}/blog/${post.slug}</guid><pubDate>${new Date(post.published_at || post.updated_at).toUTCString()}</pubDate><category>${escapeHtml(BLOG_CATEGORY_LABELS[post.category])}</category>${post.tags.map((t) => `<category>${escapeHtml(t.name)}</category>`).join("")}<description>${escapeHtml(post.excerpt)}</description><content:encoded><![CDATA[${post.body_html.replace(/]]>/g, "]]]]><![CDATA[>")}]]></content:encoded>${img ? `<media:content url="${escapeHtml(img)}" medium="image" />` : ""}</item>`;
        }),
      );
      res.set("Content-Type", "application/rss+xml; charset=utf-8");
      res.set("Cache-Control", "public, max-age=600, s-maxage=1800, stale-while-revalidate=86400");
      res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:media="http://search.yahoo.com/mrss/" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>Tu dinero, paso a paso · Silvia Mercado</title><link>${SEO_SITE}/blog</link><atom:link href="${SEO_SITE}/blog/rss.xml" rel="self" type="application/rss+xml" /><description>Artículos prácticos de ahorro, inversión, deudas, retiro y hábitos financieros.</description><language>es-MX</language>${items.join("")}</channel></rss>\n`);
    }),
  );

  app.get(
    "/blog/:slug",
    h(async (req, res) => {
      const r = repo();
      const slug = String(req.params.slug);
      const row = await r.getBlogPostBySlug(slug);
      if (!row) {
        const pid = await r.getSlugRedirect(slug);
        const moved = pid ? await r.getBlogPost(pid) : null;
        if (moved && isPostVisible(moved)) return res.redirect(301, `/blog/${moved.slug}`);
      }
      if (!row || !isPostVisible(row)) {
        htmlCache(res, false);
        res.status(404).type("html").send(renderSeoPage(seoHeadHtml({ title: "Artículo no encontrado · Silvia Mercado", description: "", path: "/blog", noIndex: true }), `${SEO_NAV}<main><h1>No encontramos este artículo</h1><p><a href="/blog">Todos los artículos</a></p></main>${SEO_FOOTER}`));
        return;
      }
      const post = await blogPostDto(row);
      const seo = blogPostSeo(post);
      const related = await Promise.all((await r.relatedBlogPosts(row, new Date().toISOString(), 3)).map(blogSummaryDto));
      const head = seoHeadHtml({ title: seo.title, description: seo.description, path: `/blog/${post.slug}`, image: seo.image ?? undefined, imageAlt: seo.image_alt, imageWidth: post.cover?.og_url ? 1200 : undefined, imageHeight: post.cover?.og_url ? 630 : undefined, ogType: "article", published: post.published_at, modified: post.updated_at, jsonLd: seo.json_ld, tags: post.tags.map((t) => t.name), section: BLOG_CATEGORY_LABELS[post.category] });
      const cta = { libro: ["/libro", "Conocer el libro"], consulta: ["/agendar", "Agendar una consulta"], capitulo: ["/capitulo-gratis", "Quiero mi capítulo gratis"] }[post.cta];
      const cover = post.cover
        ? `<img src="${escapeHtml(post.cover.src)}" srcset="${escapeHtml(post.cover.srcset)}" sizes="(min-width: 768px) 768px, 100vw" width="${post.cover.width}" height="${post.cover.height}" alt="${escapeHtml(post.cover.alt ?? post.cover_alt ?? "")}" />`
        : post.cover_url ? `<img src="${escapeHtml(post.cover_url)}" alt="${escapeHtml(post.cover_alt ?? post.title)}" />` : "";
      const toc = post.toc.length >= 3 ? `<nav aria-label="Contenido"><p>En este artículo</p><ol>${post.toc.map((t) => `<li><a href="#${escapeHtml(t.id)}">${escapeHtml(t.text)}</a></li>`).join("")}</ol></nav>` : "";
      const tags = post.tags.length ? `<p>Temas: ${post.tags.map((t) => `<a href="/blog/tema/${escapeHtml(t.slug)}" rel="tag">${escapeHtml(t.name)}</a>`).join(", ")}</p>` : "";
      const author = `<aside><p><strong><a href="/sobre-mi" rel="author">Silvia Mercado</a></strong>, coach financiera certificada (CNSG), autora de <a href="/libro">Finanzas Felices</a> y asesora de más de 1,000 personas.</p></aside>`;
      const more = related.length ? `<section><h2>Artículos relacionados</h2><ul>${related.map(postCard).join("")}</ul></section>` : "";
      const body = `${SEO_NAV}<main><article><p><a href="/blog">Blog</a> · <a href="/blog?categoria=${post.category}">${BLOG_CATEGORY_LABELS[post.category]}</a></p><h1>${escapeHtml(post.title)}</h1><p>${post.published_at ? `Publicado el <time datetime="${escapeHtml(post.published_at)}">${escapeHtml(longDate(post.published_at))}</time> por <a href="/sobre-mi">Silvia Mercado</a> · ` : ""}${post.reading_minutes} min de lectura</p>${cover}${toc}${post.body_html}${tags}<p><a href="${cta[0]}">${cta[1]}</a></p>${author}</article>${more}</main>${SEO_FOOTER}`;
      htmlCache(res, true);
      res.type("html").send(renderSeoPage(head, body));
    }),
  );

  // ── Availability ──
  app.get(
    "/api/availability",
    h(async (req, res) => {
      const product = await repo().getProductBySku(String(req.query.sku || ""));
      if (!product || !product.active) throw new HttpError(404, "errors.productNotFound");
      const session = product.includes_session_sku ? await repo().getProductBySku(product.includes_session_sku) : product;
      const duration = session?.duration_min;
      if (!duration) throw new HttpError(400, "errors.noScheduling");
      const now = new Date();
      const from = isRealDate(req.query.from) ? String(req.query.from) : localDate(now);
      const asked = Math.trunc(Number(req.query.days));
      const days = asked >= 1 ? Math.min(asked, 31) : 14;
      const body: AvailabilityResponse = { timezone: "America/Mexico_City", duration_min: duration, days: await availabilityFor(duration, from, days, now) };
      res.json(body);
    }),
  );

  // ── Passwordless auth (email OTP) ──
  app.post(
    "/api/auth/otp/request",
    authLimiter,
    h(async (req, res) => {
      if (isBot(req.body)) return res.json({ sent: true });
      const actor: Actor = req.body?.actor === "admin" ? "admin" : "customer";
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) throw new HttpError(400, "validation.email");
      const r = repo();
      if (actor === "admin") {
        // Staff come only from the admins table. Unknown / deactivated emails get the same answer, but no code.
        const a = await r.getAdminByEmail(email);
        if (!a || !a.active) return res.json({ sent: true });
        const windowStart = new Date(Date.now() - OTP_WINDOW_MIN * 60_000).toISOString();
        if ((await r.countAdminOtpsSince(a.id, windowStart)) >= OTP_MAX_PER_WINDOW) throw new HttpError(429, "errors.tooManyCodes");
        const code = generateOtpCode();
        const otpId = await r.createAdminOtp({ admin_id: a.id, code_hash: hashAdminOtp(code, a.id), expires_at: new Date(Date.now() + OTP_TTL_MIN * 60_000).toISOString(), ip: clientIp(req) });
        const t = tplOtp({ code, actor });
        const out = await deliverEmail(r, { to: email, subject: t.subject, html: t.html, template: "otp" });
        if (!out.ok) {
          await r.consumeAdminOtp(otpId);
          throw new HttpError(502, "errors.otpSendFailed");
        }
        return res.json({ sent: true });
      }
      let user = await r.getUserByEmail(email);
      if (!user) {
        user = await r.createUser({
          email,
          first_name: clampText(req.body?.first_name, 80) || null,
          last_name: clampText(req.body?.last_name, 80) || null,
          phone: normalizeMxPhone(req.body?.phone),
          role: "customer",
        });
      }
      const since = new Date(Date.now() - OTP_WINDOW_MIN * 60_000).toISOString();
      if ((await r.countOtpsSince(user.id, since)) >= OTP_MAX_PER_WINDOW) throw new HttpError(429, "errors.tooManyCodes");
      const code = generateOtpCode();
      const otpId = await r.createOtp({ user_id: user.id, code_hash: hashOtp(code, user.id), purpose: "login", expires_at: new Date(Date.now() + OTP_TTL_MIN * 60_000).toISOString(), ip: clientIp(req) });
      const t = tplOtp({ code, actor });
      const out = await deliverEmail(r, { to: email, subject: t.subject, html: t.html, template: "otp" });
      if (!out.ok) {
        await r.consumeOtp(otpId);
        throw new HttpError(502, "errors.otpSendFailed");
      }
      res.json({ sent: true });
    }),
  );

  app.post(
    "/api/auth/otp/verify",
    authLimiter,
    h(async (req, res) => {
      const actor: Actor = req.body?.actor === "admin" ? "admin" : "customer";
      const email = normalizeEmail(req.body?.email);
      const code = String(req.body?.code || "").replace(/\D/g, "");
      if (!isValidEmail(email) || code.length !== 6) throw new HttpError(400, "validation.otpInvalid");
      const r = repo();
      if (actor === "admin") {
        const a = await r.getAdminByEmail(email);
        if (!a || !a.active) throw new HttpError(400, "validation.otpInvalid");
        const otp = await r.getActiveAdminOtp(a.id, new Date().toISOString());
        if (!otp) throw new HttpError(400, "validation.otpExpired");
        if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, "errors.otpLocked");
        const expected = Buffer.from(otp.code_hash, "hex");
        const given = Buffer.from(hashAdminOtp(code, a.id), "hex");
        if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
          await r.bumpAdminOtpAttempts(otp.id);
          throw new HttpError(400, "validation.otpInvalid");
        }
        await r.consumeAdminOtp(otp.id);
        const token = randomToken(32);
        const expires = new Date(Date.now() + SESSION_DAYS.admin * 86400_000);
        await r.createAdminSession({ admin_id: a.id, token_hash: sha256(token), expires_at: expires.toISOString(), ip: clientIp(req), ua: clampText(req.headers["user-agent"], 255) || null });
        await r.updateAdmin(a.id, { last_login_at: new Date().toISOString() });
        setSessionCookie(res, "admin", token, expires);
        return res.json({ user: toAuthAdmin(a) });
      }
      const user = await r.getUserByEmail(email);
      if (!user) throw new HttpError(400, "validation.otpInvalid");
      const otp = await r.getActiveOtp(user.id, new Date().toISOString());
      if (!otp) throw new HttpError(400, "validation.otpExpired");
      if (otp.attempts >= OTP_MAX_ATTEMPTS) throw new HttpError(429, "errors.otpLocked");
      const expected = Buffer.from(otp.code_hash, "hex");
      const given = Buffer.from(hashOtp(code, user.id), "hex");
      if (expected.length !== given.length || !crypto.timingSafeEqual(expected, given)) {
        await r.bumpOtpAttempts(otp.id);
        throw new HttpError(400, "validation.otpInvalid");
      }
      await r.consumeOtp(otp.id);
      const token = randomToken(32);
      const expires = new Date(Date.now() + SESSION_DAYS[actor] * 86400_000);
      await r.createSession({ user_id: user.id, token_hash: sha256(token), expires_at: expires.toISOString(), ip: clientIp(req), ua: clampText(req.headers["user-agent"], 255) || null });
      await r.updateUser(user.id, { last_login_at: new Date().toISOString() });
      setSessionCookie(res, actor, token, expires);
      res.json({ user: toAuthUser(user) });
    }),
  );

  app.get(
    "/api/auth/me",
    h(async (req, res) => {
      if (req.query.actor === "admin") {
        const a = await sessionAdmin(req);
        if (!a) return res.status(401).json({ error: "errors.unauthorized" });
        return res.json({ user: toAuthAdmin(a) });
      }
      const user = await sessionUser(req);
      if (!user) return res.status(401).json({ error: "errors.unauthorized" });
      res.json({ user: toAuthUser(user) });
    }),
  );

  app.post(
    "/api/auth/logout",
    h(async (req, res) => {
      const actor: Actor = req.body?.actor === "admin" ? "admin" : "customer";
      const token = parseCookies(req)[COOKIE[actor]];
      if (token) await (actor === "admin" ? repo().deleteAdminSession(sha256(token)) : repo().deleteSession(sha256(token)));
      clearSessionCookie(res, actor);
      res.json({ ok: true });
    }),
  );

  // ── Leads (free chapter / newsletter, double opt-in) ──
  app.post(
    "/api/leads",
    formLimiter,
    h(async (req, res) => {
      if (isBot(req.body)) return res.status(202).json({ status: "pending" });
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) throw new HttpError(400, "validation.email");
      const source: CapturableSource = req.body?.source === "newsletter" ? "newsletter" : "free_chapter";
      const status = await captureLead(email, clampText(req.body?.first_name, 80) || null, source, clientIp(req));
      res.status(202).json({ status });
    }),
  );

  app.get(
    "/api/leads/confirm",
    h(async (req, res) => {
      const r = repo();
      const lead = await r.getLeadByConfirmHash(sha256(String(req.query.token || "")));
      if (!lead) return res.redirect(302, "/confirmacion?estado=invalido");
      if (lead.status !== "confirmed") {
        await r.updateLead(lead.id, { status: "confirmed", confirmed_at: new Date().toISOString(), confirm_token_hash: null, nurture_step: 0, nurture_last_at: null });
        await sendFreeChapter(lead);
      }
      // While locked every page is the teaser (the email already went out).
      res.redirect(302, comingSoonOn() ? "/" : `/confirmacion?estado=ok&origen=${lead.source}`);
    }),
  );

  app.get(
    "/api/leads/unsubscribe",
    h(async (req, res) => {
      const r = repo();
      const lead = await r.getLeadByUnsubscribeToken(String(req.query.token || ""));
      if (lead && lead.status !== "unsubscribed") await r.updateLead(lead.id, { status: "unsubscribed", unsubscribed_at: new Date().toISOString() });
      if (comingSoonOn()) return res.redirect(302, "/");
      res.redirect(302, lead ? "/confirmacion?estado=baja" : "/confirmacion?estado=invalido");
    }),
  );

  // ── Contact + corporate ──
  app.post(
    "/api/contact",
    formLimiter,
    h(async (req, res) => {
      if (isBot(req.body)) return res.status(201).json({ ok: true });
      const v = validateContact(req.body);
      if (!v.ok) throw new HttpError(400, v.error);
      const r = repo();
      const id = await r.createContactMessage({ ...v.value, ip: clientIp(req) });
      const s = await readSettings();
      const t = tplAutoReply({ name: v.value.name, kind: "contact" });
      await deliverEmail(r, { to: v.value.email, subject: t.subject, html: t.html, template: "contact_autoreply", replyTo: s.contact_email || null });
      await notifyAdmins("Nuevo mensaje de contacto", [
        ["Nombre", v.value.name],
        ["Correo", v.value.email],
        ["Teléfono", v.value.phone || ""],
        ["Tema", v.value.topic],
        ["Mensaje", v.value.message],
      ], "/admin/mensajes");
      res.status(201).json({ ok: true, id });
    }),
  );

  app.post(
    "/api/corporate",
    formLimiter,
    h(async (req, res) => {
      if (isBot(req.body)) return res.status(201).json({ ok: true });
      const v = validateCorporate(req.body);
      if (!v.ok) throw new HttpError(400, v.error);
      const r = repo();
      const id = await r.createCorporateRequest({ ...v.value, ip: clientIp(req) });
      const t = tplAutoReply({ name: v.value.contact_name, kind: "corporate" });
      await deliverEmail(r, { to: v.value.email, subject: t.subject, html: t.html, template: "corporate_autoreply" });
      await notifyAdmins(`Solicitud de cotización: ${v.value.company}`, [
        ["Empresa", v.value.company],
        ["Contacto", `${v.value.contact_name} · ${v.value.email} · ${v.value.phone || ""}`],
        ["Empleados", v.value.employees_range],
        ["Formato", v.value.format],
        ["Temas", v.value.topics.join(", ")],
        ["Fecha tentativa", v.value.tentative_date || ""],
        ["Ciudad", v.value.city],
        ["Mensaje", v.value.message || ""],
      ], "/admin/mensajes");
      res.status(201).json({ ok: true, id });
    }),
  );

  // ── Checkout (requires a verified email session) ──
  app.post(
    "/api/checkout",
    requireAuth("customer"),
    h(async (req, res) => {
      const r = repo();
      const body = req.body as Partial<CheckoutRequest>;
      const product = await r.getProductBySku(String(body?.sku || ""));
      if (!product || !product.active) throw new HttpError(404, "errors.productNotFound");
      const sessionProduct = product.includes_session_sku ? await r.getProductBySku(product.includes_session_sku) : product.kind === "service" ? product : null;
      const duration = sessionProduct?.duration_min ?? null;
      const v = validateCheckout(product, body, duration);
      if (!v.ok) throw new HttpError(400, v.error);
      const c = v.value;
      const user = req.user!;
      const now = new Date();
      if (c.starts_at && !(await isSlotBookable(duration!, c.starts_at, now))) throw new HttpError(409, "errors.slotTaken");
      // Price comes from the catalog + a server-validated coupon, never from the client.
      const couponCode = normalizeCouponCode(body.coupon_code);
      const applied = couponCode ? await evaluateCoupon(couponCode, product, user.id, now) : null;
      const total = applied ? applied.preview.total_cents : product.price_cents;
      const discount = applied ? applied.preview.discount_cents : 0;

      await r.updateUser(user.id, { first_name: c.first_name, last_name: c.last_name, phone: c.phone, ...(c.marketing_opt_in ? { marketing_opt_in: true } : {}) });
      if (c.marketing_opt_in) {
        const lead = await r.getLeadByEmail(user.email);
        if (!lead) await r.createLead({ email: user.email, first_name: c.first_name, source: "checkout", status: "confirmed", confirm_token_hash: null, unsubscribe_token: randomToken(16).slice(0, 32), confirmed_at: now.toISOString(), ip: clientIp(req) });
      }

      const orderNumber = generateOrderNumber();
      const orderId = await r.createOrder(
        {
          order_number: orderNumber,
          user_id: user.id,
          kind: product.kind,
          status: "pending",
          subtotal_cents: product.price_cents,
          shipping_cents: 0,
          total_cents: total,
          coupon_id: applied?.coupon.id ?? null,
          coupon_code: applied?.coupon.code ?? null,
          discount_cents: discount,
          contact_name: `${c.first_name} ${c.last_name}`,
          contact_email: user.email,
          contact_phone: c.phone,
          shipping: c.shipping,
          needs_invoice: Boolean(c.invoice),
          invoice: c.invoice,
        },
        [{ product_id: product.id, sku: product.sku, name: product.name, unit_price_cents: product.price_cents, quantity: 1 }],
      );

      if (c.starts_at && sessionProduct) {
        const ends = new Date(new Date(c.starts_at).getTime() + duration! * 60000).toISOString();
        const bookingId = await r.createBookingIfFree(
          {
            user_id: user.id,
            product_id: sessionProduct.id,
            order_id: orderId,
            starts_at: c.starts_at,
            ends_at: ends,
            status: "pending_payment",
            goal: c.goal,
            manage_token_hash: sha256(randomToken(24)),
            hold_expires_at: new Date(now.getTime() + HOLD_MINUTES * 60000).toISOString(),
          },
          now.toISOString(),
        );
        if (!bookingId) {
          await r.updateOrder(orderId, { status: "cancelled", notes: "Slot taken before checkout" });
          throw new HttpError(409, "errors.slotTaken");
        }
      }

      // 100% coupon: nothing to charge. Fulfilled right away exactly like a paid order (emails, downloads, slot).
      if (total === 0) {
        await finalizePaidOrder(orderId, { status: "paid", payment_intent: null, subscription: null, payment_method: "coupon" });
        res.status(201).json({ order_number: orderNumber, free: true, client_secret: "", publishable_key: "", amount_cents: 0, methods: [], hold_expires_at: null } satisfies CheckoutResponse);
        return;
      }

      const methods: PaymentMethodKind[] = c.starts_at || product.billing === "monthly" ? ["card"] : ["card", "oxxo"];
      let payment: { ref: PaymentRef; clientSecret: string };
      try {
        payment = await payments().createPayment({
          orderId,
          orderNumber,
          sku: product.sku,
          email: user.email,
          name: `${c.first_name} ${c.last_name}`,
          description: `${product.name}${product.kind === "book" ? " · Finanzas Felices" : ""}`,
          // Subscriptions bill the full price monthly; a coupon discounts only the first invoice.
          amountCents: product.billing === "monthly" ? product.price_cents : total,
          firstPeriodDiscountCents: product.billing === "monthly" ? discount : 0,
          mode: product.billing === "monthly" ? "subscription" : "payment",
          methods,
        });
      } catch (e: any) {
        // Release the held slot: nothing can be paid.
        await expireOrder(orderId, "cancelled", "No se pudo crear el pago");
        if (e?.status === 503) throw e;
        console.error("[checkout] stripe:", e?.message ?? e);
        throw new HttpError(502, "errors.paymentsUnavailable");
      }
      await r.updateOrder(orderId, payment.ref.kind === "subscription" ? { stripe_subscription_id: payment.ref.id } : { stripe_payment_intent: payment.ref.id });
      res.status(201).json({
        order_number: orderNumber,
        free: false,
        client_secret: payment.clientSecret,
        publishable_key: process.env.STRIPE_PUBLISHABLE_KEY || "",
        amount_cents: total,
        methods,
        hold_expires_at: c.starts_at ? new Date(now.getTime() + HOLD_MINUTES * 60000).toISOString() : null,
      } satisfies CheckoutResponse);
    }),
  );

  /** Coupon preview at the review step. Rate-limited so codes can't be brute-forced. */
  app.post(
    "/api/checkout/coupon",
    formLimiter,
    requireAuth("customer"),
    h(async (req, res) => {
      const product = await repo().getProductBySku(String(req.body?.sku || ""));
      if (!product || !product.active) throw new HttpError(404, "errors.productNotFound");
      const { preview } = await evaluateCoupon(req.body?.code, product, req.user!.id, new Date());
      res.json({ preview });
    }),
  );

  /** "Cambiar algo" on the payment step: releases the pending order (and its held slot) and cancels the payment. */
  app.post(
    "/api/checkout/cancel",
    requireAuth("customer"),
    h(async (req, res) => {
      const number = String(req.body?.order || "").toUpperCase();
      if (!/^SM-[A-Z0-9]{6}$/.test(number)) throw new HttpError(400, "errors.invalidSession");
      const r = repo();
      const order = await r.getOrderByNumber(number);
      if (!order || order.user_id !== req.user!.id) throw new HttpError(404, "errors.notFound");
      if (order.status !== "pending") return res.json({ ok: true, status: order.status });
      const ref = orderPaymentRef(order);
      // Never cancel something that was paid a moment ago.
      if (ref && (await payments().retrievePayment(ref)).status === "paid") throw new HttpError(409, "errors.alreadyPaid");
      await expireOrder(order.id, "cancelled", "La clienta cambió su pedido antes de pagar");
      if (ref) await payments().cancelPayment(ref);
      res.json({ ok: true, status: "cancelled" });
    }),
  );

  /** After the card form: confirm with Stripe directly (works even before the webhook arrives). */
  app.get(
    "/api/checkout/confirm",
    requireAuth("customer"),
    h(async (req, res) => {
      const number = String(req.query.order || "").toUpperCase();
      if (!/^SM-[A-Z0-9]{6}$/.test(number)) throw new HttpError(400, "errors.invalidSession");
      const r = repo();
      const order = await r.getOrderByNumber(number);
      if (!order || order.user_id !== req.user!.id) throw new HttpError(404, "errors.notFound");
      let current = order;
      const ref = orderPaymentRef(order);
      let payment_status: PaymentInfo["status"] | null = null;
      if (ref && (order.status === "pending" || order.status === "expired")) {
        const info = await payments().retrievePayment(ref);
        payment_status = info.status;
        current = (await finalizePaidOrder(order.id, info)) ?? order;
      }
      res.json({ order: await orderToDto(current), payment_status });
    }),
  );

  app.post(
    "/api/webhooks/stripe",
    h(async (req, res) => {
      const raw = (req as any).rawBody as Buffer | undefined;
      const sig = String(req.headers["stripe-signature"] || "");
      if (!raw || !sig) throw new HttpError(400, "errors.invalidSignature");
      let event: ReturnType<PaymentsApi["parseWebhook"]>;
      try {
        event = payments().parseWebhook(raw, sig);
      } catch (e: any) {
        throw new HttpError(e?.status === 503 ? 503 : 400, "errors.invalidSignature");
      }
      const r = repo();
      if (!(await r.markStripeEvent(event.id, event.type))) return res.json({ received: true, duplicate: true });
      const order = event.ref ? await r.getOrderByPaymentRef(event.ref.id) : null;
      // Webhook payloads carry the payment method as an id: ask Stripe for its type (card / oxxo) once.
      if (order && event.ref && event.info?.status === "paid" && !event.info.payment_method) {
        event.info = { ...event.info, payment_method: (await payments().retrievePayment(event.ref).catch(() => null))?.payment_method ?? null };
      }
      if (order && event.info) {
        if (event.type === "payment_intent.succeeded" || event.type === "invoice.paid" || event.type === "customer.subscription.updated") await finalizePaidOrder(order.id, event.info);
        else if (event.type === "payment_intent.canceled") await expireOrder(order.id, "cancelled", event.info.payment_method === "oxxo" ? "Voucher OXXO vencido" : "Pago cancelado");
        else if (event.type === "customer.subscription.deleted" && ["paid", "fulfilled"].includes(order.status)) {
          await r.updateOrder(order.id, { notes: `${order.notes ? `${order.notes}\n` : ""}Suscripción VIP cancelada el ${localDate(new Date())}` });
          await notifyAdmins("Coaching VIP cancelado", [["Cliente", `${order.contact_name} · ${order.contact_email}`], ["Pedido", order.order_number]], `/admin/pedidos/${order.id}`);
        }
        // payment_intent.payment_failed: the client sees the error in the Payment Element and can retry the same intent.
      }
      res.json({ received: true });
    }),
  );

  // ── Digital books: reader (customers) ──
  const DEVICE_COOKIE = "sm_dev";
  /** A random id per browser (HttpOnly cookie, ~1 year): how "3 devices" is counted. */
  const deviceHash = (req: Request, res: Response) => {
    let d = parseCookies(req)[DEVICE_COOKIE];
    if (!d || !/^[\w-]{20,64}$/.test(d)) {
      d = randomToken(24);
      res.append("Set-Cookie", [`${DEVICE_COOKIE}=${d}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${400 * 86400}`, ...(cookieSecure() ? ["Secure"] : [])].join("; "));
    }
    return sha256(d);
  };
  const openBook = async (req: AuthedRequest, res: Response) => {
    const r = repo();
    const e = await r.getEbookBySlug(String(req.params.slug));
    if (!e || !e.active || !e.file_path) throw new HttpError(404, "errors.notFound");
    const a = await r.getEbookAccess(e.id, req.user!.id);
    if (!a || a.revoked_at) throw new HttpError(403, "errors.noBookAccess");
    if (!(await r.touchEbookDevice(a.id, deviceHash(req, res), clampText(req.headers["user-agent"], 120) || null, EBOOK_MAX_DEVICES))) throw new HttpError(403, "errors.deviceLimit");
    return { e, a };
  };
  const myEbook = (e: EbookRow, a: EbookAccessRow): MyEbook => ({ slug: e.slug, title: e.title, subtitle: e.subtitle, cover_url: e.cover_url, pages: e.pages, allow_download: e.allow_download, last_page: a.last_page, last_read_at: a.last_read_at });
  /** Bytes of the PDF, only as an explicit range (≤ 1 MB): never the whole file in one response. */
  const sendRange = async (req: Request, res: Response, e: EbookRow) => {
    res.set("Cache-Control", "private, no-store");
    res.set("X-Robots-Tag", "noindex, nofollow");
    const m = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range || ""));
    if (!m) throw new HttpError(416, "errors.rangeRequired");
    const start = Number(m[1]);
    if (start >= e.bytes) throw new HttpError(416, "errors.rangeRequired");
    const end = Math.min(m[2] ? Number(m[2]) : start + EBOOK_CHUNK - 1, start + EBOOK_CHUNK - 1, e.bytes - 1);
    if (end < start) throw new HttpError(416, "errors.rangeRequired");
    const buf = await ebookStore().readRange(e.file_path!, start, end);
    res.status(206).set({ "Content-Type": "application/octet-stream", "Content-Range": `bytes ${start}-${start + buf.length - 1}/${e.bytes}`, "Content-Length": String(buf.length) });
    res.end(buf);
  };

  app.get(
    "/api/account/ebooks",
    requireAuth("customer"),
    h(async (req: AuthedRequest, res) => {
      const r = repo();
      const out: MyEbook[] = [];
      for (const a of await r.listUserEbookAccess(req.user!.id)) {
        const e = await r.getEbook(a.ebook_id);
        if (e && e.active && e.file_path) out.push(myEbook(e, a));
      }
      res.json({ ebooks: out });
    }),
  );

  app.get(
    "/api/account/ebooks/:slug",
    requireAuth("customer"),
    h(async (req: AuthedRequest, res) => {
      const { e, a } = await openBook(req, res);
      const u = req.user!;
      const who = [u.first_name, u.last_name].filter(Boolean).join(" ");
      res.set("Cache-Control", "private, no-store");
      res.json({ ...myEbook(e, a), bytes: e.bytes, chunk: EBOOK_CHUNK, watermark: who ? `${who} · ${u.email}` : u.email } satisfies ReaderSession);
    }),
  );

  app.get(
    "/api/account/ebooks/:slug/data",
    requireAuth("customer"),
    h(async (req: AuthedRequest, res) => {
      const { e } = await openBook(req, res);
      await sendRange(req, res, e);
    }),
  );

  app.put(
    "/api/account/ebooks/:slug/progress",
    requireAuth("customer"),
    h(async (req: AuthedRequest, res) => {
      const { e, a } = await openBook(req, res);
      const page = Math.trunc(Number(req.body?.page));
      if (!Number.isFinite(page) || page < 1 || (e.pages && page > e.pages)) throw new HttpError(400, "validation.page");
      await repo().saveReadingProgress(a.id, page, new Date().toISOString());
      res.json({ ok: true });
    }),
  );

  /** One-use sign-in link from an email ("Leer mi libro"). A page posts it, so link scanners can't burn it. */
  app.post(
    "/api/auth/link",
    h(async (req, res) => {
      const token = String(req.body?.token || "");
      const hit = token.length >= 20 ? await repo().consumeLoginLink(sha256(token), new Date().toISOString()) : null;
      if (!hit) throw new HttpError(400, "errors.linkExpired");
      const user = await repo().getUserById(hit.user_id);
      if (!user) throw new HttpError(400, "errors.linkExpired");
      const session = randomToken(32);
      const expires = new Date(Date.now() + SESSION_DAYS.customer * 86400_000);
      await repo().createSession({ user_id: user.id, token_hash: sha256(session), expires_at: expires.toISOString(), ip: clientIp(req), ua: clampText(req.headers["user-agent"], 255) || null });
      await repo().updateUser(user.id, { last_login_at: new Date().toISOString() });
      setSessionCookie(res, "customer", session, expires);
      res.json({ user: toAuthUser(user), redirect: hit.redirect.startsWith("/cuenta") ? hit.redirect : "/cuenta" });
    }),
  );

  // ── Digital downloads ──
  app.get(
    "/api/downloads/:token",
    h(async (req, res) => {
      const r = repo();
      const tok = await r.getDownloadToken(sha256(String(req.params.token)));
      if (!tok || new Date(tok.expires_at) < new Date() || tok.download_count >= tok.max_downloads) return res.redirect(302, "/cuenta/pedidos?descarga=vencida");
      const order = await r.getOrder(tok.order_id);
      if (!order || !["paid", "fulfilled", "shipped"].includes(order.status)) return res.redirect(302, "/cuenta/pedidos?descarga=vencida");
      if ((await orderToDto(order)).ebooks.length) return res.redirect(302, "/cuenta/libros");
      const url = (await readSettings())[assetSetting[tok.asset_key]];
      if (!url) return res.redirect(302, "/cuenta/pedidos?descarga=pendiente");
      await r.bumpDownload(tok.id);
      res.redirect(302, url);
    }),
  );

  // ── Booking self-service (link in emails) ──
  const manageLookup = async (token: string) => {
    const id = bookingIdFromManageToken(token);
    const b = id ? await repo().getBooking(id) : await repo().getBookingByManageHash(sha256(token));
    if (!b) throw new HttpError(404, "errors.bookingNotFound");
    return b;
  };

  app.get(
    "/api/bookings/manage/:token",
    h(async (req, res) => {
      const b = await manageLookup(String(req.params.token));
      const s = await readSettings();
      const min = intSetting(s.booking_min_notice_hours, 24);
      res.json({ booking: toBookingDto(b), can_change: canChangeBooking(b, new Date(), min), min_notice_hours: min });
    }),
  );

  app.post(
    "/api/bookings/manage/:token/cancel",
    h(async (req, res) => {
      const token = String(req.params.token);
      const b = await manageLookup(token);
      const s = await readSettings();
      if (!canChangeBooking(b, new Date(), intSetting(s.booking_min_notice_hours, 24))) throw new HttpError(409, "errors.tooLateToChange");
      const r = repo();
      await r.updateBooking(b.id, { status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: clampText(req.body?.reason, 255) || "Cancelada por el cliente" });
      const fresh = (await r.getBooking(b.id))!;
      const t = tplBookingChange({ kind: "cancelled", booking: toBookingDto(fresh), manageUrl: null, meetingUrl: null });
      await deliverEmail(r, { to: fresh.customer_email, subject: t.subject, html: t.html, template: "booking_cancelled", attachments: [bookingIcs(fresh, null, "CANCEL")] });
      await notifyAdmins("Sesión cancelada por el cliente", [
        ["Cliente", `${fresh.customer_name} · ${fresh.customer_email}`],
        ["Sesión", `${fresh.product_name} · ${formatWhenEs(fresh.starts_at)}`],
        ["Motivo", clampText(req.body?.reason, 255)],
        ["Reembolso", "Revisar en Stripe si aplica según la política de reembolsos"],
      ], "/admin/citas");
      res.json({ booking: toBookingDto(fresh) });
    }),
  );

  app.post(
    "/api/bookings/manage/:token/reschedule",
    h(async (req, res) => {
      const token = String(req.params.token);
      const b = await manageLookup(token);
      const s = await readSettings();
      const now = new Date();
      if (!canChangeBooking(b, now, intSetting(s.booking_min_notice_hours, 24))) throw new HttpError(409, "errors.tooLateToChange");
      const startsAt = new Date(String(req.body?.starts_at || ""));
      if (Number.isNaN(startsAt.getTime())) throw new HttpError(400, "validation.slotRequired");
      const duration = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000);
      if (!(await isSlotBookable(duration, startsAt.toISOString(), now, b.id))) throw new HttpError(409, "errors.slotTaken");
      const r = repo();
      const ok = await r.rescheduleBookingIfFree(b.id, startsAt.toISOString(), new Date(startsAt.getTime() + duration * 60000).toISOString(), now.toISOString());
      if (!ok) throw new HttpError(409, "errors.slotTaken");
      const fresh = (await r.getBooking(b.id))!;
      const meetingUrl = fresh.meeting_url || s.meeting_url || null;
      const t = tplBookingChange({ kind: "rescheduled", booking: toBookingDto(fresh), manageUrl: await freshManageUrl(b.id), meetingUrl });
      await deliverEmail(r, { to: fresh.customer_email, subject: t.subject, html: t.html, template: "booking_rescheduled", attachments: [bookingIcs(fresh, meetingUrl)] });
      await notifyAdmins("Sesión reprogramada", [
        ["Cliente", `${fresh.customer_name} · ${fresh.customer_email}`],
        ["Antes", formatWhenEs(b.starts_at)],
        ["Ahora", formatWhenEs(fresh.starts_at)],
      ], "/admin/citas");
      res.json({ booking: toBookingDto(fresh) });
    }),
  );

  app.get(
    "/api/bookings/manage/:token/availability",
    h(async (req, res) => {
      const b = await manageLookup(String(req.params.token));
      const duration = Math.round((new Date(b.ends_at).getTime() - new Date(b.starts_at).getTime()) / 60000);
      const now = new Date();
      const from = isRealDate(req.query.from) ? String(req.query.from) : localDate(now);
      const asked = Math.trunc(Number(req.query.days));
      const days = asked >= 1 ? Math.min(asked, 31) : 14;
      res.json({ timezone: "America/Mexico_City", duration_min: duration, days: await availabilityFor(duration, from, days, now, b.id) } satisfies AvailabilityResponse);
    }),
  );

  // ── Customer account ──
  const customer = requireAuth("customer");

  app.patch(
    "/api/me/profile",
    customer,
    h(async (req, res) => {
      const first = clampText(req.body?.first_name, 80);
      const last = clampText(req.body?.last_name, 80);
      if (!first || !last) throw new HttpError(400, "validation.nameRequired");
      const phone = req.body?.phone ? normalizeMxPhone(req.body.phone) : null;
      if (req.body?.phone && !phone) throw new HttpError(400, "validation.phone");
      await repo().updateUser(req.user!.id, { first_name: first, last_name: last, phone });
      res.json({ user: toAuthUser((await repo().getUserById(req.user!.id))!) });
    }),
  );

  app.get(
    "/api/me/orders",
    customer,
    h(async (req, res) => {
      const r = repo();
      const orders = await r.listOrders({ user_id: req.user!.id, statuses: ["paid", "fulfilled", "shipped", "refunded"], limit: 100 });
      const items = await r.getOrderItems(orders.map((o) => o.id));
      res.json({ orders: await Promise.all(orders.map((o) => orderToDto(o, items.get(o.id) ?? []))) });
    }),
  );

  app.get(
    "/api/me/orders/:id/download/:format",
    customer,
    h(async (req, res) => {
      const r = repo();
      const order = await r.getOrder(parseId(req.params.id));
      const format = String(req.params.format) as DownloadFormat;
      if (!order || order.user_id !== req.user!.id || !DIGITAL_FORMATS.includes(format)) throw new HttpError(404, "errors.notFound");
      const dto = await orderToDto(order);
      const asset = dto.downloads.find((d) => d.format === format);
      if (!asset) throw new HttpError(404, "errors.notFound");
      const url = (await readSettings())[assetSetting[format]];
      if (!url) return res.redirect(302, "/cuenta/pedidos?descarga=pendiente");
      res.redirect(302, url);
    }),
  );

  app.get(
    "/api/me/bookings",
    customer,
    h(async (req, res) => {
      const rows = await repo().listBookings({ user_id: req.user!.id, statuses: ["confirmed", "completed", "cancelled", "no_show"], desc: true, limit: 100 });
      const s = await readSettings();
      const min = intSetting(s.booking_min_notice_hours, 24);
      const now = new Date();
      const bookings = await Promise.all(
        rows.map(async (b) => ({ ...toBookingDto(b), manage_url: canChangeBooking(b, now, min) ? (await freshManageUrl(b.id)).replace(APP_URL, "") : null })),
      );
      res.json({ bookings });
    }),
  );

  // ── Admin ──
  const messagesGrid = {
    contact: gridHandler<ContactMessage>("contact", {
      legacyKey: "contact",
      filename: "mensajes",
      csv: [["fecha", (m) => m.created_at], ["nombre", (m) => m.name], ["correo", (m) => m.email], ["telefono", (m) => m.phone], ["tema", (m) => m.topic], ["mensaje", (m) => m.message], ["estado", (m) => m.status]],
    }),
    corporate: gridHandler<CorporateLead>("corporate", {
      legacyKey: "corporate",
      filename: "empresas",
      csv: [["fecha", (m) => m.created_at], ["empresa", (m) => m.company], ["contacto", (m) => m.contact_name], ["correo", (m) => m.email], ["telefono", (m) => m.phone], ["empleados", (m) => m.employees_range], ["formato", (m) => m.format], ["temas", (m) => m.topics.join(" | ")], ["ciudad", (m) => m.city], ["fecha_tentativa", (m) => m.tentative_date], ["estado", (m) => m.status]],
    }),
  } as const;
  const adm = {
    dashboard: requireAdmin("dashboard"),
    orders: requireAdmin("orders"),
    prices: requireAdmin("prices"),
    coupons: requireAdmin("coupons"),
    agenda: requireAdmin("agenda"),
    messages: requireAdmin("messages"),
    leads: requireAdmin("leads"),
    blog: requireAdmin("blog"),
    testimonials: requireAdmin("testimonials"),
    settings: requireAdmin("settings"),
    team: requireAdmin("team"),
    books: requireAdmin("books"),
  };

  // ── Digital books: admin ──
  const EBOOK_PATH = /^ebooks\/[A-Za-z0-9_-]{20,48}\.pdf$/;
  const ebooksWithCounts = async () => {
    const r = repo();
    const [list, counts] = await Promise.all([r.listEbooks(), r.countEbookReaders()]);
    return list.map((e) => ebookDto(e, counts.get(e.id) ?? 0));
  };
  /** Everyone who already paid for a linked product gets the book (new book, or a product added later). */
  const backfillAccess = async (e: EbookRow) => {
    if (!e.active || !e.file_path || !e.product_ids.length) return 0;
    let n = 0;
    for (const o of await repo().paidOrdersWithProducts(e.product_ids)) {
      const before = await repo().getEbookAccess(e.id, o.user_id);
      if (before) continue; // never re-open access an admin revoked
      await repo().grantEbookAccess({ ebook_id: e.id, user_id: o.user_id, order_id: o.order_id, source: "purchase" });
      n++;
    }
    return n;
  };

  app.get(
    "/api/admin/ebooks",
    adm.books,
    h(async (_req, res) => {
      let storage: "private" | "public" | "missing" = "missing";
      try {
        storage = ebookStore().access;
      } catch {
        /* not configured */
      }
      res.json({ ebooks: await ebooksWithCounts(), storage });
    }),
  );

  app.post(
    "/api/admin/ebooks/upload-token",
    adm.books,
    h(async (_req, res) => {
      const pathname = `ebooks/${randomToken(24)}.pdf`;
      const t = await ebookStore().uploadTicket(pathname);
      const store = ebookStore();
      res.json((t.mode === "blob" ? { mode: "blob", pathname, token: t.token, access: store.access } : { mode: "direct", pathname, url: `/admin/ebooks/upload?path=${encodeURIComponent(pathname)}` }) satisfies EbookUploadTicket);
    }),
  );

  app.put(
    "/api/admin/ebooks/upload",
    adm.books,
    express.raw({ type: "application/pdf", limit: "60mb" }),
    h(async (req, res) => {
      const path = String(req.query.path || "");
      if (!EBOOK_PATH.test(path) || !Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, "validation.pdf");
      await ebookStore().putDirect(path, req.body);
      res.json({ ok: true });
    }),
  );

  const saveEbook = async (req: AuthedRequest, id: number | null) => {
    const v = validateEbook(req.body);
    if (!v.ok) throw new HttpError(400, v.error);
    const r = repo();
    const prev = id ? await r.getEbook(id) : null;
    if (id && !prev) throw new HttpError(404, "errors.notFound");
    const clash = await r.getEbookBySlug(v.value.slug);
    if (clash && clash.id !== id) throw new HttpError(409, "errors.slugTaken");
    const products = await r.listProducts();
    if (v.value.product_ids.some((pid) => !products.some((p) => p.id === pid))) throw new HttpError(400, "validation.product");
    let file_path = prev?.file_path ?? null;
    let bytes = prev?.bytes ?? 0;
    const incoming = req.body?.file_path ? String(req.body.file_path) : null;
    if (incoming && incoming !== file_path) {
      if (!EBOOK_PATH.test(incoming)) throw new HttpError(400, "validation.pdf");
      const store = ebookStore();
      const size = await store.size(incoming);
      if (!size || size > EBOOK_MAX_BYTES) throw new HttpError(400, "validation.pdf");
      const head = await store.readRange(incoming, 0, 4);
      if (head.toString("latin1") !== "%PDF-") throw new HttpError(400, "validation.pdf");
      file_path = incoming;
      bytes = size;
    }
    if (v.value.active && !file_path) throw new HttpError(400, "validation.pdfRequired");
    const { product_ids, ...fields } = v.value;
    const write: EbookWrite = { ...fields, pages: v.value.pages ?? (incoming ? null : prev?.pages ?? null), file_path, bytes };
    const newId = id ? (await r.updateEbook(id, write), id) : await r.createEbook(write);
    await r.setEbookProducts(newId, product_ids);
    const fresh = (await r.getEbook(newId))!;
    const granted = await backfillAccess(fresh);
    return { ebook: ebookDto(fresh, (await r.countEbookReaders()).get(newId) ?? 0), granted };
  };
  app.post("/api/admin/ebooks", adm.books, h(async (req, res) => void res.status(201).json(await saveEbook(req, null))));
  app.put("/api/admin/ebooks/:id", adm.books, h(async (req, res) => void res.json(await saveEbook(req, parseId(req.params.id)))));

  const readerDtos = async (ebookId: number): Promise<EbookReader[]> =>
    (await repo().listEbookReaders(ebookId)).map((x) => ({
      access_id: x.id, user_id: x.user_id, email: x.email, name: [x.first_name, x.last_name].filter(Boolean).join(" "), source: x.source, order_number: x.order_number,
      created_at: x.created_at, last_read_at: x.last_read_at, last_page: x.last_page, devices: x.devices, revoked: Boolean(x.revoked_at),
    }));
  const adminBook = async (raw: string) => {
    const e = await repo().getEbook(parseId(raw));
    if (!e) throw new HttpError(404, "errors.notFound");
    return e;
  };

  app.get("/api/admin/ebooks/:id/readers", adm.books, h(async (req, res) => void res.json({ readers: await readerDtos((await adminBook(String(req.params.id))).id) })));

  app.post(
    "/api/admin/ebooks/:id/readers",
    adm.books,
    h(async (req, res) => {
      const e = await adminBook(String(req.params.id));
      const email = String(req.body?.email || "").trim().toLowerCase();
      if (!isValidEmail(email)) throw new HttpError(400, "validation.email");
      if (!e.file_path || !e.active) throw new HttpError(409, "errors.bookNotReady");
      const r = repo();
      const user = (await r.getUserByEmail(email)) ?? (await r.createUser({ email, first_name: clampText(req.body?.first_name, 80) || null, last_name: null, phone: null, role: "customer" }));
      await r.grantEbookAccess({ ebook_id: e.id, user_id: user.id, order_id: null, source: "grant" });
      if (req.body?.notify !== false) {
        const t = tplBookGranted({ name: user.first_name, title: e.title, url: await readerLink(user.id, e.slug) });
        await deliverEmail(r, { to: user.email, subject: t.subject, html: t.html, template: "book_granted" });
      }
      res.status(201).json({ readers: await readerDtos(e.id) });
    }),
  );

  const accessOf = async (req: Request) => {
    const e = await adminBook(String(req.params.id));
    const a = (await repo().listEbookReaders(e.id)).find((x) => x.id === parseId(req.params.aid));
    if (!a) throw new HttpError(404, "errors.notFound");
    return { e, a };
  };
  app.post("/api/admin/ebooks/:id/readers/:aid/revoke", adm.books, h(async (req, res) => { const { e, a } = await accessOf(req); await repo().setEbookAccessRevoked(a.id, true); res.json({ readers: await readerDtos(e.id) }); }));
  app.post("/api/admin/ebooks/:id/readers/:aid/restore", adm.books, h(async (req, res) => { const { e, a } = await accessOf(req); await repo().setEbookAccessRevoked(a.id, false); res.json({ readers: await readerDtos(e.id) }); }));
  app.post("/api/admin/ebooks/:id/readers/:aid/reset-devices", adm.books, h(async (req, res) => { const { e, a } = await accessOf(req); await repo().resetEbookDevices(a.id); res.json({ readers: await readerDtos(e.id) }); }));

  /** Admin preview of the uploaded file (same ranges as readers, no device count). */
  app.get(
    "/api/admin/ebooks/:id/data",
    adm.books,
    h(async (req, res) => {
      const e = await adminBook(String(req.params.id));
      if (!e.file_path) throw new HttpError(404, "errors.notFound");
      await sendRange(req, res, e);
    }),
  );


  // ── Team (owners only): staff live in `admins`; no env var decides who is staff ──
  const isRole = (v: unknown): v is AdminRole => v === "owner" || v === "admin" || v === "content";
  /** Never leave the panel without an active owner. */
  const assertKeepsAnOwner = async (target: AdminRow, next: { role?: AdminRole; active?: boolean }) => {
    const losesOwner = target.role === "owner" && target.active && ((next.role && next.role !== "owner") || next.active === false);
    if (!losesOwner) return;
    const owners = (await repo().listAdmins()).filter((a) => a.role === "owner" && a.active);
    if (owners.length <= 1) throw new HttpError(409, "errors.lastOwner");
  };

  app.get(
    "/api/admin/team",
    adm.team,
    gridHandler<AdminMember>("admins", {
      legacyKey: "admins",
      filename: "equipo",
      toDto: (rows: AdminRow[]) => rows.map(toAdminMember),
      csv: [["correo", (a) => a.email], ["nombre", (a) => [a.first_name, a.last_name].filter(Boolean).join(" ")], ["rol", (a) => a.role], ["activo", (a) => (a.active ? "si" : "no")], ["ultimo_acceso", (a) => a.last_login_at]],
    }),
  );

  app.post(
    "/api/admin/team",
    adm.team,
    h(async (req, res) => {
      const email = normalizeEmail(req.body?.email);
      if (!isValidEmail(email)) throw new HttpError(400, "validation.email");
      if (!isRole(req.body?.role)) throw new HttpError(400, "validation.role");
      const r = repo();
      if (await r.getAdminByEmail(email)) throw new HttpError(409, "errors.adminExists");
      const created = await r.createAdmin({ email, first_name: clampText(req.body?.first_name, 80) || null, last_name: clampText(req.body?.last_name, 80) || null, role: req.body.role, created_by: req.admin!.id });
      const inviter = [req.admin!.first_name, req.admin!.last_name].filter(Boolean).join(" ") || null;
      const t = tplAdminInvite({ firstName: created.first_name, role: created.role, invitedBy: inviter, loginUrl: `${APP_URL}/admin/entrar` });
      await deliverEmail(r, { to: email, subject: t.subject, html: t.html, template: "admin_invite" });
      res.status(201).json({ admin: toAdminMember(created) });
    }),
  );

  app.patch(
    "/api/admin/team/:id",
    adm.team,
    h(async (req, res) => {
      const r = repo();
      const target = await r.getAdminById(parseId(req.params.id));
      if (!target) throw new HttpError(404, "errors.notFound");
      const patch: { role?: AdminRole; active?: boolean; first_name?: string | null; last_name?: string | null } = {};
      if (req.body?.role !== undefined) {
        if (!isRole(req.body.role)) throw new HttpError(400, "validation.role");
        patch.role = req.body.role;
      }
      if (req.body?.active !== undefined) {
        if (typeof req.body.active !== "boolean") throw new HttpError(400, "validation.invalid");
        patch.active = req.body.active;
      }
      if (req.body?.first_name !== undefined) patch.first_name = clampText(req.body.first_name, 80) || null;
      if (req.body?.last_name !== undefined) patch.last_name = clampText(req.body.last_name, 80) || null;
      await assertKeepsAnOwner(target, patch);
      await r.updateAdmin(target.id, patch);
      // Deactivated staff are signed out everywhere right away.
      if (patch.active === false) await r.deleteAdminSessionsFor(target.id);
      res.json({ admin: toAdminMember((await r.getAdminById(target.id))!) });
    }),
  );


  app.get(
    "/api/admin/stats",
    adm.dashboard,
    h(async (_req, res) => {
      const now = new Date();
      res.json({ stats: await repo().adminStats(monthStartIso(now), now.toISOString()) });
    }),
  );

  app.get(
    "/api/admin/orders",
    adm.orders,
    gridHandler<Order>("orders", {
      legacyKey: "orders",
      filename: "pedidos",
      toDto: async (rows: OrderRow[]) => {
        const items = await repo().getOrderItems(rows.map((o) => o.id));
        return Promise.all(rows.map((o) => orderToDto(o, items.get(o.id) ?? [])));
      },
      csv: [
        ["pedido", (o) => o.order_number], ["fecha", (o) => o.created_at], ["estado", (o) => o.status], ["cliente", (o) => o.contact_name], ["correo", (o) => o.contact_email], ["telefono", (o) => o.contact_phone],
        ["productos", (o) => o.items.map((i) => i.name).join(" | ")], ["subtotal", (o) => money(o.subtotal_cents)], ["envio", (o) => money(o.shipping_cents)], ["descuento", (o) => money(o.discount_cents)], ["cupon", (o) => o.coupon_code], ["total", (o) => money(o.total_cents)],
        ["metodo", (o) => o.payment_method], ["pagado", (o) => o.paid_at], ["paqueteria", (o) => o.carrier], ["guia", (o) => o.tracking_number], ["factura_rfc", (o) => o.invoice?.rfc], ["factura_enviada", (o) => o.invoice_sent_at],
      ],
    }),
  );

  app.get(
    "/api/admin/orders/:id",
    adm.orders,
    h(async (req, res) => {
      const o = await repo().getOrder(parseId(req.params.id));
      if (!o) throw new HttpError(404, "errors.notFound");
      res.json({ order: await orderToDto(o) });
    }),
  );

  app.patch(
    "/api/admin/orders/:id",
    adm.orders,
    h(async (req, res) => {
      const r = repo();
      const id = parseId(req.params.id);
      const o = await r.getOrder(id);
      if (!o) throw new HttpError(404, "errors.notFound");
      const body = req.body as AdminOrderPatch;
      const patch: OrderPatch = {};
      if (body.notes !== undefined) patch.notes = clampText(body.notes, 2000) || null;
      if (body.invoice_sent !== undefined) patch.invoice_sent_at = body.invoice_sent ? new Date().toISOString() : null;
      let shippedNow = false;
      if (body.status && body.status !== o.status) {
        if (!canTransitionOrder(o.status, body.status)) throw new HttpError(409, "errors.invalidTransition");
        patch.status = body.status;
        if (body.status === "shipped") {
          const carrier = clampText(body.carrier, 60);
          const tracking = clampText(body.tracking_number, 80);
          if (!o.shipping) throw new HttpError(409, "errors.notPhysical");
          if (!carrier || !tracking) throw new HttpError(400, "validation.trackingRequired");
          Object.assign(patch, { carrier, tracking_number: tracking, shipped_at: new Date().toISOString() });
          shippedNow = true;
        }
      }
      await r.updateOrder(id, patch);
      const fresh = (await r.getOrder(id))!;
      const dto = await orderToDto(fresh);
      if (shippedNow) {
        const t = tplShipped({ order: dto });
        await deliverEmail(r, { to: fresh.contact_email, subject: t.subject, html: t.html, template: "order_shipped" });
      }
      res.json({ order: dto });
    }),
  );

  app.get(
    "/api/admin/bookings",
    adm.agenda,
    gridHandler<Booking>("bookings", {
      legacyKey: "bookings",
      filename: "citas",
      toDto: (rows: BookingRow[]) => rows.map(toBookingDto),
      csv: [["inicio", (b) => b.starts_at], ["fin", (b) => b.ends_at], ["servicio", (b) => b.product_name], ["cliente", (b) => b.customer_name], ["correo", (b) => b.customer_email], ["telefono", (b) => b.customer_phone], ["estado", (b) => b.status], ["objetivo", (b) => b.goal], ["reprogramaciones", (b) => b.reschedule_count]],
    }),
  );

  app.patch(
    "/api/admin/bookings/:id",
    adm.agenda,
    h(async (req, res) => {
      const r = repo();
      const b = await r.getBooking(parseId(req.params.id));
      if (!b) throw new HttpError(404, "errors.notFound");
      const to = req.body?.status as BookingStatus;
      if (!["completed", "cancelled", "no_show"].includes(to) || !canTransitionBooking(b.status, to)) throw new HttpError(409, "errors.invalidTransition");
      if (to === "cancelled") return res.json({ booking: toBookingDto(await cancelBookingAsAdmin(b, clampText(req.body?.reason, 255) || "Cancelada por Silvia", req.body?.notify !== false)) });
      await r.updateBooking(b.id, { status: to });
      res.json({ booking: toBookingDto((await r.getBooking(b.id))!) });
    }),
  );

  app.get(
    "/api/admin/availability",
    adm.agenda,
    h(async (_req, res) => {
      const r = repo();
      const now = new Date();
      const [rules, blocks] = await Promise.all([r.getAvailabilityRules(), r.listBlocks(now.toISOString(), new Date(now.getTime() + 365 * 86400_000).toISOString())]);
      res.json({ rules, blocks });
    }),
  );

  app.put(
    "/api/admin/availability",
    adm.agenda,
    h(async (req, res) => {
      const rules = validateAvailabilityRules(req.body?.rules);
      if (typeof rules === "string") throw new HttpError(400, rules);
      await repo().replaceAvailabilityRules(rules);
      res.json({ rules: await repo().getAvailabilityRules() });
    }),
  );

  /** Confirmed sessions overlapping any of `ranges` (sessions are short: look back one day). */
  const bookingsInside = async (ranges: Array<{ starts_at: string; ends_at: string }>) => {
    if (!ranges.length) return [];
    const min = Math.min(...ranges.map((x) => Date.parse(x.starts_at)));
    const max = Math.max(...ranges.map((x) => Date.parse(x.ends_at)));
    const rows = await repo().listBookings({ statuses: ["confirmed"], from: new Date(min - 86400_000).toISOString(), to: new Date(max).toISOString(), limit: 5000 });
    return rows.filter((bk) => ranges.some((x) => Date.parse(bk.starts_at) < Date.parse(x.ends_at) && Date.parse(bk.ends_at) > Date.parse(x.starts_at)));
  };
  /** Cancels as Silvia: status, reason, and (unless told not to) the usual cancellation email + .ics. */
  const cancelBookingAsAdmin = async (b: BookingRow, reason: string, notify: boolean) => {
    const r = repo();
    await r.updateBooking(b.id, { status: "cancelled", cancelled_at: new Date().toISOString(), cancel_reason: reason });
    const fresh = (await r.getBooking(b.id))!;
    if (notify) {
      const t = tplBookingChange({ kind: "cancelled", booking: toBookingDto(fresh), manageUrl: null, meetingUrl: null });
      await deliverEmail(r, { to: fresh.customer_email, subject: t.subject, html: t.html, template: "booking_cancelled", attachments: [bookingIcs(fresh, null, "CANCEL")] });
    }
    return fresh;
  };
  const BLOCK_CANCEL_REASON = "Silvia no estará disponible en ese horario";
  /** keep | cancel when sessions are inside; refuses to guess. */
  const resolveConflicts = async (rows: Array<{ starts_at: string; ends_at: string }>, decision: unknown) => {
    const conflicts = await bookingsInside(rows);
    if (conflicts.length && decision !== "keep" && decision !== "cancel") throw new HttpError(409, "errors.blockConflicts");
    return { conflicts, cancel: decision === "cancel" };
  };

  app.post(
    "/api/admin/availability/blocks/preview",
    adm.agenda,
    h(async (req, res) => {
      const rows = expandBlockInput(req.body, new Date(), { allowRepeat: !req.body?.id });
      if (typeof rows === "string") throw new HttpError(400, rows);
      const conflicts = await bookingsInside(rows);
      res.json({ occurrences: rows.length, conflicts: conflicts.map(toBookingDto) } satisfies BlockPreview);
    }),
  );

  app.post(
    "/api/admin/availability/blocks",
    adm.agenda,
    h(async (req: AuthedRequest, res) => {
      const rows = expandBlockInput(req.body, new Date());
      if (typeof rows === "string") throw new HttpError(400, rows);
      const { conflicts, cancel } = await resolveConflicts(rows, req.body?.conflicts);
      const r = repo();
      const ids = await r.createBlocks(rows, req.admin?.id ?? null);
      if (cancel) for (const bk of conflicts) await cancelBookingAsAdmin(bk, BLOCK_CANCEL_REASON, true);
      res.status(201).json({ blocks: rows.map((b, i) => ({ id: ids[i], ...b })), cancelled: cancel ? conflicts.length : 0 });
    }),
  );

  app.put(
    "/api/admin/availability/blocks/:id",
    adm.agenda,
    h(async (req, res) => {
      const r = repo();
      const id = parseId(req.params.id);
      const current = await r.getBlock(id);
      if (!current) throw new HttpError(404, "errors.notFound");
      const rows = expandBlockInput(req.body, new Date(), { allowRepeat: false, seriesId: current.series_id });
      if (typeof rows === "string") throw new HttpError(400, rows);
      const { conflicts, cancel } = await resolveConflicts(rows, req.body?.conflicts);
      await r.updateBlock(id, rows[0]);
      if (cancel) for (const bk of conflicts) await cancelBookingAsAdmin(bk, BLOCK_CANCEL_REASON, true);
      res.json({ block: { id, ...rows[0] }, cancelled: cancel ? conflicts.length : 0 });
    }),
  );

  app.delete(
    "/api/admin/availability/blocks/:id",
    adm.agenda,
    h(async (req, res) => {
      const r = repo();
      const id = parseId(req.params.id);
      const current = await r.getBlock(id);
      if (!current) throw new HttpError(404, "errors.notFound");
      if (req.query.scope === "series" && current.series_id) {
        const deleted = await r.deleteBlockSeries(current.series_id, current.starts_at);
        return res.json({ ok: true, deleted });
      }
      await r.deleteBlock(id);
      res.json({ ok: true, deleted: 1 });
    }),
  );

  // ── Owner calendar: everything on one timeline (layers follow the admin's role) ──
  app.get(
    "/api/admin/calendar",
    adm.agenda,
    h(async (req: AuthedRequest, res) => {
      const from = new Date(String(req.query.from || ""));
      const to = new Date(String(req.query.to || ""));
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || to <= from) throw new HttpError(400, "validation.invalidRange");
      if (to.getTime() - from.getTime() > 93 * 86400_000) throw new HttpError(400, "validation.rangeTooLong");
      const role = req.admin!.role;
      const layers: CalendarEventType[] = ["booking", "hold", "block"];
      if ((ADMIN_ROUTE_ROLES.orders as readonly string[]).includes(role)) layers.push("order");
      if ((ADMIN_ROUTE_ROLES.blog as readonly string[]).includes(role)) layers.push("post");
      const r = repo();
      const fromIso = from.toISOString();
      const toIsoV = to.toISOString();
      const [rules, blocks, bookings, orders, posts] = await Promise.all([
        r.getAvailabilityRules(),
        r.listBlocks(fromIso, toIsoV),
        r.listBookings({ from: new Date(from.getTime() - 86400_000).toISOString(), to: toIsoV, limit: 5000 }),
        layers.includes("order") ? r.listOrdersPaidBetween(fromIso, toIsoV, 2000) : Promise.resolve([] as OrderRow[]),
        layers.includes("post") ? r.listBlogCalendar(fromIso, toIsoV) : Promise.resolve([]),
      ]);
      const items = orders.length ? await r.getOrderItems(orders.map((o) => o.id)) : new Map<number, OrderItem[]>();
      const plus = (iso: string, min: number) => new Date(Date.parse(iso) + min * 60000).toISOString();
      const events: CalendarEvent[] = [
        ...bookings
          .filter((b) => b.status !== "expired" && Date.parse(b.ends_at) > from.getTime())
          .map((b): CalendarEvent => ({
            id: `booking-${b.id}`,
            type: b.status === "pending_payment" ? "hold" : "booking",
            ref_id: b.id,
            starts_at: b.starts_at,
            ends_at: b.ends_at,
            title: b.customer_name,
            subtitle: b.product_name,
            status: b.status,
            all_day: false,
            amount_cents: null,
            href: b.order_id && layers.includes("order") ? `/admin/pedidos/${b.order_id}` : null,
          })),
        ...blocks.map((b): CalendarEvent => ({ id: `block-${b.id}`, type: "block", ref_id: b.id, starts_at: b.starts_at, ends_at: b.ends_at, title: b.reason || "", subtitle: null, status: b.kind, all_day: b.all_day, amount_cents: null, href: null, series_id: b.series_id })),
        ...orders.map((o): CalendarEvent => ({
          id: `order-${o.id}`,
          type: "order",
          ref_id: o.id,
          starts_at: o.paid_at!,
          ends_at: plus(o.paid_at!, 30),
          title: `${o.order_number} · ${o.contact_name}`,
          subtitle: (items.get(o.id) ?? []).map((i) => (i.quantity > 1 ? `${i.quantity}× ${i.name}` : i.name)).join(", ") || null,
          status: o.status,
          all_day: false,
          amount_cents: o.total_cents,
          href: `/admin/pedidos/${o.id}`,
        })),
        ...posts.map((p): CalendarEvent => ({ id: `post-${p.id}`, type: "post", ref_id: p.id, starts_at: p.at, ends_at: plus(p.at, 30), title: p.title, subtitle: `/blog/${p.slug}`, status: p.status, all_day: false, amount_cents: null, href: `/admin/blog/${p.id}` })),
      ].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || a.id.localeCompare(b.id));
      res.json({ from: fromIso, to: toIsoV, events, rules, layers } satisfies CalendarResponse);
    }),
  );

  const leadsGrid = (forceCsv: boolean) =>
    gridHandler<ReturnType<typeof leadDto>>("leads", {
      legacyKey: "leads",
      // Same file name as the export always had (people may have scripts / bookmarks).
      filename: "leads",
      forceCsv,
      toDto: (rows: LeadRow[]) => rows.map(leadDto),
      csv: [["email", (l) => l.email], ["nombre", (l) => l.first_name], ["origen", (l) => l.source], ["estado", (l) => l.status], ["correos_enviados", (l) => l.nurture_step], ["confirmado", (l) => l.confirmed_at], ["creado", (l) => l.created_at]],
    });
  app.get("/api/admin/leads", adm.leads, leadsGrid(false));

  // Old export URL keeps working (same filters, same columns).
  app.get("/api/admin/leads.csv", adm.leads, leadsGrid(true));

  app.get(
    "/api/admin/messages",
    adm.messages,
    async (req: Request, res: Response, next: NextFunction) => {
      // ?type=corporate → company requests; anything else → contact form messages. Both report their "new" counts (tab badges).
      try {
        const type = req.query.type === "corporate" ? "corporate" : "contact";
        const now = new Date().toISOString();
        const countNew = async (e: GridEntity) => (await repo().grid(e, { q: "", filters: { status: "new" }, sort: "", dir: "desc", limit: 1, offset: 0, now })).total;
        const [newContact, newCorporate] = await Promise.all([countNew("contact"), countNew("corporate")]);
        res.set("X-New-Contact", String(newContact)).set("X-New-Corporate", String(newCorporate));
        messagesGrid[type](req, res, next);
      } catch (e) {
        next(e);
      }
    },
  );

  app.patch(
    "/api/admin/contact/:id",
    adm.messages,
    h(async (req, res) => {
      const status = req.body?.status;
      if (!["new", "replied", "archived"].includes(status)) throw new HttpError(400, "validation.status");
      if (!(await repo().updateContactMessage(parseId(req.params.id), status))) throw new HttpError(404, "errors.notFound");
      res.json({ ok: true });
    }),
  );

  app.patch(
    "/api/admin/corporate/:id",
    adm.messages,
    h(async (req, res) => {
      const status = req.body?.status;
      if (!["new", "quoted", "won", "lost", "archived"].includes(status)) throw new HttpError(400, "validation.status");
      if (!(await repo().updateCorporateRequest(parseId(req.params.id), status))) throw new HttpError(404, "errors.notFound");
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/admin/products",
    adm.coupons,
    h(async (_req, res) => {
      res.json({ products: await repo().listProducts() });
    }),
  );

  app.patch(
    "/api/admin/products/:sku",
    adm.prices,
    h(async (req, res) => {
      const r = repo();
      const sku = String(req.params.sku);
      if (!(await r.getProductBySku(sku))) throw new HttpError(404, "errors.notFound");
      const b = req.body as AdminProductPatch;
      const patch: AdminProductPatch = {};
      if (b.name !== undefined) {
        patch.name = clampText(b.name, 120);
        if (!patch.name) throw new HttpError(400, "validation.nameRequired");
      }
      if (b.description !== undefined) patch.description = clampText(b.description, 500) || null;
      if (b.price_cents !== undefined) {
        // Stripe's minimum charge in MXN is $10.
        if (!Number.isInteger(b.price_cents) || b.price_cents < 1000 || b.price_cents > 10_000_000) throw new HttpError(400, "validation.price");
        patch.price_cents = b.price_cents;
      }
      if (b.compare_at_cents !== undefined) patch.compare_at_cents = b.compare_at_cents == null ? null : Math.max(0, Math.trunc(Number(b.compare_at_cents)));
      if (b.features !== undefined) patch.features = (Array.isArray(b.features) ? b.features : []).map((f) => clampText(f, 120)).filter(Boolean).slice(0, 8);
      if (b.popular !== undefined) patch.popular = b.popular === true;
      if (b.active !== undefined) patch.active = b.active === true;
      await r.updateProduct(sku, patch);
      // Prices / names live in the prerendered pages' structured data: rebuild them.
      void requestRebuild(`product ${sku}`);
      res.json({ product: await r.getProductBySku(sku) });
    }),
  );

  app.get(
    "/api/admin/settings",
    adm.settings,
    h(async (_req, res) => {
      res.json({ settings: await readSettings() });
    }),
  );

  app.put(
    "/api/admin/settings",
    adm.settings,
    h(async (req, res) => {
      const values: Record<string, string> = {};
      for (const k of SETTING_KEYS) {
        if (req.body?.[k] === undefined) continue;
        const v = clampText(req.body[k], 500);
        if (k.endsWith("_url") || k.startsWith("social_")) {
          if (v && !/^https:\/\//.test(v)) throw new HttpError(400, "validation.url");
        }
        if (k === "booking_min_notice_hours" || k === "booking_max_days_ahead") {
          if (!/^\d{1,3}$/.test(v)) throw new HttpError(400, "validation.number");
        }
        if (k === "whatsapp_number" && v && !/^\d{10,15}$/.test(v.replace(/\D/g, ""))) throw new HttpError(400, "validation.phone");
        if ((k === "contact_email" || k === "admin_notify_email") && v && !v.split(",").every((e) => isValidEmail(normalizeEmail(e)))) throw new HttpError(400, "validation.email");
        values[k] = k === "whatsapp_number" ? v.replace(/\D/g, "") : v;
      }
      await repo().setSettings(values);
      forgetSettings();
      if (Object.keys(values).some((k) => k.startsWith("social_") || k === "contact_email" || k === "whatsapp_number")) void requestRebuild("settings");
      res.json({ settings: await readSettings() });
    }),
  );

  app.get(
    "/api/admin/coupons",
    adm.coupons,
    gridHandler<Coupon>("coupons", {
      legacyKey: "coupons",
      filename: "cupones",
      csv: [["codigo", (c) => c.code], ["descripcion", (c) => c.description], ["tipo", (c) => c.discount_type], ["valor", (c) => (c.discount_type === "fixed" ? money(c.discount_value) : c.discount_value)], ["usos", (c) => c.uses_count], ["max_usos", (c) => c.max_uses], ["vence", (c) => c.expires_at], ["activo", (c) => (c.active ? "si" : "no")]],
    }),
  );

  const saveCoupon = async (req: AuthedRequest, id: number | null) => {
    const r = repo();
    const v = validateCouponInput(req.body, (await r.listProducts()).map((p) => p.sku));
    if (!v.ok) throw new HttpError(400, v.error);
    const clash = await r.getCouponByCode(v.value.code);
    if (clash && clash.id !== id) throw new HttpError(409, "errors.couponCodeTaken");
    if (id && !(await r.getCoupon(id))) throw new HttpError(404, "errors.notFound");
    const newId = id ? ((await r.updateCoupon(id, v.value)), id) : await r.createCoupon(v.value);
    return (await r.getCoupon(newId))!;
  };

  app.post(
    "/api/admin/coupons",
    adm.coupons,
    h(async (req, res) => {
      res.status(201).json({ coupon: await saveCoupon(req, null) });
    }),
  );

  app.put(
    "/api/admin/coupons/:id",
    adm.coupons,
    h(async (req, res) => {
      res.json({ coupon: await saveCoupon(req, parseId(req.params.id)) });
    }),
  );

  app.delete(
    "/api/admin/coupons/:id",
    adm.coupons,
    h(async (req, res) => {
      const out = await repo().deleteCoupon(parseId(req.params.id));
      if (out === "not_found") throw new HttpError(404, "errors.notFound");
      if (out === "in_use") throw new HttpError(409, "errors.couponInUse");
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/admin/testimonials",
    adm.testimonials,
    gridHandler<Testimonial>("testimonials", {
      legacyKey: "testimonials",
      filename: "testimonios",
      csv: [["nombre", (x) => x.first_name], ["ciudad", (x) => x.city], ["testimonio", (x) => x.quote], ["permiso", (x) => (x.permission_confirmed ? "si" : "no")], ["publicado", (x) => (x.published ? "si" : "no")], ["orden", (x) => x.sort_order]],
    }),
  );

  app.post(
    "/api/admin/testimonials",
    adm.testimonials,
    h(async (req, res) => {
      const v = validateTestimonial(req.body);
      if (!v.ok) throw new HttpError(400, v.error);
      const id = await repo().createTestimonial(v.value);
      if (v.value.published) void requestRebuild("testimonial");
      res.status(201).json({ testimonial: { id, ...v.value } });
    }),
  );

  app.put(
    "/api/admin/testimonials/:id",
    adm.testimonials,
    h(async (req, res) => {
      const v = validateTestimonial(req.body);
      if (!v.ok) throw new HttpError(400, v.error);
      const id = parseId(req.params.id);
      if (!(await repo().updateTestimonial(id, v.value))) throw new HttpError(404, "errors.notFound");
      void requestRebuild("testimonial");
      res.json({ testimonial: { id, ...v.value } });
    }),
  );

  app.delete(
    "/api/admin/testimonials/:id",
    adm.testimonials,
    h(async (req, res) => {
      if (!(await repo().deleteTestimonial(parseId(req.params.id)))) throw new HttpError(404, "errors.notFound");
      void requestRebuild("testimonial");
      res.json({ ok: true });
    }),
  );

  app.get(
    "/api/admin/blog",
    adm.blog,
    gridHandler<BlogPostSummary>("posts", {
      legacyKey: "posts",
      filename: "blog",
      csv: [["titulo", (p) => p.title], ["slug", (p) => p.slug], ["categoria", (p) => p.category], ["estado", (p) => p.status], ["publicado", (p) => p.published_at], ["actualizado", (p) => p.updated_at]],
    }),
  );

  app.get(
    "/api/admin/blog/:id",
    adm.blog,
    h(async (req, res) => {
      const row = await repo().getBlogPost(parseId(req.params.id));
      if (!row) throw new HttpError(404, "errors.notFound");
      res.json({ post: await adminPostDto(row) });
    }),
  );

  const REVISIONS_KEPT = 30;
  /**
   * Create / update a post. Optimistic locking (expected_updated_at), a revision per manual save
   * (autosaves of drafts don't flood the history), old slug → 301, original publish date kept,
   * scheduled posts carry their go-live time as published_at.
   */
  const saveBlog = async (req: AuthedRequest, id: number | null) => {
    const v = validateBlogPost(req.body);
    if (!v.ok) throw new HttpError(400, v.error);
    const r = repo();
    const clash = await r.getBlogPostBySlug(v.value.slug);
    if (clash && clash.id !== id) throw new HttpError(409, "errors.slugTaken");
    const prev = id ? await r.getBlogPost(id) : null;
    if (id && !prev) throw new HttpError(404, "errors.notFound");
    if (prev && req.body?.expected_updated_at && new Date(req.body.expected_updated_at).getTime() !== new Date(prev.updated_at).getTime()) throw new HttpError(409, "errors.blogConflict");
    if (req.body?.autosave && v.value.status !== "draft") throw new HttpError(400, "errors.autosaveDraftOnly");
    if (v.value.cover_media_id && !(await r.getMedia(v.value.cover_media_id))) throw new HttpError(400, "validation.url");
    const published_at =
      v.value.status === "published" ? (prev?.status === "published" && prev.published_at) || new Date().toISOString()
      : v.value.status === "scheduled" ? v.value.scheduled_at
      : null;
    const value = { ...v.value, published_at };
    const newId = id ? ((await r.updateBlogPost(id, value)), id) : await r.createBlogPost(value);
    if (prev && prev.slug !== value.slug && isPostVisible(prev)) await r.recordSlugChange(prev.slug, value.slug, newId);
    if (!req.body?.autosave) {
      const { tags, ...rest } = value;
      await r.addBlogRevision(newId, { ...rest, tags: tags.map((t) => t.name) }, req.admin?.id ?? null, REVISIONS_KEPT);
    }
    if (isPostVisible(value) || (prev && isPostVisible(prev))) void requestRebuild("blog"); // home / blog teasers
    return adminPostDto((await r.getBlogPost(newId))!);
  };

  app.get(
    "/api/admin/blog/:id/revisions",
    adm.blog,
    h(async (req, res) => {
      const rows = await repo().listBlogRevisions(parseId(req.params.id));
      res.json({ revisions: rows.map((x) => ({ id: x.id, created_at: x.created_at, admin_name: x.admin_name, title: String(x.snapshot.title ?? "") })) satisfies BlogRevision[] });
    }),
  );

  app.get(
    "/api/admin/blog/:id/revisions/:rid",
    adm.blog,
    h(async (req, res) => {
      const rev = await repo().getBlogRevision(parseId(req.params.rid));
      if (!rev || rev.post_id !== parseId(req.params.id)) throw new HttpError(404, "errors.notFound");
      res.json({ snapshot: rev.snapshot });
    }),
  );

  // ── Media (editor + cover uploads): raw image bytes, optimized + stored in Vercel Blob ──
  app.post(
    "/api/admin/media",
    adm.blog,
    express.raw({ type: ["image/jpeg", "image/png", "image/webp", "image/avif", "image/heic", "image/heif"], limit: MEDIA_MAX_BYTES }),
    h(async (req, res) => {
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(415, "errors.imageType");
      let alt: string | null = null;
      try {
        alt = req.get("x-alt-text") ? decodeURIComponent(String(req.get("x-alt-text"))) : null;
      } catch {
        alt = null;
      }
      const media = await processImage(req.body, alt, req.admin?.id ?? null);
      res.status(201).json({ media: mediaDto(media) });
    }),
  );

  app.get(
    "/api/admin/media",
    adm.blog,
    h(async (_req, res) => {
      res.json({ media: (await repo().listMedia(60)).map(mediaDto) });
    }),
  );

  const BLOG_PREVIEW_DAYS = 7;
  /** Internal links in the article that lead nowhere (static pages, live posts and tag pages count). */
  const brokenInternalLinks = async (html: string, ownSlug: string): Promise<string[]> => {
    const r = repo();
    const out = new Set<string>();
    const statics = new Set([...SEO_SITEMAP.map(([path]) => path), "/agendar", "/capitulo-gratis", "/libro/comprar", "/entrar", "/cuenta"]);
    for (const m of html.matchAll(/<a href="([^"]+)"/g)) {
      const href = m[1].replace(/&amp;/g, "&");
      const site = /^https:\/\/(www\.)?silviamercadofinanzas\.com/.exec(href);
      if (!href.startsWith("/") && !site) continue;
      const path = (site ? href.slice(site[0].length) || "/" : href).split(/[?#]/)[0].replace(/\/+$/, "") || "/";
      if (statics.has(path) || path === "/blog" || /^\/blog\/tema\/[a-z0-9-]+$/.test(path)) continue;
      const slug = /^\/blog\/([a-z0-9-]+)$/.exec(path)?.[1];
      if (slug) {
        if (slug === ownSlug) continue;
        const p = await r.getBlogPostBySlug(slug);
        if (p && isPostVisible(p)) continue;
      }
      out.add(href);
    }
    return [...out].slice(0, 20);
  };

  /**
   * Preview the current editor state exactly as readers will see it, without saving the post. Stored as a
   * private, signed link (7 days, refreshed on every preview; one per post so a shared link stays current).
   */
  app.post(
    "/api/admin/blog/preview",
    adm.blog,
    h(async (req: AuthedRequest, res) => {
      const v = validateBlogPost({ ...req.body, status: "draft" });
      if (!v.ok) throw new HttpError(400, v.error);
      const r = repo();
      const postId = Number.isInteger(req.body?.post_id) && req.body.post_id > 0 ? Number(req.body.post_id) : null;
      const prev = postId ? await r.getBlogPost(postId) : null;
      if (postId && !prev) throw new HttpError(404, "errors.notFound");
      const media = v.value.cover_media_id ? await r.getMedia(v.value.cover_media_id) : null;
      const now = new Date().toISOString();
      const w = v.value;
      const post: BlogPost = {
        id: postId ?? 0, slug: w.slug, title: w.title, excerpt: w.excerpt, body_md: "", body_html: w.body_html, category: w.category, cover_url: w.cover_url, cover_alt: w.cover_alt,
        cover: media ? mediaDto(media) : null, cta: w.cta, status: prev?.status ?? "draft", published_at: prev?.published_at ?? now, scheduled_at: prev?.scheduled_at ?? null, updated_at: now,
        seo_title: w.seo_title, seo_description: w.seo_description, focus_keyword: w.focus_keyword, tags: w.tags, word_count: w.word_count, reading_minutes: w.reading_minutes, toc: tocFromHtml(w.body_html),
      };
      const related = await Promise.all((await r.relatedBlogPosts({ id: postId ?? 0, category: w.category, tags: w.tags }, now, 3)).map(blogSummaryDto));
      const expires_at = new Date(Date.now() + BLOG_PREVIEW_DAYS * 86400_000).toISOString();
      const id = await r.saveBlogPreview({ post_id: postId, payload: JSON.stringify({ post, related, seo: blogPostSeo(post) }), created_by: req.admin?.id ?? null, expires_at });
      res.json({ url: `/vista-previa/${blogPreviewToken(id)}`, expires_at, broken_links: await brokenInternalLinks(w.body_html, w.slug) } satisfies BlogPreviewLink);
    }),
  );

  app.post(
    "/api/admin/blog",
    adm.blog,
    h(async (req, res) => {
      res.status(201).json({ post: await saveBlog(req, null) });
    }),
  );

  app.put(
    "/api/admin/blog/:id",
    adm.blog,
    h(async (req, res) => {
      res.json({ post: await saveBlog(req, parseId(req.params.id)) });
    }),
  );

  app.delete(
    "/api/admin/blog/:id",
    adm.blog,
    h(async (req, res) => {
      if (!(await repo().deleteBlogPost(parseId(req.params.id)))) throw new HttpError(404, "errors.notFound");
      res.json({ ok: true });
    }),
  );

  // ── Cron (Vercel sends Authorization: Bearer $CRON_SECRET) ──
  const cronAuth = (req: Request, res: Response, next: NextFunction) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) return res.status(401).json({ error: "errors.unauthorized" });
    next();
  };

  app.get(
    "/api/cron/booking-reminders",
    cronAuth,
    h(async (_req, res) => {
      const now = new Date();
      const expired = await expireStaleHolds(now);
      const reminders = await runBookingReminders(now);
      // Scheduled posts are already visible once due (queries check scheduled_at); this makes it official.
      const published = await repo().publishDueBlogPosts(now.toISOString());
      await repo().purgeBlogPreviews(now.toISOString());
      if (published) void requestRebuild("blog-scheduled");
      res.json({ ok: true, reminders, expired, published });
    }),
  );

  app.get(
    "/api/cron/daily",
    cronAuth,
    h(async (_req, res) => {
      const now = new Date();
      const nurture = await runNurture(now);
      await repo().purgeExpiredAuth(now.toISOString());
      res.json({ ok: true, nurture });
    }),
  );

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "errors.notFound" });
  });

  // ── HTML pages (vercel.json sends every page here). One gate for the "Próximamente" lock that doesn't
  //    depend on edge middleware: comingSoonGuard above already answered locked visitors with the teaser. ──
  app.get(/^\/(?!api\/).*/, (req, res) => {
    const file = pageFileFor(req.path);
    const html = readDistHtml(file.name);
    if (!html) return res.status(404).type("text/plain").send("Not found");
    // While the lock is on, only previewers get here: never let the CDN cache (and leak) the real page.
    const cache = comingSoonOn() ? "private, no-store" : file.cache;
    res.status(file.status).set({ "Content-Type": "text/html; charset=utf-8", "Cache-Control": cache, ...(file.noindex ? { "X-Robots-Tag": "noindex, nofollow" } : {}) }).send(html);
  });


  // Friendly errors: HttpError keys pass through; everything else is a generic 500 (logged).
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.key });
    if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "errors.invalidJson" });
    if (err?.type === "entity.too.large") return res.status(413).json({ error: "errors.tooLarge" });
    if (err?.status === 503 && err?.key) return res.status(503).json({ error: err.key });
    console.error("[api] unhandled:", err?.message ?? err);
    res.status(500).json({ error: "errors.server" });
  });

  return app;
}

const app = buildApp();

export function createServer(): Express {
  return buildApp();
}

export default function handler(req: Request, res: Response) {
  return app(req as any, res as any);
}

/** Test helpers (pure functions are exported above). */
export const __test = { readSettings, forgetSettings, availabilityFor, finalizePaidOrder, orderToDto, stripePayments };
