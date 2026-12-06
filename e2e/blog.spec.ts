import sharp from "sharp";
import type { Page } from "@playwright/test";
import { expect, noSideScroll, signIn, test } from "./fixtures";

/** A real photo-sized JPEG (the editor resizes it in the browser, the API makes WebP sizes). */
const photo = () => sharp({ create: { width: 2600, height: 1600, channels: 3, background: { r: 230, g: 90, b: 150 } } }).jpeg({ quality: 90 }).toBuffer();
const editor = (page: Page) => page.locator(".ProseMirror");

/** The side panel starts closed on phones. */
async function openTab(page: Page, name: string | RegExp) {
  await expect(page.getByRole("button", { name: "Panel del artículo" })).toBeVisible(); // editor loaded
  const tab = page.getByRole("tab", { name });
  if (!(await tab.isVisible())) await page.getByRole("button", { name: "Panel del artículo" }).click();
  await tab.click();
}

/** Status → Publicado, then the review (real preview) → Publicar ahora. */
async function publish(page: Page) {
  await openTab(page, "Ajustes");
  await page.getByText("Publicado", { exact: true }).click();
  await page.getByRole("button", { name: "Revisar y publicar" }).click();
  const review = page.getByRole("dialog", { name: "Revisión antes de publicar" });
  await expect(review.frameLocator("iframe").locator("h1")).toBeVisible();
  await review.getByRole("button", { name: "Publicar ahora" }).click();
}

async function newPost(page: Page) {
  await signIn(page, "silvia@e2e.test", "admin");
  await page.goto("/admin/blog/nuevo");
  await page.getByLabel("Título del artículo").fill("Cómo armar tu fondo de emergencia");
  await page.getByLabel(/^Resumen/).fill("Tres pasos para dormir tranquila aunque llegue un gasto inesperado.");
}

test.describe("blog editor (real TipTap) → public article", () => {
  test("write with shortcuts and the / menu, upload an image with alt + caption, tags, cover, publish, read it", async ({ page }) => {
    await newPost(page);
    const ed = editor(page);
    await ed.click();
    // Markdown-style shortcuts work as you type.
    await page.keyboard.type("## Paso 1: decide cuánto\n");
    await page.keyboard.type(`El fondo de emergencia son entre 3 y 6 meses de gastos. ${"Ahorra un poco cada quincena sin falta. ".repeat(6)}\n`);
    // "/" command menu → subtitle.
    await page.keyboard.type("/sub");
    await expect(page.getByRole("listbox", { name: "Insertar" })).toBeVisible();
    await page.keyboard.press("Enter");
    await page.keyboard.type("Paso 2: automatiza\n");
    await page.keyboard.type("Programa una transferencia el día de pago.\n");
    // Bubble menu on selection → bold.
    await page.keyboard.type("Muy importante");
    // Select the words (Shift+Arrow behaves the same on every OS; Home/End don't on macOS).
    for (let i = 0; i < "Muy importante".length; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.getByRole("button", { name: "Negritas" }).first().click();
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Enter");

    // Image: pick a file → describe it → optimized upload → <figure> with caption.
    await page.locator('input[type="file"][accept*="image/heic"]:not([multiple])').setInputFiles({ name: "alcancia.jpg", mimeType: "image/jpeg", buffer: await photo() });
    await expect(page.getByRole("dialog", { name: "Describe la imagen" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Insertar imagen" })).toBeDisabled(); // alt text is required
    await page.getByLabel("Texto alternativo").fill("Alcancía rosa con monedas");
    await page.getByLabel(/Pie de foto/).fill("Empieza con poco");
    await page.getByRole("button", { name: "Insertar imagen" }).click();
    await expect(ed.locator("figure img")).toHaveAttribute("alt", "Alcancía rosa con monedas");
    await expect(ed.locator("figure img")).toHaveAttribute("srcset", /w640\.webp 640w/);

    // Sidebar: tags, cover, SEO keyword.
    const tags = page.getByLabel(/^Temas/);
    await tags.fill("Ahorro");
    await tags.press("Enter");
    await tags.fill("Fondo de emergencia");
    await tags.press("Enter");
    await page.getByLabel("Sube la portada (se optimiza sola)").setInputFiles({ name: "portada.jpg", mimeType: "image/jpeg", buffer: await photo() });
    await expect(page.getByTestId("cover-image")).toHaveAttribute("src", /^\/__e2e\/blob\/blog\/.+-w1200\.webp$/);
    await page.getByLabel("Descripción de la portada").fill("Libreta con el plan de ahorro");
    await openTab(page, /SEO/);
    await page.getByLabel("Palabra clave principal").fill("fondo de emergencia");
    await expect(page.getByText("La palabra clave está en el título")).toBeVisible();

    // Publish.
    await publish(page);
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);
    await expect(page.getByRole("button", { name: "Actualizar artículo" })).toBeVisible();

    // Public article.
    await page.goto("/blog/como-armar-tu-fondo-de-emergencia");
    await expect(page.getByRole("heading", { level: 1, name: "Cómo armar tu fondo de emergencia" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: "Paso 1: decide cuánto" })).toHaveAttribute("id", "paso-1-decide-cuanto");
    const inText = page.locator(".prose-article figure").filter({ hasText: "Empieza con poco" });
    await expect(inText.locator("figcaption")).toHaveText("Empieza con poco");
    await expect(page.locator("article strong").first()).toHaveText("Muy importante");
    // The in-text photo (not the cover) is really there, described, responsive, served and decoded.
    const img = inText.locator("img");
    await expect(img).toHaveAttribute("alt", "Alcancía rosa con monedas");
    await expect(img).toHaveAttribute("srcset", /w640\.webp 640w/);
    await img.scrollIntoViewIfNeeded();
    await expect(img).toHaveJSProperty("complete", true);
    expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    await expect(page.getByRole("link", { name: "#Fondo de emergencia" })).toHaveAttribute("href", "/blog/tema/fondo-de-emergencia");
    await expect(page.getByText(/min de lectura/).first()).toBeVisible();
  });

  test("pasting dangerous HTML can't reach readers (sanitized on save)", async ({ page }) => {
    await newPost(page);
    await editor(page).click();
    await page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/html", `<p>Hola <img src="x" onerror="window.__pwned=1"><a href="javascript:window.__pwned=2">clic</a></p><script>window.__pwned=3</script><p>${"texto seguro ".repeat(40)}</p>`);
      document.querySelector(".ProseMirror")!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await publish(page);
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);
    await page.goto("/blog/como-armar-tu-fondo-de-emergencia");
    await expect(page.getByText("texto seguro").first()).toBeVisible();
    expect(await page.evaluate(() => (window as any).__pwned)).toBeUndefined();
    expect(await page.locator("article").innerHTML()).not.toMatch(/onerror|javascript:|<script/);
  });

  test("drafts autosave while you type; the blog list never shows them", async ({ page }) => {
    await newPost(page);
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);
    await editor(page).click();
    await page.keyboard.type("Una idea que todavía no termino.");
    await expect(page.getByText("Borrador guardado")).toBeVisible({ timeout: 10_000 });
    await page.goto("/blog");
    await expect(page.getByText("Cómo armar tu fondo de emergencia")).toHaveCount(0);
  });
});

test.describe("blog editor v3: Notion-style blocks, notes, preview", () => {
  /** "/" + query + Enter (the block menu). */
  const block = async (page: Page, query: string) => {
    await page.keyboard.type(`/${query}`);
    await expect(page.getByRole("listbox", { name: "Insertar" })).toBeVisible();
    await page.keyboard.press("Enter");
  };

  test("blocks from the / menu reach readers: steps, callout, key takeaways, FAQ (+ Google data), two columns, button, product card", async ({ page }) => {
    await newPost(page);
    await editor(page).click();
    await page.keyboard.type(`${"Ahorrar es un hábito que se construye poco a poco. ".repeat(8)}\n`);
    await block(page, "paso a paso");
    await page.keyboard.type("Haz tu presupuesto\nAutomatiza el ahorro\n\n");
    await block(page, "consejo");
    await page.keyboard.type("Empieza con el 10 % de tu ingreso.\n\n");
    await block(page, "puntos clave");
    await page.keyboard.type("El fondo cubre de 3 a 6 meses\n\n");
    await block(page, "pregunta");
    await page.keyboard.type("¿Dónde guardo mi fondo?\nEn una cuenta separada con rendimiento y disponibilidad inmediata.\n\n");
    await block(page, "dos col");
    await page.keyboard.type("Antes: gastos sin control.\n");
    await block(page, "tarjeta: edición digital");
    await page.keyboard.type("Fin del artículo.");
    await expect(editor(page).locator("ol.steps li")).toHaveCount(2);
    await expect(editor(page).locator(".details-edit.faq .summary-edit")).toHaveText("¿Dónde guardo mi fondo?");
    await publish(page);
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);

    await page.goto("/blog/como-armar-tu-fondo-de-emergencia");
    const article = page.locator(".prose-article");
    await expect(article.locator("ol.steps > li")).toHaveText(["Haz tu presupuesto", "Automatiza el ahorro"]);
    await expect(article.locator("aside.callout-tip")).toContainText("Empieza con el 10 %");
    await expect(article.locator("aside.callout-takeaways li")).toHaveText("El fondo cubre de 3 a 6 meses");
    const faq = article.locator("details.faq");
    await faq.locator("summary").click();
    await expect(faq.locator(".faq-a")).toContainText("cuenta separada");
    await expect(article.locator(".cols .col").first()).toContainText("Antes: gastos sin control.");
    // Live product card (name + price from the catalog).
    await expect(article.locator("aside.product-card")).toContainText("Edición Digital");
    await expect(article.locator("aside.product-card").getByRole("link", { name: "Comprar" })).toHaveAttribute("href", /\/libro\/comprar\?sku=book-digital/);
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.join("")).toContain('"FAQPage"');
  });

  test("block handle: move a block up; internal notes stay internal", async ({ page }) => {
    await newPost(page);
    await editor(page).click();
    await page.keyboard.type(`Primero. ${"Texto de relleno para el artículo. ".repeat(10)}\nSegundo bloque importante.`);
    // Move "Segundo" above "Primero" with the ⋮⋮ menu.
    await editor(page).locator("p", { hasText: "Segundo bloque" }).hover();
    await page.getByRole("button", { name: "Opciones del bloque" }).click();
    await page.getByRole("menuitem", { name: "Subir" }).click();
    await expect(editor(page).locator("p").first()).toHaveText("Segundo bloque importante.");
    // Note on "importante".
    await editor(page).locator("p").first().click();
    await page.keyboard.press("End");
    for (let i = 0; i < "importante.".length; i++) await page.keyboard.press("Shift+ArrowLeft");
    await page.getByRole("button", { name: "Nota interna" }).click();
    await page.getByLabel("Nota para el equipo").fill("Confirmar la cifra con Silvia");
    await page.getByRole("button", { name: "Agregar nota" }).click();
    await openTab(page, /Notas/);
    await expect(page.getByText("Confirmar la cifra con Silvia")).toBeVisible();
    await publish(page);
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);
    // Back in the editor the note is still there…
    await page.reload();
    await openTab(page, /Notas/);
    await expect(page.getByText("Confirmar la cifra con Silvia")).toBeVisible();
    // …readers never see it.
    await page.goto("/blog/como-armar-tu-fondo-de-emergencia");
    await expect(page.getByText("Segundo bloque importante.")).toBeVisible();
    expect(await page.content()).not.toContain("Confirmar la cifra");
  });

  test("preview: the share link opens the unpublished article for someone who isn't signed in", async ({ page, browser }) => {
    await newPost(page);
    await editor(page).click();
    await page.keyboard.type(`## Un subtítulo\n${"Contenido que todavía no se publica. ".repeat(10)}`);
    await page.getByRole("button", { name: /Vista previa/ }).click();
    const review = page.getByRole("dialog", { name: "Revisión antes de publicar" });
    await expect(review.frameLocator("iframe").getByRole("heading", { level: 1, name: "Cómo armar tu fondo de emergencia" })).toBeVisible();
    await review.getByRole("radio", { name: "Teléfono" }).click();
    await expect(review.frameLocator("iframe").getByRole("heading", { level: 2, name: "Un subtítulo" })).toBeVisible();
    await expect(review.getByRole("button", { name: "Publicar ahora" })).toHaveCount(0); // still a draft
    const link = await review.getByLabel("Enlace privado de vista previa").inputValue();
    const path = new URL(link).pathname;
    const guest = await browser.newContext();
    const other = await guest.newPage();
    await other.goto(path);
    await expect(other.getByText("Vista previa · aún no publicado")).toBeVisible();
    await expect(other.getByRole("heading", { level: 1, name: "Cómo armar tu fondo de emergencia" })).toBeVisible();
    await guest.close();
    // Not on the blog.
    await page.keyboard.press("Escape");
    await page.goto("/blog");
    await expect(page.getByText("Cómo armar tu fondo de emergencia")).toHaveCount(0);
  });
});

test.describe("public blog @mobile", () => {
  test("article on a phone: collapsible table of contents, share buttons, nothing sideways", async ({ page }) => {
    await newPost(page);
    await editor(page).click();
    for (const n of [1, 2, 3]) {
      await page.keyboard.type(`## Sección ${n}\n`);
      await page.keyboard.type(`${"Contenido útil para tus finanzas. ".repeat(8)}\n`);
    }
    await publish(page);
    await expect(page).toHaveURL(/\/admin\/blog\/\d+$/);
    await page.goto("/blog/como-armar-tu-fondo-de-emergencia");
    await noSideScroll(page);
    const toc = page.getByRole("button", { name: /En este artículo/ });
    if (await toc.isVisible()) {
      await toc.click();
      await expect(page.getByRole("link", { name: "Sección 2" }).first()).toBeVisible();
    }
    await expect(page.getByRole("link", { name: "Compartir en WhatsApp" })).toBeVisible();
  });
});
