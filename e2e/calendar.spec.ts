import { expect, noSideScroll, signIn, test } from "./fixtures";

const OWNER = "silvia@e2e.test";

/** A weekday at least `ahead` days out, as CDMX YYYY-MM-DD. */
function futureWeekday(ahead: number): string {
  const d = new Date(Date.now() + ahead * 86400_000);
  for (;;) {
    const local = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
    const wd = new Date(`${local}T12:00:00Z`).getUTCDay();
    if (wd !== 0 && wd !== 6) return local;
    d.setTime(d.getTime() + 86400_000);
  }
}

test.describe("admin: calendar + blocks", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, OWNER, "admin");
  });

  test("block a whole day from the calendar → it shows up, and customers can't book it anymore", async ({ page }) => {
    const day = futureWeekday(10);
    const free = async () => (await (await page.request.get(`/api/availability?sku=svc-audit&from=${day}&days=1`)).json()).days.flatMap((d: any) => d.slots).length;
    expect(await free()).toBeGreaterThan(0);

    await page.goto(`/admin/calendario?v=month&d=${day}`);
    await page.getByRole("button", { name: "Bloquear tiempo" }).first().click();
    const dlg = page.getByRole("dialog", { name: "Bloquear tiempo" });
    await dlg.getByRole("radio", { name: "Vacaciones" }).click();
    await dlg.getByLabel("Desde (fecha)").fill(day);
    await dlg.getByLabel("Hasta (último día bloqueado)").fill(day);
    await dlg.getByLabel(/Nota interna/).fill("Viaje a Oaxaca");
    await dlg.getByRole("button", { name: "Bloquear" }).click();
    await expect(page.getByText("Bloqueo guardado.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Viaje a Oaxaca" }).first()).toBeVisible();
    expect(await free()).toBe(0);

    // Day view → open it → delete → bookable again.
    await page.goto(`/admin/calendario?v=day&d=${day}`);
    await page.getByRole("button", { name: "Viaje a Oaxaca" }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "Editar bloqueo" }).click();
    await page.getByRole("dialog", { name: "Editar bloqueo" }).getByRole("button", { name: "Eliminar", exact: true }).click();
    await expect(page.getByText("Bloqueo eliminado.")).toBeVisible();
    expect(await free()).toBeGreaterThan(0);
  });

  test("week view: drag across open hours to block them", async ({ page }) => {
    const day = futureWeekday(12);
    await page.goto(`/admin/calendario?v=week&d=${day}`);
    const col = page.getByTestId(`day-${day}`);
    const box = (await col.boundingBox())!;
    // Grid starts 07:00, 24px per half hour → 10:00 is 144px down, 11:00 is 192px.
    await page.mouse.move(box.x + box.width / 2, box.y + 146);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + 170, { steps: 4 });
    await page.mouse.up();
    const dlg = page.getByRole("dialog", { name: "Bloquear tiempo" });
    await expect(dlg.getByLabel("Hora de inicio")).toHaveValue("10:00");
    await expect(dlg.getByLabel("Hora de fin")).toHaveValue("11:00");
    await dlg.getByRole("radio", { name: "Personal" }).click();
    await dlg.getByRole("button", { name: "Bloquear" }).click();
    await expect(page.getByText("Bloqueo guardado.")).toBeVisible();
    await expect(col.getByRole("button", { name: /Personal/ })).toBeVisible();
  });

  test("Disponibilidad: weekly repeating block lists in the blocks section", async ({ page }) => {
    const day = futureWeekday(3);
    await page.goto("/admin/disponibilidad");
    await page.getByRole("button", { name: "Bloquear tiempo" }).click();
    const dlg = page.getByRole("dialog", { name: "Bloquear tiempo" });
    await dlg.getByRole("radio", { name: "Capacitación" }).click();
    await dlg.getByRole("checkbox", { name: "Todo el día" }).uncheck();
    await dlg.getByLabel("Desde (fecha)").fill(day);
    await dlg.getByLabel("Hora de inicio").fill("08:00");
    await dlg.getByLabel("Hora de fin").fill("09:00");
    await dlg.getByRole("checkbox", { name: /Repetir cada semana/ }).check();
    await dlg.getByRole("button", { name: "Bloquear" }).click();
    await expect(page.getByText("Bloqueo guardado.")).toBeVisible();
    await expect(page.getByText("Capacitación").first()).toBeVisible();
    expect(await page.getByRole("button", { name: "Editar" }).count()).toBeGreaterThanOrEqual(4);
  });

  test("calendar on a phone: agenda by default, nothing sideways @mobile", async ({ page }) => {
    await page.goto("/admin/calendario");
    const phone = (page.viewportSize()?.width ?? 1280) < 640;
    await expect(page.getByRole("tab", { name: phone ? "Agenda" : "Mes" })).toHaveAttribute("aria-selected", "true");
    await noSideScroll(page);
    await page.getByRole("tab", { name: "Semana" }).click();
    await noSideScroll(page);
  });
});
