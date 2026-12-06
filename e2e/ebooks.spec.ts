import type { Page } from "@playwright/test";
import { codeLogin, expect, noSideScroll, signIn, test } from "./fixtures";

/** A real, valid PDF with `n` pages ("Página 1 de prueba" …), built byte by byte (xref offsets included). */
function buildPdf(n: number): Buffer {
  const objs: string[] = [];
  const kids = Array.from({ length: n }, (_, i) => `${4 + i * 2} 0 R`).join(" ");
  objs[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objs[2] = `<< /Type /Pages /Kids [${kids}] /Count ${n} >>`;
  objs[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>";
  for (let i = 0; i < n; i++) {
    const stream = `BT /F1 36 Tf 72 700 Td (Pagina ${i + 1} de prueba) Tj ET 0.9 0.3 0.6 rg 72 200 300 300 re f`;
    objs[4 + i * 2] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`;
    objs[5 + i * 2] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  }
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  for (let k = 1; k < objs.length; k++) {
    offsets[k] = Buffer.byteLength(out);
    out += `${k} 0 obj\n${objs[k]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(out);
  out += `xref\n0 ${objs.length}\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

async function createBook(page: Page, opts: { download?: boolean } = {}) {
  await signIn(page, "silvia@e2e.test", "admin");
  await page.goto("/admin/libros");
  await page.getByRole("button", { name: /Nuevo libro/ }).click();
  const dlg = page.getByRole("dialog", { name: "Nuevo libro" });
  await dlg.getByLabel("Sube el PDF del libro").setInputFiles({ name: "Finanzas Felices.pdf", mimeType: "application/pdf", buffer: buildPdf(3) });
  await expect(dlg.getByText("Finanzas Felices.pdf")).toBeVisible();
  await expect(dlg.getByText("3 páginas")).toBeVisible(); // counted in the browser
  await dlg.getByLabel("Edición Digital").check();
  if (opts.download) await dlg.getByLabel(/Permitir descarga/).check();
  await dlg.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByText(/Libro guardado/)).toBeVisible();
  await expect(page.getByText("Lo desbloquea: Edición Digital")).toBeVisible();
}

/** Buy the digital edition (card step can't load offline: the test server marks it paid). */
async function buyDigital(page: Page, email: string) {
  await page.route("https://js.stripe.com/**", (r) => r.abort());
  await page.goto("/libro/comprar?sku=book-digital");
  const next = () => page.locator(".wizard-actions").getByRole("button", { name: /^Continuar/ }).click();
  await next();
  await codeLogin(page, email);
  await page.getByLabel("Nombre").fill("Lía");
  await page.getByLabel("Apellidos").fill("Lectora");
  await page.getByLabel("WhatsApp o celular").fill("5512345678");
  await next();
  await next();
  await page.getByRole("checkbox", { name: /Acepto los/ }).check();
  await page.getByRole("button", { name: "Continuar al pago" }).click();
  await expect(page.getByText("No pudimos cargar el pago seguro")).toBeVisible();
  const { order_number } = await (await page.request.get(`/__e2e/last-order?email=${email}`)).json();
  await page.request.post(`/__e2e/pay?order=${order_number}`);
  await page.goto(`/gracias/compra?orden=${order_number}`);
  await expect(page.getByRole("link", { name: "Leer Finanzas Felices" })).toBeVisible();
}

test.describe("digital book: buy → email link → read online (pdf.js, ranges only)", () => {
  test("buyer opens the book from the email; pages render, no text to copy, no right-click, progress remembered", async ({ page, browser }) => {
    await createBook(page);
    await page.context().clearCookies();
    await buyDigital(page, "lia@e2e.test");
    const mails = await (await page.request.get("/__e2e/emails?to=lia@e2e.test")).json();
    const conf = mails.find((m: any) => m.template === "order_confirmation");
    const link = conf.links.find((l: string) => l.includes("/acceso/"));
    expect(link).toBeTruthy();
    expect(conf.links.some((l: string) => l.includes("/api/downloads/"))).toBe(false);

    // Another browser (e.g. her phone): the link signs her in and opens the book.
    const ctx = await browser.newContext();
    const reader = await ctx.newPage();
    const ranges: string[] = [];
    reader.on("request", (r) => r.url().includes("/ebooks/finanzas-felices/data") && ranges.push(r.headers()["range"] ?? "none"));
    await reader.goto(new URL(link).pathname);
    await expect(reader).toHaveURL(/\/cuenta\/libros\/finanzas-felices$/);
    await expect(reader.getByText("de 3")).toBeVisible();
    const canvas = reader.locator(".reader-root canvas");
    await expect(canvas).toHaveAttribute("aria-label", "Página 1 de 3");
    await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => { const d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; let ink = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) ink++; return ink; })).toBeGreaterThan(100);
    // The PDF only arrives in byte ranges (never one full download).
    expect(ranges.length).toBeGreaterThan(0);
    expect(ranges.every((r) => /^bytes=\d+-\d+$/.test(r))).toBe(true);
    // No text layer, right-click blocked, buyer stamp on the page.
    expect(await reader.locator(".reader-root").innerText()).not.toContain("Pagina 1 de prueba");
    expect(await canvas.evaluate((c) => !c.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })))).toBe(true);
    await expect(reader.getByText("Licencia personal de Lía Lectora · lia@e2e.test")).toBeVisible();
    // Turn the page (button + keyboard), progress is saved and restored.
    await reader.getByRole("button", { name: "Página siguiente" }).click();
    await reader.keyboard.press("ArrowRight");
    await expect(canvas).toHaveAttribute("aria-label", "Página 3 de 3");
    await reader.waitForTimeout(1600);
    await reader.goto("/cuenta/libros");
    await expect(reader.getByText(/Página 3 de 3/)).toBeVisible();
    await reader.getByRole("link", { name: /Finanzas Felices/ }).click();
    await expect(canvas).toHaveAttribute("aria-label", "Página 3 de 3");
    // The email link worked once only.
    const again = await browser.newContext();
    const p2 = await again.newPage();
    await p2.goto(new URL(link).pathname);
    await expect(p2.getByText("Este enlace ya se usó o venció")).toBeVisible();
    await again.close();
    await ctx.close();
  });

  test("download is off by default; when the admin allows it, the reader offers the PDF", async ({ page }) => {
    await createBook(page, { download: true });
    await page.getByRole("button", { name: /\d+ lectore?s?/ }).click();
    await page.getByLabel("Dar acceso por correo").fill("regalo@e2e.test");
    await page.getByRole("button", { name: "Dar acceso" }).click();
    await expect(page.getByText("regalo@e2e.test").first()).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, "regalo@e2e.test");
    await page.goto("/cuenta/libros/finanzas-felices");
    await expect(page.getByText("de 3")).toBeVisible();
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: /Descargar PDF/ }).click();
    expect((await dl).suggestedFilename()).toBe("finanzas-felices.pdf");
  });

  test("reader on a phone: swipe-friendly, nothing sideways @mobile", async ({ page }) => {
    await createBook(page);
    await page.getByRole("button", { name: /\d+ lectore?s?/ }).click();
    await page.getByLabel("Dar acceso por correo").fill("movil@e2e.test");
    await page.getByRole("button", { name: "Dar acceso" }).click();
    await expect(page.getByText("movil@e2e.test").first()).toBeVisible();
    await page.context().clearCookies();
    await signIn(page, "movil@e2e.test");
    await page.goto("/cuenta/libros/finanzas-felices");
    await expect(page.locator(".reader-root canvas")).toHaveAttribute("aria-label", "Página 1 de 3");
    await noSideScroll(page);
  });
});
