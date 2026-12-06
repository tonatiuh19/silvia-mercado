/**
 * Blog editor v3: new blocks survive the sanitizer (and nothing else does), embeds, FAQ structured data,
 * internal notes never reach readers, and private preview links (stable per post, expire, noindex).
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __testSetShell, blogPreviewIdFromToken, blogPreviewToken, editorHtmlWithNotes, embedSrc, faqFromHtml, preparePostHtml } from "./index";
import { blogWrite, json, setupTestApp, signIn } from "./testHelpers";

const SHELL = `<!doctype html><html lang="es-MX"><head><!--seo:start--><!--seo:end--></head><body><div id="root"><!--app-html--></div></body></html>`;
const words = (n: number) => `<p>${Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ")}</p>`;
let ctx: ReturnType<typeof setupTestApp>;

beforeEach(() => {
  ctx = setupTestApp();
  __testSetShell(SHELL);
});
afterEach(() => {
  __testSetShell(null);
  delete process.env.CRON_SECRET;
});

const post = (over: Record<string, unknown> = {}) => ({ title: "Cómo armar tu fondo de emergencia", excerpt: "Tres pasos para dormir tranquila.", body_html: words(60), category: "ahorro", cta: "libro", status: "published", tags: [], ...over });

describe("sanitizer: new blocks", () => {
  it.each([
    ['<aside class="callout callout-important" data-callout="important"><p>x</p></aside>', '<aside class="callout callout-important" data-callout="important"><p>x</p></aside>'],
    ['<aside class="callout callout-takeaways" data-callout="takeaways"><ul><li><p>a</p></li></ul></aside>', '<aside class="callout callout-takeaways" data-callout="takeaways"><ul><li><p>a</p></li></ul></aside>'],
    ['<aside class="callout callout-x" data-callout="evil"><p>x</p></aside>', '<aside class="callout"><p>x</p></aside>'],
    ['<ol class="steps"><li><p>uno</p></li></ol>', '<ol class="steps"><li><p>uno</p></li></ol>'],
    ['<ol class="pwn" start="3"><li>x</li></ol>', "<ol><li>x</li></ol>"],
    ['<details class="faq" open onclick="x()"><summary>¿Cuánto?</summary><div class="faq-a"><p>3 meses</p></div></details>', '<details class="faq"><summary>¿Cuánto?</summary><div class="faq-a"><p>3 meses</p></div></details>'],
    ['<details class="toggle"><summary>Más</summary><div class="toggle-body"><p>x</p></div></details>', '<details class="toggle"><summary>Más</summary><div class="toggle-body"><p>x</p></div></details>'],
    ['<div class="cols"><div class="col"><p>a</p></div><div class="col"><p>b</p></div></div>', '<div class="cols"><div class="col"><p>a</p></div><div class="col"><p>b</p></div></div>'],
    ['<div class="gallery"><figure><img src="https://b.test/a.webp" alt="a"></figure></div>', '<div class="gallery"><figure><img src="https://b.test/a.webp" alt="a" loading="lazy" decoding="async" /></figure></div>'],
    ['<div style="position:fixed" class="overlay">x</div>', "<div>x</div>"],
    ['<p class="cta-button"><a href="/libro">Compra</a></p>', '<p class="cta-button"><a href="/libro">Compra</a></p>'],
    ['<aside class="product-card" data-sku="book-digital"></aside>', '<aside class="product-card" data-sku="book-digital"></aside>'],
    ['<aside class="product-card" data-sku="../../etc"></aside>', ""],
    ['<p><span class="note" data-note="revisar" data-note-id="a">texto</span></p>', "<p>texto</p>"],
    ['<iframe src="https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk?si=x"></iframe>', 'src="https://open.spotify.com/embed/episode/4rOoJ6Egrf8K2IrywzwOMk"'],
    ['<iframe src="https://www.instagram.com/p/C1a2b3c4d5/"></iframe>', 'src="https://www.instagram.com/p/C1a2b3c4d5/embed"'],
    ['<iframe src="https://www.tiktok.com/@silvia/video/7212345678901234567"></iframe>', 'src="https://www.tiktok.com/embed/v2/7212345678901234567"'],
    ['<iframe src="https://evil.spotify.com.evil.test/episode/x"></iframe>', ""],
  ])("%s", (input, expected) => {
    const out = preparePostHtml(input).html;
    if (expected.startsWith("src=")) expect(out).toContain(expected);
    else expect(out).toBe(expected);
  });

  it("embedSrc: only real Instagram / TikTok / Spotify content, https only", () => {
    expect(embedSrc("https://open.spotify.com/intl-es/track/4rOoJ6Egrf8K2IrywzwOMk")).toBe("https://open.spotify.com/embed/track/4rOoJ6Egrf8K2IrywzwOMk");
    expect(embedSrc("https://instagram.com/reel/AbCdEf123/?igsh=x")).toBe("https://www.instagram.com/reel/AbCdEf123/embed");
    expect(embedSrc("https://www.instagram.com/tv/AbCdEf123")).toBe("https://www.instagram.com/p/AbCdEf123/embed");
    expect(embedSrc("http://open.spotify.com/track/4rOoJ6Egrf8K2IrywzwOMk")).toBeNull();
    expect(embedSrc("https://www.tiktok.com/@silvia")).toBeNull();
    expect(embedSrc("no es url")).toBeNull();
    expect(embedSrc("https://example.com/p/abc")).toBeNull();
  });

  it("FAQ blocks → question / answer pairs; editor copy only when there are notes", () => {
    expect(faqFromHtml('<details class="faq"><summary>¿Qué es?</summary><div class="faq-a"><p>Un <strong>fondo</strong>.</p></div></details><details class="toggle"><summary>No</summary><div class="toggle-body"><p>x</p></div></details>')).toEqual([{ q: "¿Qué es?", a: "Un fondo." }]);
    expect(editorHtmlWithNotes("<p>sin notas</p>")).toBeNull();
    expect(editorHtmlWithNotes('<p><span class="note" data-note="ojo" data-note-id="1" data-note-by="Ana" onclick="x">a</span><script>x</script></p>')).toBe('<p><span class="note" data-note="ojo" data-note-id="1" data-note-by="Ana">a</span></p>');
  });
});

describe("internal notes never reach readers", () => {
  it("public API / crawler HTML / RSS have no notes; the admin gets them back; removing notes clears the editor copy", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const body = `<p><span class="note" data-note="¿cifra actual?" data-note-id="n1" data-note-by="Silvia">El 60 % no ahorra</span></p>${words(60)}`;
    const r = await json(admin, "post", "/api/admin/blog", post({ body_html: body }));
    expect(r.status).toBe(201);
    expect(r.body.post.editor_html).toContain('data-note="¿cifra actual?"');
    expect(r.body.post.body_html).not.toContain("data-note");
    const pub = await request(ctx.app).get(`/api/public/blog/${r.body.post.slug}`);
    expect(JSON.stringify(pub.body)).not.toMatch(/data-note|cifra actual|editor_html|body_editor/);
    expect(pub.body.post.body_html).toContain("El 60 % no ahorra");
    const page = await request(ctx.app).get(`/blog/${r.body.post.slug}`);
    expect(page.text).not.toMatch(/cifra actual/);
    const rss = await request(ctx.app).get("/blog/rss.xml");
    expect(rss.text).not.toMatch(/cifra actual/);
    const back = await admin.get(`/api/admin/blog/${r.body.post.id}`);
    expect(back.body.post.editor_html).toContain("cifra actual");
    const clean = await json(admin, "put", `/api/admin/blog/${r.body.post.id}`, post({ body_html: words(60) }));
    expect(clean.body.post.editor_html).toBeNull();
  });

  it("FAQ blocks become FAQPage structured data for Google", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const faq = '<details class="faq"><summary>¿Cuánto ahorrar?</summary><div class="faq-a"><p>Entre 3 y 6 meses de gastos.</p></div></details>';
    const r = await json(admin, "post", "/api/admin/blog", post({ body_html: words(60) + faq }));
    const pub = await request(ctx.app).get(`/api/public/blog/${r.body.post.slug}`);
    const graph = pub.body.seo.json_ld["@graph"];
    expect(graph.find((g: any) => g["@type"] === "FAQPage")).toEqual(expect.objectContaining({ mainEntity: [{ "@type": "Question", name: "¿Cuánto ahorrar?", acceptedAnswer: { "@type": "Answer", text: "Entre 3 y 6 meses de gastos." } }] }));
  });
});

describe("private previews", () => {
  it("unsaved changes preview through a signed link (same article payload as readers, noindex, no-store)", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const r = await json(admin, "post", "/api/admin/blog/preview", post({ status: "draft", body_html: `<h2>Paso 1</h2>${words(40)}<p><span class="note" data-note="x" data-note-id="1">interno</span></p>` }));
    expect(r.status).toBe(200);
    expect(r.body.url).toMatch(/^\/vista-previa\/\d+\.[\w-]{32}$/);
    expect(Date.parse(r.body.expires_at) - Date.now()).toBeGreaterThan(6.9 * 86400_000);
    const token = r.body.url.split("/").pop();
    const pub = await request(ctx.app).get(`/api/public/blog-preview/${token}`);
    expect(pub.status).toBe(200);
    expect(pub.headers["x-robots-tag"]).toBe("noindex, nofollow");
    expect(pub.headers["cache-control"]).toBe("no-store");
    expect(pub.body.post).toMatchObject({ title: "Cómo armar tu fondo de emergencia", toc: [{ id: "paso-1", text: "Paso 1", level: 2 }] });
    expect(pub.body.post.body_html).not.toContain("data-note");
    expect(pub.body.seo.title).toBe("Cómo armar tu fondo de emergencia · Silvia Mercado");
    expect(pub.body.expires_at).toBe(r.body.expires_at);
    // Nothing was saved.
    expect(ctx.repo.state.posts).toHaveLength(0);
  });

  it("one link per post: previewing again updates what the shared link shows", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const saved = await json(admin, "post", "/api/admin/blog", post({ status: "draft" }));
    const id = saved.body.post.id;
    const a = await json(admin, "post", "/api/admin/blog/preview", post({ post_id: id, title: "Primera versión del artículo largo" }));
    const b = await json(admin, "post", "/api/admin/blog/preview", post({ post_id: id, title: "Segunda versión del artículo largo" }));
    expect(b.body.url).toBe(a.body.url);
    const pub = await request(ctx.app).get(`/api/public/blog-preview/${a.body.url.split("/").pop()}`);
    expect(pub.body.post.title).toBe("Segunda versión del artículo largo");
    // A new (unsaved) post gets its own link.
    const c = await json(admin, "post", "/api/admin/blog/preview", post({ title: "Otro artículo nuevo sin guardar" }));
    expect(c.body.url).not.toBe(a.body.url);
  });

  it("broken internal links are reported (static pages, live posts and tag pages are fine; external links ignored)", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await ctx.repo.createBlogPost(blogWrite({ slug: "vivo", status: "published" }));
    await ctx.repo.createBlogPost(blogWrite({ slug: "borrador", status: "draft", published_at: null }));
    const links = ["/libro", "/agendar?x=1", "/blog/vivo#paso", "/blog/tema/ahorro", "/blog/borrador", "/blog/no-existe", "https://silviamercadofinanzas.com/nada", "https://www.silviamercadofinanzas.com/sobre-mi", "https://otro.test/x", "mailto:a@b.c"];
    const body = words(40) + `<p>${links.map((l) => `<a href="${l}">x</a>`).join(" ")}</p>`;
    const r = await json(admin, "post", "/api/admin/blog/preview", post({ body_html: body }));
    expect(r.body.broken_links).toEqual(["/blog/borrador", "/blog/no-existe", "https://silviamercadofinanzas.com/nada"]);
  });

  it("forged / unknown / expired links; validation; permissions; cron purges expired previews", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const r = await json(admin, "post", "/api/admin/blog/preview", post());
    const token = r.body.url.split("/").pop() as string;
    const id = blogPreviewIdFromToken(token)!;
    expect(blogPreviewToken(id)).toBe(token);
    expect((await request(ctx.app).get(`/api/public/blog-preview/${id}.${"a".repeat(32)}`)).status).toBe(404);
    expect((await request(ctx.app).get(`/api/public/blog-preview/${blogPreviewToken(9999)}`)).status).toBe(404);
    expect((await request(ctx.app).get("/api/public/blog-preview/nope")).status).toBe(404);
    ctx.repo.state.previews[0].expires_at = new Date(Date.now() - 1000).toISOString();
    const gone = await request(ctx.app).get(`/api/public/blog-preview/${token}`);
    expect(gone.status).toBe(410);
    expect(gone.body.error).toBe("errors.previewExpired");
    process.env.CRON_SECRET = "c";
    await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer c");
    expect(ctx.repo.state.previews).toHaveLength(0);

    expect((await json(admin, "post", "/api/admin/blog/preview", post({ title: "" }))).body.error).toBe("validation.titleRequired");
    expect((await json(admin, "post", "/api/admin/blog/preview", post({ post_id: 999 }))).status).toBe(404);
    expect((await json(request(ctx.app), "post", "/api/admin/blog/preview", post())).status).toBe(401);
    const content = await signIn(ctx.app, "blog@example.com", "admin", "content");
    expect((await json(content, "post", "/api/admin/blog/preview", post())).status).toBe(200); // content editors can preview
  });

  it("the preview page is a private app page (noindex, never cached)", async () => {
    const res = await request(ctx.app).get("/vista-previa/1.abc");
    expect(res.headers["x-robots-tag"]).toMatch(/noindex/);
  });
});
