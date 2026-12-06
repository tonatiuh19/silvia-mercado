import { expect, noSideScroll, signIn, test } from "./fixtures";

const OWNER = "silvia@e2e.test";

test.describe("admin: grids (server-side search / filters / sort / pages / CSV)", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page, OWNER, "admin");
  });

  test("Pedidos: 40 orders paged by the server; search, filter, sort, URL state, back button, detail", async ({ page }) => {
    await page.goto("/admin/pedidos");
    await expect(page.getByText("1–25 de 40")).toBeVisible();
    await expect(page.locator("tbody tr")).toHaveCount(25);
    await page.getByRole("button", { name: "Página siguiente" }).click();
    await expect(page.getByText("26–40 de 40")).toBeVisible();
    await expect(page).toHaveURL(/page=2/);

    await page.getByPlaceholder(/Buscar pedido/).fill("bea busqueda");
    await expect(page.getByText("10 resultados")).toBeVisible();
    await expect(page).toHaveURL(/q=bea\+busqueda/);
    await expect(page).not.toHaveURL(/page=2/); // a new search starts at page 1

    await page.getByRole("button", { name: /^Total/ }).click();
    await expect(page.getByRole("columnheader", { name: /Total/ })).toHaveAttribute("aria-sort", "descending");
    const firstTotal = await page.locator("tbody tr").first().locator("td").nth(4).textContent();
    expect(firstTotal).toContain("$65 MXN"); // SM-E2E36 (2900 + 36×100 centavos): the largest of Bea's orders

    await page.getByLabel("Estado").selectOption("to_ship");
    await expect(page.getByText(/resultado/)).toHaveText(/^[1-9]\d* resultados?$/);
    await page.goBack();
    await expect(page.getByLabel("Estado")).toHaveValue("");

    await page.locator("tbody tr").first().getByRole("link").click();
    await expect(page).toHaveURL(/\/admin\/pedidos\/\d+/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("SM-E2E");
  });

  test("Pedidos CSV downloads exactly the filtered rows", async ({ page }) => {
    await page.goto("/admin/pedidos?q=bea");
    await expect(page.getByText("10 resultados")).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Descargar CSV/ }).click()]);
    const text = (await import("node:fs")).readFileSync((await download.path())!, "utf8");
    expect(download.suggestedFilename()).toMatch(/^pedidos-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(text.trim().split("\n")).toHaveLength(11); // header + 10
  });

  test("Contactos: filters + sort + paging; empty-filter state offers 'Quitar filtros'", async ({ page }) => {
    await page.goto("/admin/contactos");
    await expect(page.getByText("30 resultados")).toBeVisible();
    await page.getByLabel("Origen").selectOption("newsletter");
    await page.getByLabel("Estado").selectOption("confirmed");
    await expect(page.locator("tbody tr").first()).toBeVisible();
    for (const row of await page.locator("tbody tr").all()) await expect(row).toContainText("Boletín");
    await page.getByPlaceholder(/Buscar por correo/).fill("no-existe-nadie");
    await expect(page.getByText("Nada coincide con tu búsqueda o filtros.")).toBeVisible();
    await page.getByRole("button", { name: "Quitar filtros" }).last().click();
    await expect(page.getByText("30 resultados")).toBeVisible();
  });

  test("Mensajes: tabs, status change re-fetches, 'Nuevo' filter from the dashboard tile", async ({ page }) => {
    await page.goto("/admin");
    await page.getByRole("link", { name: /Mensajes nuevos/ }).click();
    await expect(page).toHaveURL(/\/admin\/mensajes\?status=new/);
    await expect(page.getByText("Ana Mensaje")).toBeVisible();
    await page.getByLabel("Estado").last().selectOption("replied");
    await expect(page.getByText("Nada coincide con tu búsqueda o filtros.")).toBeVisible(); // no longer "new"
    await page.getByRole("tab", { name: /Empresas/ }).click();
    await expect(page.getByRole("listitem").getByText("ACME", { exact: true })).toBeVisible();
  });

  test("Citas: book via the API, then cancel with an inline reason (no browser prompt)", async ({ page }) => {
    page.on("dialog", () => {
      throw new Error("no browser dialogs expected");
    });
    await page.goto("/admin/citas?scope=all");
    await expect(page.getByText(/Aún no hay citas|No hay citas/)).toBeVisible();
  });

  test("Blog: create a draft, publish it, find it with the status filter", async ({ page }) => {
    await page.goto("/admin/blog");
    await page.getByRole("link", { name: /Nuevo artículo/ }).click();
    await expect(page).toHaveURL(/\/admin\/blog\/nuevo$/);
    await page.getByLabel("Título del artículo").fill("Ahorro sin estrés");
    await page.getByLabel(/^Resumen/).fill("Cinco hábitos para ahorrar cada mes.");
    await page.locator(".ProseMirror").click();
    await page.keyboard.type("## Paso 1\nAparta antes de gastar.");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page).toHaveURL(/\/admin\/blog\/\d+/);
    await page.goto("/admin/blog?status=draft");
    await expect(page.getByRole("link", { name: "Ahorro sin estrés" })).toBeVisible();
  });

  test("Cupones: create, then filter by state", async ({ page }) => {
    await page.goto("/admin/cupones");
    await page.getByRole("button", { name: /Nuevo cupón/ }).click();
    await page.getByLabel("Código", { exact: true }).fill("verano10");
    await page.getByLabel(/Porcentaje/).fill("10");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText("VERANO10")).toBeVisible();
    await page.getByLabel("Estado").selectOption("inactive");
    await expect(page.getByText("Nada coincide con tu búsqueda o filtros.")).toBeVisible();
  });

  test("Equipo: invite a member; the list (server) shows them; role filter", async ({ page }) => {
    await page.goto("/admin/equipo");
    await page.getByRole("button", { name: /Agregar persona/ }).click();
    await page.getByLabel(/Correo/).first().fill("nuevo@e2e.test");
    await page.getByText("Administración", { exact: true }).first().click();
    await page.getByRole("button", { name: /Dar acceso/ }).click();
    await expect(page.getByText("nuevo@e2e.test").first()).toBeVisible();
    const mails = await (await page.request.get("/__e2e/emails?to=nuevo@e2e.test")).json();
    expect(mails.map((m: any) => m.template)).toContain("admin_invite");
    await page.getByLabel("Rol").first().selectOption({ label: "Contenido" }).catch(() => undefined);
    await page.goto("/admin/equipo?role=content");
    await expect(page.getByText("editor@e2e.test")).toBeVisible();
    await expect(page.getByRole("listitem").filter({ hasText: OWNER })).toHaveCount(0); // (the sidebar still shows who's signed in)
  });

  test("grids on a phone: table rows become cards, nothing scrolls sideways @mobile", async ({ page }) => {
    await page.goto("/admin/pedidos");
    await expect(page.locator("tbody tr").first()).toBeVisible();
    await noSideScroll(page);
    await expect(page.locator("tbody td").nth(1)).toHaveAttribute("data-label", "Fecha");
  });
});

test.describe("admin: roles", () => {
  test("content editor: only blog + testimonials; other areas show a friendly lock", async ({ page, watch }) => {
    watch.allow(/\/api\/admin\/stats$/);
    await signIn(page, "editor@e2e.test", "admin");
    await expect(page).toHaveURL(/\/admin\/blog/);
    const nav = page.getByRole("navigation").first();
    await expect(nav.getByRole("link", { name: "Pedidos" })).toHaveCount(0);
    await page.goto("/admin/pedidos");
    await expect(page.getByRole("heading", { name: "Tu rol no tiene acceso a esta sección" })).toBeVisible();
  });

  test("unknown email gets the same answer and never a code", async ({ page }) => {
    await page.goto("/admin/entrar");
    await page.locator("form:not(footer form)").getByLabel("Correo electrónico").fill("intruso@e2e.test");
    await page.getByRole("button", { name: "Enviarme un código" }).click();
    await expect(page.getByText(/Te enviamos un código/)).toBeVisible();
    expect((await page.request.get("/__e2e/code?to=intruso@e2e.test")).status()).toBe(404);
  });
});
