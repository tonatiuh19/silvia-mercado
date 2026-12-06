import { test as base, expect, type Page } from "@playwright/test";

/**
 * Every test: fresh seeded database, and it FAILS on any console error, uncaught exception or
 * unexpected failed API call (that's how UI ↔ API gaps surface). Expected failures are allow-listed.
 */
const EXPECTED_FAILURES = [/\/api\/auth\/me(\?actor=admin)?$/, /\/api\/coming-soon\/status$/];

export const test = base.extend<{ watch: { allow: (re: RegExp) => void } }>({
  watch: [
    async ({ page, request }, use) => {
      await request.post("/__e2e/reset");
      const problems: string[] = [];
      const allowed = [...EXPECTED_FAILURES];
      page.on("console", (m) => {
        if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`);
        // React / Redux warnings that point at real bugs (re-render loops, bad keys, act leaks…).
        if (m.type() === "warning" && /Selector .* returned a different result|unique "key" prop|Maximum update depth|Cannot update a component/.test(m.text())) problems.push(`warning: ${m.text().slice(0, 200)}`);
      });
      page.on("pageerror", (e) => problems.push(`exception: ${e.message}`));
      page.on("response", (r) => {
        const url = new URL(r.url());
        if (url.pathname.startsWith("/api/") && r.status() >= 400 && !allowed.some((re) => re.test(url.pathname + url.search))) problems.push(`${r.status()} ${r.request().method()} ${url.pathname}${url.search}`);
      });
      await use({ allow: (re) => allowed.push(re) });
      expect(problems, "console errors / unexpected failed API calls").toEqual([]);
    },
    { auto: true },
  ],
});
export { expect };

/** Passwordless sign-in through the real UI; the code is read from the sandboxed mailbox. */
export async function signIn(page: Page, email: string, actor: "customer" | "admin" = "customer") {
  await page.goto(actor === "admin" ? "/admin/entrar" : "/entrar");
  await codeLogin(page, email);
  // Wait until we LEFT the sign-in page (…/admin/entrar also matches "/admin").
  await expect(page).toHaveURL(actor === "admin" ? /\/admin(?!\/entrar)(\/|\?|$)/ : /\/cuenta/);
}

/** Fills an AuthCard wherever it is (sign-in page or inside a wizard). */
export async function codeLogin(page: Page, email: string) {
  // The sign-in form, never the footer's newsletter form (the only other email field on the page).
  const form = page.locator("form:not(footer form)", { has: page.locator('input[type="email"]') }).first();
  await form.getByLabel("Correo electrónico").fill(email);
  await form.getByRole("button").last().click();
  const code = await expect.poll(async () => (await (await page.request.get(`/__e2e/code?to=${encodeURIComponent(email)}`)).json()).code, { timeout: 8000 }).toBeTruthy().then(async () => (await (await page.request.get(`/__e2e/code?to=${encodeURIComponent(email)}`)).json()).code as string);
  await page.getByLabel(/Dígito 1/).click();
  await page.keyboard.type(code);
}

export const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
