import { describe, expect, it } from "vitest";
import {
  addDaysToDate,
  buildIcs,
  canChangeBooking,
  canTransitionBooking,
  canTransitionOrder,
  computeSlots,
  formatMXN,
  isValidEmail,
  isValidRfc,
  localDate,
  normalizeMxPhone,
  slugify,
  tplBookingChange,
  tplFreeChapter,
  tplLeadConfirm,
  tplNurture,
  tplOrderConfirmation,
  tplOtp,
  tplShipped,
  tzOffsetMinutes,
  validateAvailabilityRules,
  validateBlogPost,
  validateCheckout,
  validateContact,
  validateCorporate,
  validateInvoice,
  validateShipping,
  validateTestimonial,
  zonedToUtc,
  NURTURE_STEPS,
} from "./index";
import type { Order, Product } from "../shared/api";

const product = (over: Partial<Product> = {}): Product => ({
  id: 1,
  sku: "book-digital",
  kind: "book",
  name: "Edición Digital",
  description: null,
  price_cents: 2900,
  compare_at_cents: null,
  billing: "one_time",
  duration_min: null,
  is_physical: false,
  includes_digital: true,
  includes_session_sku: null,
  features: [],
  popular: false,
  active: true,
  sort_order: 1,
  ...over,
});

const okContact = { first_name: "Ana", last_name: "López", phone: "55 1234 5678" };

describe("money + text", () => {
  it("formats MXN without decimals for whole pesos", () => {
    expect(formatMXN(2900)).toBe("$29 MXN");
    expect(formatMXN(199700)).toBe("$1,997 MXN");
    expect(formatMXN(2950)).toBe("$29.50 MXN");
  });
  it("slugifies Spanish titles", () => {
    expect(slugify("¿Cómo ahorrar en 2027? Guía práctica")).toBe("como-ahorrar-en-2027-guia-practica");
  });
  it("validates emails", () => {
    expect(isValidEmail("ana@example.com")).toBe(true);
    expect(isValidEmail("ana@example")).toBe(false);
    expect(isValidEmail("ana example.com")).toBe(false);
  });
});

describe("Mexican data", () => {
  it("normalizes phones to +52 and rejects bad ones", () => {
    expect(normalizeMxPhone("55 1234 5678")).toBe("+525512345678");
    expect(normalizeMxPhone("+52 55 1234 5678")).toBe("+525512345678");
    expect(normalizeMxPhone("521 55 1234 5678")).toBe("+525512345678");
    expect(normalizeMxPhone("12345")).toBeNull();
    expect(normalizeMxPhone("0512345678")).toBeNull();
  });
  it("validates RFC for personas físicas and morales", () => {
    expect(isValidRfc("GOMT800101AB1")).toBe(true);
    expect(isValidRfc("ABC010101AB1")).toBe(true);
    expect(isValidRfc("GOMT801301AB1")).toBe(false);
    expect(isValidRfc("XX")).toBe(false);
  });
  it("validates invoice data with SAT catalogs", () => {
    const good = { rfc: "gomt800101ab1", legal_name: "Tonatiuh Gómez", tax_regime: "612", postal_code: "06700", cfdi_use: "g03" };
    const v = validateInvoice(good);
    expect(v.ok && v.value.rfc).toBe("GOMT800101AB1");
    expect(v.ok && v.value.cfdi_use).toBe("G03");
    expect(validateInvoice({ ...good, tax_regime: "999" })).toEqual({ ok: false, error: "validation.taxRegime" });
    expect(validateInvoice({ ...good, postal_code: "123" })).toEqual({ ok: false, error: "validation.postalCode" });
  });
  it("requires a complete shipping address", () => {
    expect(validateShipping({ street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "06000" }).ok).toBe(true);
    expect(validateShipping({ street: "Reforma" })).toEqual({ ok: false, error: "validation.shippingRequired" });
    expect(validateShipping({ street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "6000" })).toEqual({ ok: false, error: "validation.postalCode" });
  });
});

describe("validateCheckout", () => {
  it("requires terms, names and a valid phone", () => {
    expect(validateCheckout(product(), { contact: okContact }, null)).toEqual({ ok: false, error: "validation.acceptTerms" });
    expect(validateCheckout(product(), { accept_terms: true, contact: { ...okContact, last_name: "" } }, null)).toEqual({ ok: false, error: "validation.nameRequired" });
    expect(validateCheckout(product(), { accept_terms: true, contact: { ...okContact, phone: "123" } }, null)).toEqual({ ok: false, error: "validation.phone" });
  });
  it("needs shipping only for physical editions", () => {
    expect(validateCheckout(product(), { accept_terms: true, contact: okContact }, null).ok).toBe(true);
    expect(validateCheckout(product({ is_physical: true }), { accept_terms: true, contact: okContact }, null)).toEqual({ ok: false, error: "validation.shippingRequired" });
  });
  it("needs a slot when the product includes a session", () => {
    expect(validateCheckout(product({ kind: "service" }), { accept_terms: true, contact: okContact }, 60)).toEqual({ ok: false, error: "validation.slotRequired" });
    const v = validateCheckout(product({ kind: "service" }), { accept_terms: true, contact: okContact, starts_at: "2030-01-07T17:00:00.000Z" }, 60);
    expect(v.ok && v.value.starts_at).toBe("2030-01-07T17:00:00.000Z");
  });
  it("validates invoice only when requested", () => {
    expect(validateCheckout(product(), { accept_terms: true, contact: okContact, needs_invoice: true, invoice: { rfc: "bad" } as any }, null)).toEqual({ ok: false, error: "validation.rfc" });
    expect(validateCheckout(product(), { accept_terms: true, contact: okContact, needs_invoice: false, invoice: { rfc: "bad" } as any }, null).ok).toBe(true);
  });
});

describe("time zones", () => {
  it("Mexico City is UTC-6 (no DST since 2022)", () => {
    expect(tzOffsetMinutes(new Date("2027-07-01T12:00:00Z"))).toBe(-360);
    expect(tzOffsetMinutes(new Date("2027-01-15T12:00:00Z"))).toBe(-360);
  });
  it("converts local wall time to UTC and back", () => {
    const d = zonedToUtc("2027-03-10", "10:30");
    expect(d.toISOString()).toBe("2027-03-10T16:30:00.000Z");
    expect(localDate(new Date("2027-03-11T05:30:00Z"))).toBe("2027-03-10");
  });
  it("isRealDate rejects impossible calendar dates", async () => {
    const { isRealDate } = await import("./index");
    expect(isRealDate("2028-02-29")).toBe(true);
    expect(isRealDate("2027-02-29")).toBe(false);
    expect(isRealDate("2027-13-01")).toBe(false);
    expect(isRealDate("2027-1-01")).toBe(false);
    expect(isRealDate(undefined)).toBe(false);
  });
  it("adds days across month boundaries", () => {
    expect(addDaysToDate("2027-01-31", 1)).toBe("2027-02-01");
  });
});

describe("computeSlots", () => {
  const rules = [{ weekday: 3, start_time: "10:00", end_time: "12:00" }]; // Wednesdays
  const base = { rules, blocks: [], busy: [], fromDate: "2027-03-10", days: 1, durationMin: 60, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 24, maxDaysAhead: 60 };

  it("lists 30-minute grid starts that fit the window", () => {
    const [day] = computeSlots(base);
    expect(day.date).toBe("2027-03-10");
    expect(day.slots).toEqual(["2027-03-10T16:00:00.000Z", "2027-03-10T16:30:00.000Z", "2027-03-10T17:00:00.000Z"]);
  });
  it("skips busy ranges and blocks (overlap, not touch)", () => {
    const [day] = computeSlots({ ...base, busy: [{ starts_at: "2027-03-10T16:30:00Z", ends_at: "2027-03-10T17:00:00Z" }] });
    expect(day.slots).toEqual(["2027-03-10T17:00:00.000Z"]);
    const [blocked] = computeSlots({ ...base, blocks: [{ starts_at: "2027-03-10T00:00:00Z", ends_at: "2027-03-11T00:00:00Z" }] });
    expect(blocked.slots).toEqual([]);
  });
  it("respects minimum notice and the booking horizon", () => {
    const [soon] = computeSlots({ ...base, now: new Date("2027-03-09T17:00:00Z") });
    expect(soon.slots).toEqual(["2027-03-10T17:00:00.000Z"]);
    const [far] = computeSlots({ ...base, now: new Date("2026-01-01T00:00:00Z") });
    expect(far.slots).toEqual([]);
  });
  it("returns empty days when there are no rules", () => {
    expect(computeSlots({ ...base, rules: [], days: 3 }).map((d) => d.slots.length)).toEqual([0, 0, 0]);
  });
});

describe("availability rules", () => {
  it("accepts valid rules and rejects overlaps / bad times", () => {
    expect(validateAvailabilityRules([{ weekday: 1, start_time: "10:00", end_time: "14:00" }, { weekday: 1, start_time: "16:00", end_time: "18:00" }])).toHaveLength(2);
    expect(validateAvailabilityRules([{ weekday: 1, start_time: "10:00", end_time: "14:00" }, { weekday: 1, start_time: "13:00", end_time: "18:00" }])).toBe("validation.overlappingRules");
    expect(validateAvailabilityRules([{ weekday: 7, start_time: "10:00", end_time: "14:00" }])).toBe("validation.invalidRules");
    expect(validateAvailabilityRules([{ weekday: 1, start_time: "14:00", end_time: "10:00" }])).toBe("validation.invalidRules");
    expect(validateAvailabilityRules("nope")).toBe("validation.invalidRules");
  });
});

describe("state machines", () => {
  it("orders", () => {
    expect(canTransitionOrder("pending", "paid")).toBe(true);
    expect(canTransitionOrder("expired", "paid")).toBe(true);
    expect(canTransitionOrder("paid", "shipped")).toBe(true);
    expect(canTransitionOrder("shipped", "pending")).toBe(false);
    expect(canTransitionOrder("refunded", "paid")).toBe(false);
  });
  it("bookings", () => {
    expect(canTransitionBooking("pending_payment", "confirmed")).toBe(true);
    expect(canTransitionBooking("confirmed", "completed")).toBe(true);
    expect(canTransitionBooking("cancelled", "confirmed")).toBe(false);
  });
  it("only confirmed bookings with enough notice can change", () => {
    const now = new Date("2027-03-01T12:00:00Z");
    expect(canChangeBooking({ status: "confirmed", starts_at: "2027-03-02T12:00:00Z" }, now, 24)).toBe(true);
    expect(canChangeBooking({ status: "confirmed", starts_at: "2027-03-02T11:59:00Z" }, now, 24)).toBe(false);
    expect(canChangeBooking({ status: "cancelled", starts_at: "2027-04-02T12:00:00Z" }, now, 24)).toBe(false);
  });
});

describe("forms", () => {
  it("contact", () => {
    expect(validateContact({ name: "Ana", email: "ana@example.com", topic: "libro", message: "Hola, quiero saber más" }).ok).toBe(true);
    expect(validateContact({ name: "Ana", email: "ana@example.com", topic: "spam", message: "Hola, quiero saber más" })).toEqual({ ok: false, error: "validation.topic" });
    expect(validateContact({ name: "Ana", email: "ana@example.com", topic: "libro", message: "corto" })).toEqual({ ok: false, error: "validation.messageShort" });
  });
  it("corporate", () => {
    const good = { company: "ACME", contact_name: "Luis", email: "luis@example.com", employees_range: "51-200", format: "en_linea", topics: ["Ahorro", ""], city: "Monterrey" };
    const v = validateCorporate(good);
    expect(v.ok && v.value.topics).toEqual(["Ahorro"]);
    expect(validateCorporate({ ...good, employees_range: "9000" })).toEqual({ ok: false, error: "validation.employees" });
  });
  it("blog posts (basic validation; the full pipeline is in api/blog.test.ts)", () => {
    const body = `<p>${"palabra ".repeat(40)}</p>`;
    const v = validateBlogPost({ title: "Ahorro básico", excerpt: "Resumen", body_html: body, category: "ahorro", status: "published" });
    expect(v.ok && v.value.slug).toBe("ahorro-basico");
    expect(validateBlogPost({ title: "X", excerpt: "Y", body_html: body, category: "cripto" })).toEqual({ ok: false, error: "validation.category" });
    expect(validateBlogPost({ title: "X", excerpt: "Y", body_html: body, category: "ahorro", cover_url: "javascript:alert(1)" })).toEqual({ ok: false, error: "validation.url" });
  });
  it("testimonials can't go live without permission", () => {
    expect(validateTestimonial({ first_name: "Ana", quote: "Me cambió la vida financiera", published: true })).toEqual({ ok: false, error: "validation.testimonialPermission" });
    expect(validateTestimonial({ first_name: "Ana", quote: "Me cambió la vida financiera", published: true, permission_confirmed: true }).ok).toBe(true);
  });
});

describe("ICS", () => {
  it("builds a valid VEVENT in UTC", () => {
    const ics = buildIcs({ uid: "booking-1", startsAt: "2027-03-10T16:00:00.000Z", endsAt: "2027-03-10T17:00:00.000Z", title: "Plan, con Silvia", description: "Línea 1\nLínea 2", url: "https://meet.example.com/x" });
    expect(ics).toContain("DTSTART:20270310T160000Z");
    expect(ics).toContain("DTEND:20270310T170000Z");
    expect(ics).toContain("SUMMARY:Plan\\, con Silvia");
    expect(ics).toContain("DESCRIPTION:Línea 1\\nLínea 2");
    expect(ics.split("\r\n")[0]).toBe("BEGIN:VCALENDAR");
  });
});

describe("email templates", () => {
  const order: Order = {
    id: 1, order_number: "SM-ABC123", kind: "book", status: "paid", currency: "MXN", ebooks: [], subtotal_cents: 4700, shipping_cents: 0, total_cents: 4700, discount_cents: 0, coupon_code: null,
    contact_name: "Ana <b>López</b>", contact_email: "ana@example.com", contact_phone: "+525512345678",
    shipping: { street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "06000" },
    carrier: "DHL", tracking_number: "123", shipped_at: null, needs_invoice: false, invoice: null, invoice_sent_at: null, payment_method: "card", paid_at: null, notes: null,
    items: [{ sku: "book-physical", name: "Edición Física", unit_price_cents: 4700, quantity: 1 }], booking: null, downloads: [{ format: "pdf", available: true }], created_at: "2027-01-01T00:00:00Z",
  };
  const all = [
    tplOtp({ code: "123456", actor: "customer" }),
    tplLeadConfirm({ firstName: "Ana", confirmUrl: "https://x", source: "free_chapter" }),
    tplFreeChapter({ firstName: "Ana", chapterUrl: null, unsubscribeUrl: "https://x" }),
    tplOrderConfirmation({ order, downloadLinks: [{ format: "pdf", url: "https://x/pdf" }], manageUrl: null, meetingUrl: null }),
    tplShipped({ order }),
    tplBookingChange({ kind: "reminder", booking: { id: 1, user_id: 1, product_id: 1, product_name: "Plan", order_id: 1, starts_at: "2027-03-10T16:00:00Z", ends_at: "2027-03-10T17:00:00Z", status: "confirmed", goal: null, meeting_url: null, reschedule_count: 0, created_at: "" }, manageUrl: "https://x", meetingUrl: "https://meet" }),
    ...NURTURE_STEPS.map((_, i) => tplNurture(i + 1, { firstName: "Ana", unsubscribeUrl: "https://x" })),
  ];
  it("never use long dashes in customer copy", () => {
    for (const t of all) {
      expect(t.subject).not.toContain(" — ");
      expect(t.html).not.toContain(" — ");
    }
  });
  it("escape customer-provided text", () => {
    const html = tplOrderConfirmation({ order, downloadLinks: [], manageUrl: null, meetingUrl: null }).html;
    expect(html).not.toContain("<b>López</b>");
    expect(html).toContain("Hola, Ana:");
  });
  it("include the OTP code in the subject and the body", () => {
    const t = tplOtp({ code: "654321", actor: "admin" });
    expect(t.subject.startsWith("654321")).toBe(true);
    expect(t.html).toContain("654321");
  });
  it("every price is shown in MXN", () => {
    expect(tplOrderConfirmation({ order, downloadLinks: [], manageUrl: null, meetingUrl: null }).html).toContain("$47 MXN");
  });
});

describe("edge cases: time, money, Mexican data", () => {
  it("evening slots in Mexico City cross UTC midnight but belong to the local day", () => {
    const [day] = computeSlots({ rules: [{ weekday: 3, start_time: "17:00", end_time: "20:00" }], blocks: [], busy: [], fromDate: "2027-03-10", days: 1, durationMin: 60, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 0, maxDaysAhead: 60 });
    expect(day.slots).toContain("2027-03-11T01:00:00.000Z"); // 19:00 local Wednesday
    expect(day.slots.at(-1)).toBe("2027-03-11T01:00:00.000Z");
    expect(localDate(new Date("2027-03-11T01:00:00Z"))).toBe("2027-03-10");
  });
  it("a slot ending exactly when the window closes fits; one minute over doesn't", () => {
    const base = { blocks: [], busy: [], fromDate: "2027-03-10", days: 1, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 0, maxDaysAhead: 60 };
    expect(computeSlots({ ...base, rules: [{ weekday: 3, start_time: "10:00", end_time: "11:00" }], durationMin: 60 })[0].slots).toHaveLength(1);
    expect(computeSlots({ ...base, rules: [{ weekday: 3, start_time: "10:00", end_time: "10:59" }], durationMin: 60 })[0].slots).toHaveLength(0);
  });
  it("windows starting off the 30-minute grid round up", () => {
    const [day] = computeSlots({ rules: [{ weekday: 3, start_time: "10:10", end_time: "12:00" }], blocks: [], busy: [], fromDate: "2027-03-10", days: 1, durationMin: 30, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 0, maxDaysAhead: 60 });
    expect(day.slots[0]).toBe("2027-03-10T16:30:00.000Z");
  });
  it("split days (morning + afternoon) don't create slots in the gap and never duplicate", () => {
    const rules = [{ weekday: 3, start_time: "10:00", end_time: "11:00" }, { weekday: 3, start_time: "16:00", end_time: "17:00" }];
    const [day] = computeSlots({ rules, blocks: [], busy: [], fromDate: "2027-03-10", days: 1, durationMin: 30, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 0, maxDaysAhead: 60 });
    expect(day.slots).toEqual(["2027-03-10T16:00:00.000Z", "2027-03-10T16:30:00.000Z", "2027-03-10T22:00:00.000Z", "2027-03-10T22:30:00.000Z"]);
    expect(new Set(day.slots).size).toBe(day.slots.length);
  });
  it("adjacent bookings (end == start) don't block each other", () => {
    const [day] = computeSlots({ rules: [{ weekday: 3, start_time: "10:00", end_time: "12:00" }], blocks: [], busy: [{ starts_at: "2027-03-10T16:00:00Z", ends_at: "2027-03-10T17:00:00Z" }], fromDate: "2027-03-10", days: 1, durationMin: 60, now: new Date("2027-03-01T00:00:00Z"), minNoticeHours: 0, maxDaysAhead: 60 });
    expect(day.slots).toEqual(["2027-03-10T17:00:00.000Z"]);
  });
  it("zonedToUtc works for zones with DST (never hard-coded offsets)", () => {
    expect(zonedToUtc("2027-07-01", "10:00", "America/New_York").toISOString()).toBe("2027-07-01T14:00:00.000Z");
    expect(zonedToUtc("2027-01-15", "10:00", "America/New_York").toISOString()).toBe("2027-01-15T15:00:00.000Z");
  });
  it("money formatting extremes", () => {
    expect(formatMXN(0)).toBe("$0 MXN");
    expect(formatMXN(1)).toBe("$0.01 MXN");
    expect(formatMXN(10_000_000)).toBe("$100,000 MXN");
  });
  it("phones with dashes, dots and parentheses", () => {
    expect(normalizeMxPhone("(55) 1234-5678")).toBe("+525512345678");
    expect(normalizeMxPhone("55.1234.5678")).toBe("+525512345678");
    expect(normalizeMxPhone("+1 555 123 4567")).toBeNull();
    expect(normalizeMxPhone(null)).toBeNull();
  });
  it("RFC with Ñ and & (valid SAT characters)", () => {
    expect(isValidRfc("ÑAÑO800101AB1")).toBe(true);
    expect(isValidRfc("A&B010101AB1")).toBe(true);
    expect(isValidRfc(" gomt800101ab1 ")).toBe(true);
  });
  it("emails: plus addressing ok, spaces / missing TLD / too long rejected", () => {
    expect(isValidEmail("ana+libro@example.com")).toBe(true);
    expect(isValidEmail(`${"a".repeat(190)}@example.com`)).toBe(false);
  });
  it("slugify handles emoji, ñ and empty input", () => {
    expect(slugify("Año nuevo 🎉 finanzas")).toBe("ano-nuevo-finanzas");
    expect(slugify("🎉")).toBe("");
  });
  it("blog with emoji-only title is rejected (no empty slug)", () => {
    expect(validateBlogPost({ title: "🎉", excerpt: "x", body_md: "y", category: "ahorro" })).toEqual({ ok: false, error: "validation.titleRequired" });
  });
  it("availability rules accept HH:MM:SS from the DB and reject 24:00", () => {
    expect(validateAvailabilityRules([{ weekday: 1, start_time: "10:00:00", end_time: "14:00:00" }])).toHaveLength(1);
    expect(validateAvailabilityRules([{ weekday: 1, start_time: "10:00", end_time: "24:00" }])).toBe("validation.invalidRules");
  });
  it("ICS escapes backslashes and semicolons; cancel uses METHOD:CANCEL", () => {
    const ics = buildIcs({ uid: "b", startsAt: "2027-03-10T16:00:00Z", endsAt: "2027-03-10T17:00:00Z", title: "a;b\\c", description: "", method: "CANCEL", sequence: 2 });
    expect(ics).toContain(String.raw`SUMMARY:a\;b\\c`);
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
    expect(ics).toContain("SEQUENCE:2");
  });
});

describe("validator branches", () => {
  const inv = { rfc: "GOMT800101AB1", legal_name: "Ana", tax_regime: "612", postal_code: "06700", cfdi_use: "G03" };
  it("invoice", () => {
    expect(validateInvoice({ ...inv, legal_name: " " })).toEqual({ ok: false, error: "validation.legalName" });
    expect(validateInvoice({ ...inv, cfdi_use: "Z99" })).toEqual({ ok: false, error: "validation.cfdiUse" });
    expect(validateInvoice(undefined)).toEqual({ ok: false, error: "validation.rfc" });
  });
  it("contact", () => {
    expect(validateContact({ email: "a@example.com", topic: "otro", message: "mensaje largo" })).toEqual({ ok: false, error: "validation.nameRequired" });
    expect(validateContact({ name: "A", email: "x", topic: "otro", message: "mensaje largo" })).toEqual({ ok: false, error: "validation.email" });
  });
  it("corporate", () => {
    const ok = { company: "ACME", contact_name: "L", email: "l@example.com", employees_range: "1-50", format: "platica", city: "X" };
    expect(validateCorporate({ ...ok, company: "" })).toEqual({ ok: false, error: "validation.companyRequired" });
    expect(validateCorporate({ ...ok, contact_name: "" })).toEqual({ ok: false, error: "validation.nameRequired" });
    expect(validateCorporate({ ...ok, email: "x" })).toEqual({ ok: false, error: "validation.email" });
    expect(validateCorporate({ ...ok, format: "x" })).toEqual({ ok: false, error: "validation.format" });
    expect(validateCorporate({ ...ok, city: "" })).toEqual({ ok: false, error: "validation.cityRequired" });
    expect(validateCorporate({ ...ok, topics: Array.from({ length: 20 }, (_, i) => `t${i}`) }).ok && (validateCorporate({ ...ok, topics: Array.from({ length: 20 }, (_, i) => `t${i}`) }) as any).value.topics).toHaveLength(10);
    expect((validateCorporate({ ...ok, tentative_date: "2030-02-30" }) as any).value.tentative_date).toBeUndefined();
  });
  it("testimonial", () => {
    expect(validateTestimonial({ quote: "Una cita suficientemente larga" })).toEqual({ ok: false, error: "validation.nameRequired" });
    expect((validateTestimonial({ first_name: "A", quote: "Una cita suficientemente larga", sort_order: "abc" }) as any).value.sort_order).toBe(0);
  });
});
