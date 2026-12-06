import request from "supertest";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __testSetBlobStore, __testSetShell, htmlToText, normalizeTags, preparePostHtml, validateBlogPost, youtubeId } from "./index";
import { blogWrite, json, setupTestApp, signIn } from "./testHelpers";

const SHELL = `<!doctype html><html lang="es-MX"><head><!--seo:start--><!--seo:end--></head><body><div id="root"><!--app-html--></div></body></html>`;
const words = (n: number) => `<p>${Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ")}</p>`;
let ctx: ReturnType<typeof setupTestApp>;
let blobs: Map<string, { bytes: Buffer; type: string }>;

beforeEach(() => {
  ctx = setupTestApp();
  __testSetShell(SHELL);
  blobs = new Map();
  __testSetBlobStore({ put: async (path, bytes, type) => (blobs.set(path, { bytes, type }), `https://blob.test/${path}`) });
});
afterEach(() => {
  __testSetShell(null);
  __testSetBlobStore(null);
});

describe("sanitizer (every save)", () => {
  it.each([
    ['<p>hola<script>alert(1)</script></p>', "<p>hola</p>"],
    ['<img src="https://x.test/a.jpg" onerror="alert(1)" alt="a">', '<img src="https://x.test/a.jpg" alt="a" loading="lazy" decoding="async" />'],
    ['<img src="data:image/png;base64,AAAA" alt="x">', ""],
    ['<img src="javascript:alert(1)" alt="x">', ""],
    ['<img src="//evil.test/a.jpg" alt="x">', ""],
    ['<img src="http://insecure.test/a.jpg" alt="x">', ""],
    ['<img src="/images/a.jpg" alt="propia">', '<img src="/images/a.jpg" alt="propia" loading="lazy" decoding="async" />'],
    ['<a href="javascript:alert(1)">x</a>', "<a>x</a>"],
    ['<p style="position:fixed;inset:0" class="fixed">x</p>', "<p>x</p>"],
    ['<span style="color:red">rojo</span>', "rojo"],
    ['<iframe src="https://evil.test/embed"></iframe>', ""],
    ['<iframe src="https://www.youtube.com/watch?v=dQw4w9WgXcQ"></iframe>', 'src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"'],
    ['<aside class="callout callout-tip pwned" data-callout="tip"><p>ojo</p></aside>', '<aside class="callout callout-tip" data-callout="tip"><p>ojo</p></aside>'],
    ['<a href="https://otro.test">x</a>', '<a href="https://otro.test" target="_blank" rel="noopener noreferrer nofollow">x</a>'],
    ['<a href="/libro" target="_blank">x</a>', '<a href="/libro">x</a>'],
    ["<b>b</b><i>i</i>", "<strong>b</strong><em>i</em>"],
  ])("%s", (dirty, expected) => {
    const out = preparePostHtml(dirty).html;
    if (expected.startsWith("src=")) expect(out).toContain(expected);
    else expect(out).toBe(expected);
  });

  it("keeps the rich structures the editor makes: figure + caption, srcset, tables, lists, quotes", () => {
    const html = '<figure><img src="https://blob.test/a-w1200.webp" srcset="https://blob.test/a-w640.webp 640w, https://blob.test/a-w1200.webp 1200w" width="1200" height="800" alt="Libreta"><figcaption>Mi método</figcaption></figure><table><tbody><tr><th><p>A</p></th></tr><tr><td><p>1</p></td></tr></tbody></table><ul><li><p>x</p></li></ul><blockquote><p>q</p></blockquote><hr>';
    const out = preparePostHtml(html).html;
    for (const part of ["<figure>", 'srcset="https://blob.test/a-w640.webp 640w', "<figcaption>Mi método</figcaption>", "<table>", "<th><p>A</p></th>", "<ul>", "<blockquote>", "<hr />"]) expect(out).toContain(part);
  });

  it("a srcset with a non-https candidate is dropped (the src stays)", () => {
    const out = preparePostHtml('<img src="https://ok.test/a.jpg" srcset="javascript:x 1x" alt="a">').html;
    expect(out).not.toContain("srcset");
    expect(out).toContain('src="https://ok.test/a.jpg"');
  });

  it("headings get unique ids and become the table of contents; words and reading time", () => {
    const r = preparePostHtml(`<h2>Ahorro básico</h2><p>uno</p><h3>Paso <em>1</em></h3><h2>Ahorro básico</h2>${words(398)}`);
    expect(r.toc).toEqual([
      { id: "ahorro-basico", text: "Ahorro básico", level: 2 },
      { id: "paso-1", text: "Paso 1", level: 3 },
      { id: "ahorro-basico-2", text: "Ahorro básico", level: 2 },
    ]);
    expect(r.html).toContain('<h2 id="ahorro-basico-2">');
    expect(r.words).toBe(2 + 1 + 2 + 2 + 398);
    expect(r.minutes).toBe(2);
  });

  it("text extraction decodes entities (no '&amp;amp;' in counts, search or descriptions)", () => {
    expect(htmlToText("<p>A &amp; B</p><p>&lt;tag&gt;</p>")).toBe("A & B <tag>");
  });

  it.each([
    ["https://youtu.be/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10", "dQw4w9WgXcQ"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://m.youtube.com/embed/dQw4w9WgXcQ", "dQw4w9WgXcQ"],
    ["https://vimeo.com/123", null],
    ["not a url", null],
  ])("youtube id: %s", (url, id) => expect(youtubeId(url)).toBe(id));
});

describe("validation", () => {
  const now = new Date("2030-01-01T12:00:00Z");
  it("drafts can be incomplete; going live needs summary, real text, described images", () => {
    expect(validateBlogPost({ title: "Idea", category: "ahorro" }, now).ok).toBe(true);
    const live = { title: "T", excerpt: "E", body_html: words(40), category: "ahorro", status: "published" };
    expect(validateBlogPost({ ...live, excerpt: "" }, now)).toEqual({ ok: false, error: "validation.excerptRequired" });
    expect(validateBlogPost({ ...live, body_html: words(10) }, now)).toEqual({ ok: false, error: "validation.bodyRequired" });
    expect(validateBlogPost({ ...live, cover_url: "/images/a.jpg" }, now)).toEqual({ ok: false, error: "validation.coverAlt" });
    expect(validateBlogPost({ ...live, body_html: `${words(40)}<img src="https://x.test/a.jpg">` }, now)).toEqual({ ok: false, error: "validation.imageAlt" });
    expect(validateBlogPost({ ...live, body_html: `${words(40)}<img src="https://x.test/a.jpg" alt="Una libreta">` }, now).ok).toBe(true);
  });
  it("scheduling: at least a minute ahead, at most a year", () => {
    const sched = { title: "T", excerpt: "E", body_html: words(40), category: "ahorro", status: "scheduled" };
    expect(validateBlogPost({ ...sched, scheduled_at: "2029-12-31T00:00:00Z" }, now)).toEqual({ ok: false, error: "validation.scheduledAt" });
    expect(validateBlogPost({ ...sched, scheduled_at: "2031-06-01T00:00:00Z" }, now)).toEqual({ ok: false, error: "validation.scheduledAt" });
    expect(validateBlogPost({ ...sched, scheduled_at: "nope" }, now)).toEqual({ ok: false, error: "validation.scheduledAt" });
    const ok = validateBlogPost({ ...sched, scheduled_at: "2030-01-02T15:00:00Z" }, now);
    expect(ok.ok && ok.value.scheduled_at).toBe("2030-01-02T15:00:00.000Z");
  });
  it("tags: trimmed, deduped by slug (accents/case), 2–40 chars, max 8", () => {
    expect(normalizeTags(["Ahorro", "ahorro", "Ahórro ", "x", "  Fondo de  emergencia ", ...Array.from({ length: 10 }, (_, i) => `tag ${i}`)]).map((t) => t.name)).toEqual(["Ahorro", "Fondo de emergencia", "tag 0", "tag 1", "tag 2", "tag 3", "tag 4", "tag 5"]);
    expect(normalizeTags("not-an-array")).toEqual([]);
  });
});

describe("editor workflow (API)", () => {
  let admin: Awaited<ReturnType<typeof signIn>>;
  const live = { title: "Cómo ahorrar", excerpt: "Tu primer fondo de emergencia", body_html: `<h2>Paso 1</h2>${words(60)}`, category: "ahorro", status: "published", tags: ["Ahorro", "Fondo de emergencia"] };
  beforeEach(async () => {
    admin = await signIn(ctx.app, "silvia@example.com", "admin");
  });

  it("drafts autosave without filling the history; manual saves add a version; restore any version", async () => {
    const d = await json(admin, "post", "/api/admin/blog", { title: "Borrador", category: "ahorro", status: "draft" });
    const id = d.body.post.id;
    let at = d.body.post.updated_at;
    for (const n of [1, 2, 3]) {
      const r = await json(admin, "put", `/api/admin/blog/${id}`, { title: `Borrador ${n}`, category: "ahorro", status: "draft", autosave: true, expected_updated_at: at });
      expect(r.status).toBe(200);
      at = r.body.post.updated_at;
    }
    const versions = (await admin.get(`/api/admin/blog/${id}/revisions`)).body.revisions;
    expect(versions).toHaveLength(1); // only the manual create
    expect(versions[0].title).toBe("Borrador");
    const snap = (await admin.get(`/api/admin/blog/${id}/revisions/${versions[0].id}`)).body.snapshot;
    expect(snap).toMatchObject({ title: "Borrador", status: "draft" });
    expect((await admin.get(`/api/admin/blog/999/revisions/${versions[0].id}`)).status).toBe(404); // another post's version
  });

  it("autosave never touches a live post (it would publish half-written edits)", async () => {
    const p = await json(admin, "post", "/api/admin/blog", live);
    const r = await json(admin, "put", `/api/admin/blog/${p.body.post.id}`, { ...live, title: "a medias", autosave: true });
    expect(r.status).toBe(400);
    expect(r.body.error).toBe("errors.autosaveDraftOnly");
  });

  it("optimistic locking: saving over a newer version is a 409, not a silent overwrite", async () => {
    const p = await json(admin, "post", "/api/admin/blog", live);
    const stale = p.body.post.updated_at;
    const other = await json(admin, "put", `/api/admin/blog/${p.body.post.id}`, { ...live, excerpt: "Cambio en otra pestaña", expected_updated_at: stale });
    expect(other.status).toBe(200);
    const mine = await json(admin, "put", `/api/admin/blog/${p.body.post.id}`, { ...live, excerpt: "Mi cambio", expected_updated_at: stale });
    expect(mine.status).toBe(409);
    expect(mine.body.error).toBe("errors.blogConflict");
  });

  it("renaming a live post: old URL 301s (SSR) and the app is told; renaming back never loops", async () => {
    const p = await json(admin, "post", "/api/admin/blog", live);
    const id = p.body.post.id;
    await json(admin, "put", `/api/admin/blog/${id}`, { ...live, slug: "fondo-de-emergencia" });
    const old = await request(ctx.app).get("/blog/como-ahorrar");
    expect(old.status).toBe(301);
    expect(old.headers.location).toBe("/blog/fondo-de-emergencia");
    expect((await request(ctx.app).get("/api/public/blog/como-ahorrar")).body).toEqual({ redirect: "fondo-de-emergencia" });
    await json(admin, "put", `/api/admin/blog/${id}`, { ...live, slug: "como-ahorrar" });
    expect((await request(ctx.app).get("/blog/como-ahorrar")).status).toBe(200);
    expect((await request(ctx.app).get("/blog/fondo-de-emergencia")).headers.location).toBe("/blog/como-ahorrar");
  });

  it("keeps the first publish date on edits; scheduled posts appear only when due (cron makes it official)", async () => {
    const p = await json(admin, "post", "/api/admin/blog", live);
    const first = p.body.post.published_at;
    expect((await json(admin, "put", `/api/admin/blog/${p.body.post.id}`, { ...live, excerpt: "Editado" })).body.post.published_at).toBe(first);

    const soon = new Date(Date.now() + 120_000).toISOString();
    const s = await json(admin, "post", "/api/admin/blog", { ...live, title: "Programado", scheduled_at: soon, status: "scheduled" });
    expect(s.body.post).toMatchObject({ status: "scheduled", scheduled_at: soon, published_at: soon });
    expect((await request(ctx.app).get("/api/public/blog/programado")).status).toBe(404);
    expect((await request(ctx.app).get("/api/public/blog")).body.posts.map((x: any) => x.slug)).toEqual(["como-ahorrar"]);
    ctx.repo.state.posts.find((x) => x.slug === "programado")!.scheduled_at = new Date(Date.now() - 1000).toISOString(); // time passes
    expect((await request(ctx.app).get("/api/public/blog/programado")).status).toBe(200);
    process.env.CRON_SECRET = "c";
    const cron = await request(ctx.app).get("/api/cron/booking-reminders").set("Authorization", "Bearer c");
    delete process.env.CRON_SECRET;
    expect(cron.body.published).toBe(1);
    expect(ctx.repo.state.posts.find((x) => x.slug === "programado")!.status).toBe("published");
  });

  it("content editors can write; customers and strangers can't", async () => {
    const editor = await signIn(ctx.app, "edi@example.com", "admin", "content");
    expect((await json(editor, "post", "/api/admin/blog", live)).status).toBe(201);
    const customer = await signIn(ctx.app, "ana@example.com");
    expect((await json(customer, "post", "/api/admin/blog", live)).status).toBe(401);
  });
});

describe("public blog: list, search, tags, related, SEO surfaces", () => {
  beforeEach(async () => {
    const day = (n: number) => new Date(Date.UTC(2030, 0, n, 12)).toISOString();
    for (let i = 1; i <= 15; i++) await ctx.repo.createBlogPost(blogWrite({ slug: `post-${i}`, title: `Artículo ${i}`, published_at: day(i), tags: i % 2 ? [{ slug: "ahorro", name: "Ahorro" }] : [{ slug: "inversion", name: "Inversión" }], category: i % 3 ? "ahorro" : "inversion" }));
    await ctx.repo.createBlogPost(blogWrite({ slug: "borrador", title: "Secreto", status: "draft", published_at: null }));
  });

  it("pages of 12, newest first, never drafts; search and tag filters; tag counts", async () => {
    const p1 = (await request(ctx.app).get("/api/public/blog")).body;
    expect(p1).toMatchObject({ total: 15, page: 1, page_size: 12 });
    expect(p1.posts[0].slug).toBe("post-15");
    expect(p1.posts.some((x: any) => x.slug === "borrador")).toBe(false);
    expect((await request(ctx.app).get("/api/public/blog?page=2")).body.posts).toHaveLength(3);
    expect((await request(ctx.app).get("/api/public/blog?tag=inversion")).body.total).toBe(7);
    expect((await request(ctx.app).get("/api/public/blog?q=artículo 1")).body.total).toBe(7); // 1, 10–15
    expect((await request(ctx.app).get("/api/public/blog?q=secreto")).body.total).toBe(0);
    expect(p1.tags).toEqual([{ slug: "ahorro", name: "Ahorro", count: 8 }, { slug: "inversion", name: "Inversión", count: 7 }]);
    expect(p1.posts[0]).not.toHaveProperty("body_html");
  });

  it("a post brings related posts (shared tags first) and its SEO block", async () => {
    const r = (await request(ctx.app).get("/api/public/blog/post-3")).body;
    expect(r.related).toHaveLength(3);
    expect(r.related.every((x: any) => x.tags.some((t: any) => t.slug === "ahorro"))).toBe(true);
    expect(r.seo.title).toBe("Artículo 3 · Silvia Mercado");
    expect(r.seo.json_ld["@graph"][0]["@type"]).toBe("BlogPosting");
  });

  it("server-rendered tag page + list pages with rel prev/next", async () => {
    const tag = await request(ctx.app).get("/blog/tema/ahorro");
    expect(tag.status).toBe(200);
    expect(tag.text).toContain("Artículos sobre Ahorro");
    expect(tag.text).toContain('"@type":"CollectionPage"');
    expect((await request(ctx.app).get("/blog/tema/no-existe")).status).toBe(404);
    const list = await request(ctx.app).get("/blog");
    expect(list.text).toContain('<link rel="next" href="https://silviamercadofinanzas.com/blog?pagina=2" data-seo />');
    const p2 = await request(ctx.app).get("/blog?pagina=2");
    expect(p2.text).toContain('<link rel="prev" href="https://silviamercadofinanzas.com/blog" data-seo />');
  });

  it("article page for crawlers: TOC, tags, author box, related, article:tag, reading time", async () => {
    await ctx.repo.createBlogPost(blogWrite({ slug: "guia", title: "Guía", body_html: '<h2 id="uno">Uno</h2><p>a</p><h2 id="dos">Dos</h2><p>b</p><h3 id="tres">Tres</h3>', tags: [{ slug: "ahorro", name: "Ahorro" }], reading_minutes: 4 }));
    const r = await request(ctx.app).get("/blog/guia");
    expect(r.text).toContain('<a href="#uno">Uno</a>');
    expect(r.text).toContain('<a href="/blog/tema/ahorro" rel="tag">Ahorro</a>');
    expect(r.text).toContain('rel="author"');
    expect(r.text).toContain("Artículos relacionados");
    expect(r.text).toContain('<meta property="article:tag" content="Ahorro" data-seo />');
    expect(r.text).toContain("4 min de lectura");
  });

  it("RSS feed: latest posts with full content; drafts never", async () => {
    const r = await request(ctx.app).get("/blog/rss.xml");
    expect(r.headers["content-type"]).toContain("application/rss+xml");
    expect(r.text).toContain("<link>https://silviamercadofinanzas.com/blog/post-15</link>");
    expect(r.text).toContain("<content:encoded><![CDATA[");
    expect(r.text).not.toContain("Secreto");
  });

  it("sitemap: posts with their image, and tag pages that have at least 2 posts", async () => {
    const r = await request(ctx.app).get("/sitemap.xml");
    expect(r.text).toContain("<loc>https://silviamercadofinanzas.com/blog/tema/ahorro</loc>");
    expect(r.text).toContain("<loc>https://silviamercadofinanzas.com/blog/post-1</loc>");
    expect(r.text).not.toContain("borrador");
  });
});

describe("image uploads (real sharp, fake storage)", () => {
  let admin: Awaited<ReturnType<typeof signIn>>;
  const photo = (w: number, h: number, color = { r: 10, g: 60, b: 120 }) => sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();
  const upload = (agent: typeof admin, bytes: Buffer, type = "image/jpeg", alt?: string) => {
    const req = agent.post("/api/admin/media").set("Content-Type", type);
    if (alt) req.set("X-Alt-Text", encodeURIComponent(alt));
    return req.send(bytes);
  };
  beforeEach(async () => {
    admin = await signIn(ctx.app, "silvia@example.com", "admin");
  });

  it("makes WebP 640/1200/1920 + a 1200×630 share crop, stores them once, never upscales", async () => {
    const r = await upload(admin, await photo(2400, 1600), "image/jpeg", "Libreta con presupuesto");
    expect(r.status).toBe(201);
    expect(r.body.media).toMatchObject({ width: 2400, height: 1600, alt: "Libreta con presupuesto" });
    expect(r.body.media.srcset.split(", ").map((x: string) => x.split(" ")[1])).toEqual(["640w", "1200w", "1920w"]);
    const files = [...blobs.keys()];
    expect(files.filter((f) => f.endsWith(".webp"))).toHaveLength(3);
    const og = [...blobs.entries()].find(([k]) => k.endsWith("-og.jpg"))![1];
    expect(await sharp(og.bytes).metadata()).toMatchObject({ width: 1200, height: 630, format: "jpeg" });
    const w640 = [...blobs.entries()].find(([k]) => k.endsWith("-w640.webp"))![1];
    expect(await sharp(w640.bytes).metadata()).toMatchObject({ width: 640, format: "webp" });
    // Same picture again: same media, nothing re-uploaded.
    const again = await upload(admin, await photo(2400, 1600));
    expect(again.body.media.id).toBe(r.body.media.id);
    expect(blobs.size).toBe(files.length);
    const small = await upload(admin, await photo(500, 400, { r: 200, g: 0, b: 0 }));
    expect(small.body.media.srcset).toMatch(/ 500w$/); // no fake bigger sizes
  });

  it("strips EXIF/GPS (re-encoded) and uses the real format, not the declared type", async () => {
    const withGps = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#fff" } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: "secreto" } } }).toBuffer();
    expect((await sharp(withGps).metadata()).exif).toBeTruthy();
    const r = await upload(admin, withGps, "image/png"); // lies about the type
    expect(r.status).toBe(201);
    const out = [...blobs.values()].find((b) => b.type === "image/webp")!;
    expect((await sharp(out.bytes).metadata()).exif).toBeUndefined();
  });

  it("rejects non-images, empty, too-large, non-image content types, and non-blog roles", async () => {
    expect((await upload(admin, Buffer.from("<svg onload=alert(1)>"), "image/png")).status).toBe(415);
    expect((await upload(admin, Buffer.alloc(0))).status).toBe(415);
    expect((await upload(admin, Buffer.alloc(5 * 1024 * 1024, 1))).status).toBe(413);
    expect((await admin.post("/api/admin/media").set("Content-Type", "text/plain").send("x")).status).toBe(415);
    const customer = await signIn(ctx.app, "ana@example.com");
    expect((await upload(customer, await photo(100, 100))).status).toBe(401);
  });

  it("no storage configured → a clear 503 (not a crash)", async () => {
    __testSetBlobStore(null);
    const prev = process.env.BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_READ_WRITE_TOKEN;
    const r = await upload(admin, await photo(300, 200));
    if (prev) process.env.BLOB_READ_WRITE_TOKEN = prev;
    expect(r.status).toBe(503);
    expect(r.body.error).toBe("errors.storageUnavailable");
  });

  it("a cover from the library shows in the post (responsive) and as the share image", async () => {
    const m = (await upload(admin, await photo(2000, 1200), "image/jpeg", "Portada")).body.media;
    const live = { title: "Con portada", excerpt: "E", body_html: words(40), category: "ahorro", status: "published", cover_media_id: m.id, cover_alt: "Portada" };
    expect((await json(admin, "post", "/api/admin/blog", { ...live, cover_media_id: 99999 })).body.error).toBe("validation.url");
    expect((await json(admin, "post", "/api/admin/blog", live)).status).toBe(201);
    const pub = (await request(ctx.app).get("/api/public/blog/con-portada")).body;
    expect(pub.post.cover).toMatchObject({ id: m.id, width: 2000 });
    expect(pub.seo.image).toBe(m.og_url);
    const ssr = await request(ctx.app).get("/blog/con-portada");
    expect(ssr.text).toContain(`<meta property="og:image" content="${m.og_url}" data-seo />`);
    expect(ssr.text).toContain('<meta property="og:image:width" content="1200" data-seo />');
    expect(ssr.text).toContain('<meta property="og:image:height" content="630" data-seo />');
    expect(ssr.text).toContain('sizes="(min-width: 768px) 768px, 100vw"');
  });
});
