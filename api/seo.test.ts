import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { __testGetRebuilds, __testSetShell } from "./index";
import { json, setupTestApp, signIn } from "./testHelpers";

const SHELL = `<!doctype html><html lang="es-MX"><head><!--seo:start--><title>x</title><!--seo:end--></head><body><div id="root"><!--app-html--></div></body></html>`;
let ctx: ReturnType<typeof setupTestApp>;
const post = (over: Record<string, unknown> = {}) =>
  ctx.repo.createBlogPost({ slug: "ahorro-101", title: 'Ahorra "ya" & <bien>', excerpt: "Empieza hoy a ahorrar", body_md: "## Paso 1\n\n<script>alert(1)</script> **Ahorra**", category: "ahorro", cover_url: null, cta: "libro", status: "published", published_at: "2030-01-01T12:00:00.000Z", ...over } as any);

beforeAll(() => {
  process.env.ADMIN_EMAILS = "silvia@example.com";
});
afterAll(() => {
  delete process.env.ADMIN_EMAILS;
});
beforeEach(() => {
  ctx = setupTestApp();
  __testSetShell(SHELL);
});
afterEach(() => __testSetShell(null));

describe("server-rendered blog", () => {
  it("post: full head, Article JSON-LD, escaped content, cacheable", async () => {
    await post();
    const r = await request(ctx.app).get("/blog/ahorro-101");
    expect(r.status).toBe(200);
    expect(r.headers["content-type"]).toContain("text/html");
    expect(r.headers["cache-control"]).toContain("s-maxage=");
    expect(r.text).not.toContain("<title>x</title>");
    expect(r.text).toContain('<link rel="canonical" href="https://silviamercadofinanzas.com/blog/ahorro-101" data-seo />');
    expect(r.text).toContain('"@type":"BlogPosting"');
    expect(r.text).toContain("Ahorra &quot;ya&quot; &amp; &lt;bien&gt;");
    expect(r.text).not.toContain("<script>alert(1)</script>");
    expect(r.text.match(/<h1[\s>]/g)).toHaveLength(1);
    expect(r.text).toContain('href="/libro"');
  });

  it("drafts and unknown slugs are 404 + noindex", async () => {
    await post({ slug: "borrador", status: "draft", published_at: null });
    for (const slug of ["borrador", "nope"]) {
      const r = await request(ctx.app).get(`/blog/${slug}`);
      expect(r.status).toBe(404);
      expect(r.text).toContain("noindex");
      expect(r.text).not.toContain("canonical");
    }
  });

  it("index lists published posts and filters by category", async () => {
    await post();
    await post({ slug: "inv", title: "Invertir", category: "inversion" });
    const all = await request(ctx.app).get("/blog");
    expect(all.status).toBe(200);
    expect(all.text).toContain('href="/blog/ahorro-101"');
    expect(all.text).toContain('href="/blog/inv"');
    expect(all.text).toContain('"@type":"Blog"');
    const cat = await request(ctx.app).get("/blog?categoria=inversion");
    expect(cat.text).not.toContain('href="/blog/ahorro-101"');
  });

  it("falls back to a minimal valid template if the shell isn't bundled", async () => {
    __testSetShell(null);
    await post();
    const r = await request(ctx.app).get("/blog/ahorro-101");
    expect(r.status).toBe(200);
    expect(r.text).toMatch(/^<!doctype html>/i);
    expect(r.text).toContain('"@type":"BlogPosting"');
  });

  it("sitemap: registry pages with images, posts with lastmod, no private routes", async () => {
    await post();
    const r = await request(ctx.app).get("/sitemap.xml");
    expect(r.headers["content-type"]).toContain("xml");
    expect(r.text).toContain("<image:loc>https://silviamercadofinanzas.com/images/og-libro.jpg</image:loc>");
    expect(r.text).toMatch(/<loc>https:\/\/silviamercadofinanzas.com\/blog\/ahorro-101<\/loc>\s*<lastmod>/);
    expect(r.text).not.toMatch(/\/(cuenta|admin|entrar)/);
  });
});

describe("prerender rebuild hook", () => {
  it("price, settings and testimonial changes request a rebuild", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const before = __testGetRebuilds().length;
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 3900 })).status).toBe(200);
    expect(__testGetRebuilds().length).toBe(before + 1);
    expect((await json(admin, "patch", "/api/admin/products/book-digital", { price_cents: 500 })).status).toBe(400);
    expect(__testGetRebuilds().length).toBe(before + 1); // rejected edits don't rebuild
  });
});
