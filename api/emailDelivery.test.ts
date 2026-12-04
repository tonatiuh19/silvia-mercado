/**
 * The live Resend path (what production runs): payload shape, sender, reply-to, base64 attachments,
 * provider errors and thrown errors. Resend is mocked; the sandbox is switched off only inside these tests.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const send = vi.fn();
vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

const { __testGetEmailDryRuns } = await import("./index");
const { setupTestApp, json, futureWeekdaySlot, lastPaymentRef, confirmUrl } = await import("./testHelpers");

let ctx: ReturnType<typeof setupTestApp>;
const live = () => {
  process.env.VITEST = "false"; // notifySandbox() off → real delivery path
  process.env.RESEND_API_KEY = "re_test_x";
};
beforeEach(() => {
  ctx = setupTestApp();
  send.mockReset();
  send.mockResolvedValue({ data: { id: "email_1" }, error: null });
  process.env.SMTP_FROM = "Cualquier Nombre <hola@silviamercadofinanzas.com>";
});
afterEach(() => {
  process.env.VITEST = "true";
  delete process.env.RESEND_API_KEY;
  delete process.env.SMTP_FROM;
  delete process.env.NOTIFY_EMAILS;
});

async function otp(email = "ana@example.com") {
  return json(request(ctx.app), "post", "/api/auth/otp/request", { email, actor: "customer" });
}

describe("live email delivery (Resend)", () => {
  it("sends with the brand sender name, logs the provider id, records no dry-run", async () => {
    live();
    expect((await otp()).status).toBe(200);
    expect(send).toHaveBeenCalledTimes(1);
    const msg = send.mock.calls[0][0];
    expect(msg.from).toBe("Silvia Mercado <hola@silviamercadofinanzas.com>");
    expect(msg.to).toBe("ana@example.com");
    expect(msg.subject).toMatch(/^\d{6} es tu código de acceso$/);
    expect(msg.html).toContain("<!doctype html>");
    expect(ctx.repo.state.emails.at(-1)).toMatchObject({ template: "otp", status: "sent" });
    expect(__testGetEmailDryRuns()).toHaveLength(0);
  });

  it("SMTP_FROM without a name / unset falls back safely", async () => {
    live();
    process.env.SMTP_FROM = "hola@silviamercadofinanzas.com";
    await otp();
    expect(send.mock.calls[0][0].from).toBe("Silvia Mercado <hola@silviamercadofinanzas.com>");
    delete process.env.SMTP_FROM;
    await otp("luis@example.com");
    expect(send.mock.calls[1][0].from).toBe("Silvia Mercado <no-reply@silviamercadofinanzas.com>");
  });

  it("provider error → logged as failed, OTP endpoint answers 502", async () => {
    live();
    send.mockResolvedValue({ data: null, error: { message: "domain not verified" } });
    const r = await otp();
    expect(r.status).toBe(502);
    expect(ctx.repo.state.emails.at(-1)).toMatchObject({ status: "failed" });
  });

  it("network exception → failed, never crashes the request", async () => {
    live();
    send.mockRejectedValue(new Error("ECONNRESET"));
    expect((await otp()).status).toBe(502);
  });

  it("calendar invites go as base64 attachments with the calendar content type; reply-to = public email", async () => {
    await ctx.repo.setSettings({ contact_email: "hola@example.com" });
    const { signIn } = await import("./testHelpers");
    const agent = await signIn(ctx.app, "ana@example.com"); // sandboxed sign-in
    await json(agent, "post", "/api/checkout", { sku: "svc-audit", contact: { first_name: "Ana", last_name: "L", phone: "5512345678" }, starts_at: futureWeekdaySlot(), accept_terms: true });
    const ref = lastPaymentRef(ctx.repo);
    ctx.payments.pay(ref);
    live();
    await agent.get(confirmUrl(ctx.repo, ref));
    const conf = send.mock.calls.map((c) => c[0]).find((m) => m.subject.startsWith("Confirmación"))!;
    expect(conf.replyTo).toBe("hola@example.com");
    expect(conf.attachments[0].filename).toBe("invitacion.ics");
    expect(conf.attachments[0].contentType).toContain("text/calendar");
    expect(Buffer.from(conf.attachments[0].content, "base64").toString()).toContain("BEGIN:VEVENT");
  });

  it("NOTIFY_EMAILS=false or no API key → dry-run even outside tests", async () => {
    live();
    process.env.NOTIFY_EMAILS = "false";
    await otp();
    delete process.env.NOTIFY_EMAILS;
    delete process.env.RESEND_API_KEY;
    await otp("luis@example.com");
    expect(send).not.toHaveBeenCalled();
    expect(__testGetEmailDryRuns()).toHaveLength(2);
  });

  it("NOTIFY_SANDBOX=true keeps the dev server from emailing real people", async () => {
    live();
    process.env.NOTIFY_SANDBOX = "true";
    await otp();
    delete process.env.NOTIFY_SANDBOX;
    expect(send).not.toHaveBeenCalled();
  });
});
