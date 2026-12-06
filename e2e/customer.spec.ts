import { codeLogin, expect, noSideScroll, test } from "./fixtures";
import type { Page } from "@playwright/test";

const next = (page: Page) => page.locator(".wizard-actions").getByRole("button", { name: /^Continuar/ }).click();

async function applyFreeCoupon(page: Page) {
  await page.getByRole("button", { name: "¿Tienes un cupón?" }).click();
  await page.getByLabel("Código del cupón").fill("gratis100");
  await page.getByRole("button", { name: "Aplicar" }).click();
  await expect(page.getByText(/Cupón GRATIS100 aplicado/)).toBeVisible();
}

test.describe("customer", () => {
  test("buys the digital book with a 100% coupon → thank-you → order + download in the account", async ({ page }) => {
    await page.goto("/libro/comprar?sku=book-digital");
    await next(page);
    await codeLogin(page, "nueva@e2e.test");
    await page.getByLabel("Nombre").fill("Nora");
    await page.getByLabel("Apellidos").fill("Nueva");
    await page.getByLabel("WhatsApp o celular").fill("5512345678");
    await next(page);
    await next(page); // no invoice
    await applyFreeCoupon(page);
    await page.getByRole("checkbox", { name: /Acepto los/ }).check();
    await page.getByRole("button", { name: "Confirmar pedido gratis" }).click();
    await expect(page).toHaveURL(/\/gracias\/compra\?orden=SM-/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Gracias|listo/i);
    const mails = await (await page.request.get("/__e2e/emails?to=nueva@e2e.test")).json();
    expect(mails.map((m: any) => m.template)).toContain("order_confirmation");
    await page.goto("/cuenta/pedidos");
    await expect(page.getByText("Edición Digital")).toBeVisible();
    await expect(page.getByRole("link", { name: "PDF" })).toBeVisible();
  });

  test("books a session (free), gets ONE stable manage link, reschedules and cancels from it @mobile", async ({ page }) => {
    await page.goto("/agendar?sku=svc-audit");
    await next(page); // service preselected
    // Pick the first available time.
    await page.locator('[role=listbox][aria-label="Mañana"] [role=option], [role=listbox][aria-label="Tarde"] [role=option]').first().click();
    await next(page);
    await codeLogin(page, "agenda@e2e.test");
    await page.getByLabel("Nombre").fill("Alma");
    await page.getByLabel("Apellidos").fill("Agenda");
    await page.getByLabel("WhatsApp o celular").fill("5512345678");
    await next(page);
    await next(page); // invoice: no
    await applyFreeCoupon(page);
    await page.getByRole("checkbox", { name: /Acepto los/ }).check();
    await page.getByRole("button", { name: "Confirmar pedido gratis" }).click();
    await expect(page).toHaveURL(/\/gracias\/compra/);
    await noSideScroll(page);

    // The email's manage link and the account's "Gestionar" link are the same, and keep working.
    const mail = (await (await page.request.get("/__e2e/emails?to=agenda@e2e.test")).json()).find((m: any) => m.template === "order_confirmation");
    const emailLink = new URL(mail.links.find((l: string) => l.includes("/reserva/"))).pathname;
    await page.goto("/cuenta/sesiones");
    await expect(page.getByRole("link", { name: "Reprogramar o cancelar" })).toHaveAttribute("href", emailLink);
    await page.goto("/cuenta"); // used to invalidate the email link
    await page.goto(emailLink);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Auditoría");

    await page.getByRole("button", { name: /Reprogramar/ }).click();
    const times = page.locator('[role=listbox][aria-label="Mañana"] [role=option], [role=listbox][aria-label="Tarde"] [role=option]');
    await times.nth(1).click();
    await page.getByRole("button", { name: "Confirmar nueva fecha" }).click();
    await expect(page.getByRole("status")).toContainText("Tu sesión cambió de fecha");
    const after = (await (await page.request.get("/__e2e/emails?to=agenda@e2e.test")).json()).map((m: any) => m.template);
    expect(after).toContain("booking_rescheduled");

    await page.getByRole("button", { name: "Cancelar sesión" }).click();
    await page.getByLabel("Motivo (opcional)").fill("Viaje");
    await page.getByRole("button", { name: "Sí, cancelar" }).click();
    await expect(page.getByRole("status")).toContainText("Tu sesión fue cancelada");
    // Same link still opens (shows the cancelled session, no more changes offered).
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Auditoría");
    await expect(page.getByRole("button", { name: "Reprogramar" })).toHaveCount(0);
  });

  test("card payment: reaches the secure card step; once Stripe confirms, the thank-you page shows it paid", async ({ page }) => {
    await page.route("https://js.stripe.com/**", (r) => r.abort()); // the card iframe can't load offline
    await page.goto("/libro/comprar?sku=book-digital");
    await next(page);
    await codeLogin(page, "tarjeta@e2e.test");
    await page.getByLabel("Nombre").fill("Tere");
    await page.getByLabel("Apellidos").fill("Tarjeta");
    await page.getByLabel("WhatsApp o celular").fill("5512345678");
    await next(page);
    await next(page);
    await page.getByRole("checkbox", { name: /Acepto los/ }).check();
    await page.getByRole("button", { name: "Continuar al pago" }).click();
    // Stripe.js blocked (offline here; an ad blocker in real life): a clear message + retry, never a blank form.
    await expect(page.getByText("No pudimos cargar el pago seguro")).toBeVisible();
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
    const { order_number, status } = await (await page.request.get("/__e2e/last-order?email=tarjeta@e2e.test")).json();
    expect(status).toBe("pending");
    // Nothing is confirmed before the money arrives.
    expect((await (await page.request.get("/__e2e/emails?to=tarjeta@e2e.test")).json()).map((m: any) => m.template)).toEqual(["otp"]);
    await page.request.post(`/__e2e/pay?order=${order_number}`);
    await page.goto(`/gracias/compra?orden=${order_number}`);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/Gracias|listo/i);
    await expect.poll(async () => (await (await page.request.get("/__e2e/last-order?email=tarjeta@e2e.test")).json()).status).toBe("fulfilled");
  });
});
