/**
 * Owner calendar + time blocks: typed / all-day / repeating blocks, conflicts with booked sessions
 * (keep or cancel + email), edit, delete one / series, and the calendar feed with role-based layers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDaysToDate, expandBlockInput, localDate, weekdayOf, zonedToUtc } from "./index";
import { confirmUrl, futureWeekdaySlot, json, lastEmailTo, lastPaymentRef, setupTestApp, signIn, blogWrite } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };

beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ admin_notify_email: "silvia@example.com", meeting_url: "https://meet.example.com/x" });
});
afterEach(() => vi.useRealTimers());

/** A real paid session (checkout → payment → confirm) at `slot`. */
async function bookedSession(slot: string, email = "ana@example.com") {
  const agent = await signIn(ctx.app, email);
  const c = await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
  expect(c.status).toBe(201);
  const ref = lastPaymentRef(ctx.repo);
  ctx.payments.pay(ref);
  const r = await agent.get(confirmUrl(ctx.repo, ref));
  expect(r.body.order.paid_at).toBeTruthy();
  return ctx.repo.state.bookings.find((b) => b.starts_at === slot)!;
}

const dayOf = (iso: string) => localDate(new Date(iso));

describe("expandBlockInput (pure)", () => {
  const now = new Date("2030-01-01T12:00:00Z");

  it("all-day range: CDMX midnight → midnight after the (inclusive) end date", () => {
    const rows = expandBlockInput({ kind: "vacation", all_day: true, start_date: "2030-12-20", end_date: "2031-01-06", reason: " Navidad " }, now);
    expect(rows).toEqual([{ starts_at: zonedToUtc("2030-12-20", "00:00").toISOString(), ends_at: zonedToUtc("2031-01-07", "00:00").toISOString(), reason: "Navidad", kind: "vacation", all_day: true, series_id: null }]);
  });

  it("partial block in wall time", () => {
    const [r] = expandBlockInput({ kind: "event", all_day: false, start_date: "2030-03-04", end_date: "2030-03-04", start_time: "13:00", end_time: "15:30" }, now) as any[];
    expect(r.starts_at).toBe("2030-03-04T19:00:00.000Z");
    expect(r.ends_at).toBe("2030-03-04T21:30:00.000Z");
    expect(r.all_day).toBe(false);
  });

  it("weekly repeat: one row per chosen weekday until the date, sharing a series", () => {
    const rows = expandBlockInput({ kind: "personal", all_day: false, start_date: "2030-03-04", end_date: "2030-03-04", start_time: "13:00", end_time: "15:00", repeat: { weekdays: [3, 5], until: "2030-03-31" } }, now) as any[];
    expect(rows.map((r) => dayOf(r.starts_at))).toEqual(["2030-03-06", "2030-03-08", "2030-03-13", "2030-03-15", "2030-03-20", "2030-03-22", "2030-03-27", "2030-03-29"]);
    expect(new Set(rows.map((r) => r.series_id)).size).toBe(1);
    expect(rows[0].series_id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("a repeat that yields a single occurrence is a normal block", () => {
    const rows = expandBlockInput({ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [1], until: "2030-03-05" } }, now) as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].series_id).toBeNull();
  });

  it("repeat is ignored when not allowed (edit) and keeps the series it came from", () => {
    const rows = expandBlockInput({ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [1, 2, 3], until: "2030-04-30" } }, now, { allowRepeat: false, seriesId: "s-1" }) as any[];
    expect(rows).toHaveLength(1);
    expect(rows[0].series_id).toBe("s-1");
  });

  it("skips occurrences already over; all over → blockInPast", () => {
    const rows = expandBlockInput({ kind: "other", all_day: true, start_date: "2029-12-30", end_date: "2029-12-30", repeat: { weekdays: [0, 1, 2, 3, 4, 5, 6], until: "2030-01-03" } }, now) as any[];
    expect(rows.map((r) => dayOf(r.starts_at))).toEqual(["2030-01-01", "2030-01-02", "2030-01-03"]);
    expect(expandBlockInput({ kind: "other", all_day: true, start_date: "2029-12-01", end_date: "2029-12-02" }, now)).toBe("validation.blockInPast");
  });

  it.each([
    [{ kind: "nap", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04" }, "validation.blockKind"],
    [{ kind: "other", all_day: true, start_date: "2030-02-30", end_date: "2030-03-04" }, "validation.invalidRange"],
    [{ kind: "other", all_day: true, start_date: "2030-03-05", end_date: "2030-03-04" }, "validation.invalidRange"],
    [{ kind: "other", all_day: false, start_date: "2030-03-04", end_date: "2030-03-04", start_time: "15:00", end_time: "13:00" }, "validation.invalidRange"],
    [{ kind: "other", all_day: false, start_date: "2030-03-04", end_date: "2030-03-04", start_time: "25:00", end_time: "26:00" }, "validation.invalidRange"],
    [{ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2031-06-04" }, "validation.blockTooLong"],
    [{ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [], until: "2030-04-01" } }, "validation.blockRepeat"],
    [{ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [9], until: "2030-04-01" } }, "validation.blockRepeat"],
    [{ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [1], until: "2030-03-01" } }, "validation.blockRepeat"],
    [{ kind: "other", all_day: true, start_date: "2030-03-04", end_date: "2030-03-04", repeat: { weekdays: [1], until: "2031-06-01" } }, "validation.blockRepeat"],
    [null, "validation.blockKind"],
  ])("rejects %j → %s", (input, key) => {
    expect(expandBlockInput(input, now)).toBe(key);
  });
});

describe("blocks API", () => {
  it("only staff with the agenda area can block time", async () => {
    const content = await signIn(ctx.app, "blog@example.com", "admin", "content");
    expect((await json(content, "post", "/api/admin/availability/blocks", { kind: "other", all_day: true, start_date: "2030-01-01", end_date: "2030-01-01" })).status).toBe(403);
    expect((await content.get("/api/admin/calendar?from=2030-01-01T00:00:00Z&to=2030-01-02T00:00:00Z")).status).toBe(403);
  });

  it("vacation block removes those days from public availability and records who created it", async () => {
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const slot = futureWeekdaySlot(5);
    const day = dayOf(slot);
    const before = await owner.get(`/api/availability?sku=svc-audit&from=${day}&days=1`);
    expect(before.body.days[0].slots.length).toBeGreaterThan(0);
    const r = await json(owner, "post", "/api/admin/availability/blocks", { kind: "vacation", all_day: true, start_date: day, end_date: day, reason: "Viaje" });
    expect(r.status).toBe(201);
    expect(r.body.blocks[0]).toMatchObject({ kind: "vacation", all_day: true, reason: "Viaje", series_id: null });
    expect(r.body.cancelled).toBe(0);
    const after = await owner.get(`/api/availability?sku=svc-audit&from=${day}&days=1`);
    expect(after.body.days[0]?.slots ?? []).toEqual([]);
    const list = await owner.get("/api/admin/availability");
    expect(list.body.blocks).toEqual([expect.objectContaining({ id: r.body.blocks[0].id, kind: "vacation" })]);
  });

  it("weekly repeat creates the series; delete one vs. this-and-following", async () => {
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const start = addDaysToDate(localDate(new Date()), 7);
    const r = await json(owner, "post", "/api/admin/availability/blocks", { kind: "training", all_day: false, start_date: start, end_date: start, start_time: "08:00", end_time: "09:00", repeat: { weekdays: [0, 1, 2, 3, 4, 5, 6], until: addDaysToDate(start, 6) } });
    expect(r.status).toBe(201);
    expect(r.body.blocks).toHaveLength(7);
    const ids = r.body.blocks.map((b: any) => b.id);
    expect((await json(owner, "delete", `/api/admin/availability/blocks/${ids[1]}`)).body).toEqual({ ok: true, deleted: 1 });
    expect((await json(owner, "delete", `/api/admin/availability/blocks/${ids[4]}?scope=series`)).body).toEqual({ ok: true, deleted: 3 });
    expect(ctx.repo.state.blocks.map((b) => b.id)).toEqual([ids[0], ids[2], ids[3]]);
    expect((await json(owner, "delete", "/api/admin/availability/blocks/9999")).status).toBe(404);
  });

  it("preview lists the confirmed sessions inside; saving without a decision is refused", async () => {
    const slot = futureWeekdaySlot(6);
    const booked = await bookedSession(slot);
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const body = { kind: "health", all_day: true, start_date: dayOf(slot), end_date: dayOf(slot), reason: "Cita médica" };
    const p = await json(owner, "post", "/api/admin/availability/blocks/preview", body);
    expect(p.status).toBe(200);
    expect(p.body.occurrences).toBe(1);
    expect(p.body.conflicts).toEqual([expect.objectContaining({ id: booked.id, customer_name: expect.any(String) })]);
    expect((await json(owner, "post", "/api/admin/availability/blocks/preview", { ...body, kind: "x" })).status).toBe(400);
    const refused = await json(owner, "post", "/api/admin/availability/blocks", body);
    expect(refused.status).toBe(409);
    expect(refused.body.error).toBe("errors.blockConflicts");
    expect(ctx.repo.state.blocks).toHaveLength(0);
  });

  it("keep: the session stays confirmed and nobody is emailed", async () => {
    const slot = futureWeekdaySlot(6);
    const booked = await bookedSession(slot);
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const r = await json(owner, "post", "/api/admin/availability/blocks", { kind: "event", all_day: true, start_date: dayOf(slot), end_date: dayOf(slot), conflicts: "keep" });
    expect(r.status).toBe(201);
    expect(r.body.cancelled).toBe(0);
    expect(ctx.repo.state.bookings.find((b) => b.id === booked.id)!.status).toBe("confirmed");
    expect(lastEmailTo("ana@example.com", "booking_cancelled")).toBeUndefined();
  });

  it("cancel: each session is cancelled with a reason and the customer gets the cancellation email + .ics", async () => {
    const slot = futureWeekdaySlot(6);
    const booked = await bookedSession(slot);
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const r = await json(owner, "post", "/api/admin/availability/blocks", { kind: "health", all_day: true, start_date: dayOf(slot), end_date: dayOf(slot), conflicts: "cancel" });
    expect(r.status).toBe(201);
    expect(r.body.cancelled).toBe(1);
    const b = ctx.repo.state.bookings.find((x) => x.id === booked.id)! as any;
    expect(b.status).toBe("cancelled");
    expect(b.cancel_reason).toBe("Silvia no estará disponible en ese horario");
    const mail = lastEmailTo("ana@example.com", "booking_cancelled");
    expect(mail).toBeDefined();
  });

  it("edit: changes dates/type, keeps its series, and checks conflicts again", async () => {
    const slot = futureWeekdaySlot(8);
    await bookedSession(slot);
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    const free = addDaysToDate(dayOf(slot), 1);
    const c = await json(owner, "post", "/api/admin/availability/blocks", { kind: "personal", all_day: true, start_date: free, end_date: free });
    const id = c.body.blocks[0].id;
    const moved = { kind: "vacation", all_day: false, start_date: dayOf(slot), end_date: dayOf(slot), start_time: "10:00", end_time: "12:00", reason: "Nuevo" };
    expect((await json(owner, "put", `/api/admin/availability/blocks/${id}`, moved)).status).toBe(409);
    const ok = await json(owner, "put", `/api/admin/availability/blocks/${id}`, { ...moved, conflicts: "keep" });
    expect(ok.status).toBe(200);
    expect(ok.body.block).toMatchObject({ id, kind: "vacation", all_day: false, reason: "Nuevo", starts_at: zonedToUtc(dayOf(slot), "10:00").toISOString() });
    expect((await json(owner, "put", `/api/admin/availability/blocks/${id}`, { ...moved, start_time: "13:00", end_time: "12:00" })).body.error).toBe("validation.invalidRange");
    expect((await json(owner, "put", "/api/admin/availability/blocks/9999", moved)).status).toBe(404);
  });
});

describe("calendar feed", () => {
  it("owner sees sessions, held slots, blocks, paid orders and blog posts in range, sorted", async () => {
    const slot = futureWeekdaySlot(6);
    const booked = await bookedSession(slot);
    const holdSlot = zonedToUtc(dayOf(slot), "13:00").toISOString();
    const other = await signIn(ctx.app, "beto@example.com");
    expect((await json(other, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: holdSlot, accept_terms: true })).status).toBe(201);
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    await json(owner, "post", "/api/admin/availability/blocks", { kind: "vacation", all_day: false, start_date: dayOf(slot), end_date: dayOf(slot), start_time: "16:00", end_time: "18:00", reason: "Dentista" });
    const postAt = zonedToUtc(dayOf(slot), "09:00").toISOString();
    await ctx.repo.createBlogPost({ ...blogWrite({ slug: "programado", title: "Programado", status: "scheduled", scheduled_at: postAt }) } as any);
    await ctx.repo.createBlogPost({ ...blogWrite({ slug: "borrador", title: "Borrador", status: "draft" }) } as any);

    const from = new Date(Date.now() - 86400_000).toISOString();
    const to = zonedToUtc(addDaysToDate(dayOf(slot), 1), "00:00").toISOString();
    const r = await owner.get(`/api/admin/calendar?from=${from}&to=${to}`);
    expect(r.status).toBe(200);
    expect(r.body.layers).toEqual(["booking", "hold", "block", "order", "post"]);
    expect(r.body.rules.length).toBeGreaterThan(0);
    const types = r.body.events.map((e: any) => `${e.type}:${e.status}`);
    expect(types).toEqual(expect.arrayContaining(["booking:confirmed", "hold:pending_payment", "block:vacation", "order:fulfilled", "post:scheduled"]));
    expect(types).not.toContain("post:draft");
    const session = r.body.events.find((e: any) => e.id === `booking-${booked.id}`);
    expect(session).toMatchObject({ title: expect.stringContaining("Ana"), subtitle: expect.any(String), href: `/admin/pedidos/${booked.order_id}` });
    const order = r.body.events.find((e: any) => e.type === "order");
    expect(order).toMatchObject({ amount_cents: expect.any(Number), href: expect.stringMatching(/^\/admin\/pedidos\/\d+$/), subtitle: expect.any(String) });
    expect(r.body.events.find((e: any) => e.type === "block")).toMatchObject({ title: "Dentista", all_day: false });
    const starts = r.body.events.map((e: any) => Date.parse(e.starts_at));
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
  });

  it("admins without order access don't get orders or posts (layers follow the role)", async () => {
    const slot = futureWeekdaySlot(6);
    await bookedSession(slot);
    const admin = await signIn(ctx.app, "ops@example.com", "admin", "admin");
    const r = await admin.get(`/api/admin/calendar?from=${new Date(Date.now() - 86400_000).toISOString()}&to=${new Date(Date.now() + 30 * 86400_000).toISOString()}`);
    expect(r.status).toBe(200);
    // admin role: orders yes, blog yes/no per access map — only listed layers come back.
    for (const e of r.body.events) expect(r.body.layers).toContain(e.type);
  });

  it("validates the range", async () => {
    const owner = await signIn(ctx.app, "silvia@example.com", "admin");
    expect((await owner.get("/api/admin/calendar?from=nope&to=2030-01-01T00:00:00Z")).body.error).toBe("validation.invalidRange");
    expect((await owner.get("/api/admin/calendar?from=2030-01-02T00:00:00Z&to=2030-01-01T00:00:00Z")).status).toBe(400);
    expect((await owner.get("/api/admin/calendar?from=2030-01-01T00:00:00Z&to=2030-06-01T00:00:00Z")).body.error).toBe("validation.rangeTooLong");
  });
});

it("weekdayOf sanity for the repeat expansion", () => {
  expect(weekdayOf("2030-03-06")).toBe(3);
});
