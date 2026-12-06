import { expect, noSideScroll, test } from "./fixtures";

const PAGES = ["/", "/sobre-mi", "/libro", "/servicios", "/agendar", "/empresas", "/blog", "/contacto", "/capitulo-gratis", "/aviso-de-privacidad", "/terminos", "/reembolsos"];

test.describe("public site @mobile", () => {
  for (const path of PAGES) {
    test(`${path} renders with one h1 and no errors`, async ({ page }) => {
      await page.goto(path);
      await expect(page.locator("h1")).toHaveCount(1);
      await noSideScroll(page);
    });
  }

  test("unknown URL shows the 404 page", async ({ page }) => {
    await page.goto("/no-existe");
    await expect(page.getByText("Esta página no existe")).toBeVisible();
  });

  test("footer 'Equipo' link leads to the staff sign-in", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("contentinfo").getByRole("link", { name: "Equipo" }).click();
    await expect(page).toHaveURL(/\/admin\/entrar$/);
    await expect(page.getByRole("heading", { name: "Panel de administración" })).toBeVisible();
  });
});
