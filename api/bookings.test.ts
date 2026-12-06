import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runBookingReminders, sha256 } from "./index";
import { futureWeekdaySlot, json, lastEmailTo, confirmUrl, lastPaymentRef, setupTestApp, signIn } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };

/** Paid consultation; returns the manage token from the confirmation email. */
async function paidBooking(slot = futureWeekdaySlot()) {
  const agent = await signIn(ctx.app, "ana@example.com");
  await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact, starts_at: slot, accept_terms: true });
  const payRef = lastPaymentRef(ctx.repo);
  ctx.payments.pay(payRef);
  await agent.get(confirmUrl(ctx.repo, payRef!));
  const token = /\/reserva\/([A-Za-z0-9_.-]+)/.exec(lastEmailTo("ana@example.com", "order_confirmation")!.html)![1];
  return { agent, token, slot };
}

beforeEach(async () => {
  ctx = setupTestApp();
  await ctx.repo.setSettings({ meeting_url: "https://meet.example.com/silvia" });
});
afterEach(() => {
  delete process.env.CRON_SECRET;
});

describe("self-service booking management", () => {
  it("the account page shows the same manage link as the email, every time (opening it never breaks the email link)", async () => {
    const { agent, token } = await paidBooking();
    const first = (await agent.get("/api/me/bookings")).body.bookings[0].manage_url;
    const second = (await agent.get("/api/me/bookings")).body.bookings[0].manage_url;
    expect(first).toBe(`/reserva/${token}`);
    expect(second).toBe(first);
    expect((await request(ctx.app).get(`/api/bookings/manage/${token}`)).status).toBe(200);
  });

  it("shows the booking and lets the client reschedule", async () => {
    const { token, slot } = await paidBooking();
    const view = await request(ctx.app).get(`/api/bookings/manage/${token}`);
    expect(view.body).toMatchObject({ can_change: true, booking: { status: "confirmed", starts_at: slot } });

    const avail = await request(ctx.app).get(`/api/bookings/manage/${token}/availability?from=${slot.slice(0, 10)}`);
    // Its own slot is offered again (excluded from busy).
    const all: string[] = avail.body.days.flatMap((d: any) => d.slots);
    expect(all).toContain(slot);
    const next = all.find((s) => s !== slot)!;
    const r = await json(request(ctx.app), "post", `/api/bookings/manage/${token}/reschedule`, { starts_at: next });
    expect(r.status).toBe(200);
    expect(r.body.booking.starts_at).toBe(next);
    expect(r.body.booking.reschedule_count).toBe(1);
    expect(lastEmailTo("ana@example.com", "booking_rescheduled")!.attachments![0].content).toContain("SEQUENCE:1");
    // Same link keeps working.
    expect((await request(ctx.app).get(`/api/bookings/manage/${token}`)).status).toBe(200);
  });

  it("cancels with a calendar cancellation", async () => {
    const { token } = await paidBooking();
    const r = await json(request(ctx.app), "post", `/api/bookings/manage/${token}/cancel`, { reason: "Viaje" });
    expect(r.body.booking.status).toBe("cancelled");
    expect(lastEmailTo("ana@example.com", "booking_cancelled")!.attachments![0].content).toContain("METHOD:CANCEL");
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/cancel`, {})).body.error).toBe("errors.tooLateToChange");
  });

  it("can't change within the minimum notice", async () => {
    const { token } = await paidBooking();
    const b = ctx.repo.state.bookings[0];
    b.starts_at = new Date(Date.now() + 3 * 3600_000).toISOString();
    b.ends_at = new Date(Date.now() + 4 * 3600_000).toISOString();
    const view = await request(ctx.app).get(`/api/bookings/manage/${token}`);
    expect(view.body.can_change).toBe(false);
    expect((await json(request(ctx.app), "post", `/api/bookings/manage/${token}/cancel`, {})).status).toBe(409);
  });

  it("rejects an unknown link", async () => {
    expect((await request(ctx.app).get(`/api/bookings/manage/nope`)).status).toBe(404);
  });

  it("customer sees bookings with a manage link", async () => {
    const { agent } = await paidBooking();
    const r = await agent.get("/api/me/bookings");
    expect(r.body.bookings[0].manage_url).toMatch(/^\/reserva\//);
  });
});

describe("cron", () => {
  it("requires the cron secret", async () => {
    expect((await request(ctx.app).get("/api/cron/booking-reminders")).status).toBe(401);
    process.env.CRON_SECRET = "s3cret";
    expect((await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer nope")).status).toBe(401);
    expect((await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer s3cret")).status).toBe(200);
  });

  it("sends one reminder ~24h before and expires stale holds", async () => {
    await paidBooking();
    const b = ctx.repo.state.bookings[0];
    b.starts_at = new Date(Date.now() + 24 * 3600_000).toISOString();
    expect(await runBookingReminders(new Date())).toBe(1);
    expect(await runBookingReminders(new Date())).toBe(0);
    expect(lastEmailTo("ana@example.com", "booking_reminder")!.html).toContain("https://meet.example.com/silvia");

    ctx.repo.state.bookings.push({ ...b, id: 999, status: "pending_payment", hold_expires_at: new Date(Date.now() - 60_000).toISOString(), manage_token_hash: sha256("x") });
    process.env.CRON_SECRET = "s3cret";
    const r = await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer s3cret");
    expect(r.body.expired).toBe(1);
  });
});

describe("admin bookings + availability", () => {
  it("admin can complete / cancel and edit availability", async () => {
    await paidBooking();
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const list = await admin.get("/api/admin/bookings");
    expect(list.body.bookings).toHaveLength(1);
    const id = list.body.bookings[0].id;
    expect((await json(admin, "patch", `/api/admin/bookings/${id}`, { status: "pending_payment" })).status).toBe(409);
    const c = await json(admin, "patch", `/api/admin/bookings/${id}`, { status: "cancelled", reason: "Enfermedad" });
    expect(c.body.booking.status).toBe("cancelled");
    expect(lastEmailTo("ana@example.com", "booking_cancelled")).toBeTruthy();

    const bad = await json(admin, "put", "/api/admin/availability", { rules: [{ weekday: 1, start_time: "10:00", end_time: "09:00" }] });
    expect(bad.body.error).toBe("validation.invalidRules");
    const ok = await json(admin, "put", "/api/admin/availability", { rules: [{ weekday: 6, start_time: "09:00", end_time: "13:00" }] });
    expect(ok.body.rules).toEqual([expect.objectContaining({ weekday: 6, start_time: "09:00", end_time: "13:00" })]);

    const block = await json(admin, "post", "/api/admin/availability/blocks", { kind: "vacation", all_day: true, start_date: "2030-01-01", end_date: "2030-01-01", reason: "Vacaciones" });
    expect(block.status).toBe(201);
    expect((await json(admin, "post", "/api/admin/availability/blocks", { kind: "vacation", all_day: true, start_date: "2030-01-02", end_date: "2030-01-01" })).status).toBe(400);
  });
});
