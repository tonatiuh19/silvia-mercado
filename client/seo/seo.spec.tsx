import { describe, expect, it } from "vitest";
import vercel from "../../vercel.json";
import es from "@/locales/es/translation.json";
import { renderMarkdown } from "@/lib/markdown";
import { render as ssr } from "@/entry-server";
import { SITE as SITE_FIXTURE } from "@/test/mockApi";
import type { BlogPost as BlogPostDto } from "@shared/api";
import { BLOG_CATEGORY_LABELS, SEO_SITEMAP, pageFileFor, blogPostJsonLd, blogPostSeo, renderMarkdownServer, seoHeadHtml } from "../../api/index";
import { PRIVATE_PREFIXES, SEO_PAGES, SITE_URL, headHtml, headTagsFor, jsonLdFor, safeJson, seoFor, type SeoData } from "./pages";

const data: SeoData = { products: SITE_FIXTURE.products, settings: { ...SITE_FIXTURE.settings, social_instagram: "https://instagram.com/silvia", whatsapp_number: "5215512345678" }, testimonials: [] };
const graph = (path: string) => (jsonLdFor(seoFor(path)!, data)["@graph"] as any[]);
const types = (path: string) => graph(path).flatMap((n) => [n["@type"]].flat());

describe("SEO registry (source of truth)", () => {
  it("every public page: unique, well-sized title + description (Google truncates past ~60 / ~160 chars)", () => {
    expect(new Set(SEO_PAGES.map((p) => p.title)).size).toBe(SEO_PAGES.length);
    expect(new Set(SEO_PAGES.map((p) => p.description)).size).toBe(SEO_PAGES.length);
    for (const p of SEO_PAGES) {
      expect(p.title.length, `${p.path} title "${p.title}"`).toBeGreaterThanOrEqual(25);
      expect(p.title.length, `${p.path} title "${p.title}"`).toBeLessThanOrEqual(65);
      expect(p.description.length, `${p.path} description`).toBeGreaterThanOrEqual(70);
      expect(p.description.length, `${p.path} description`).toBeLessThanOrEqual(160);
      expect(p.imageAlt.length, p.path).toBeGreaterThan(5);
    }
  });

  it("no private route is ever listed as public", () => {
    for (const p of SEO_PAGES) for (const prefix of PRIVATE_PREFIXES) expect(p.path === prefix || p.path.startsWith(`${prefix}/`), p.path).toBe(false);
  });

  it("seoFor normalizes trailing slashes, query strings and hashes", () => {
    expect(seoFor("/libro/")?.path).toBe("/libro");
    expect(seoFor("/libro?utm_source=ig#formatos")?.path).toBe("/libro");
    expect(seoFor("/")?.path).toBe("/");
    expect(seoFor("/cuenta")).toBeUndefined();
  });

  it("head tags: canonical (apex, https, no trailing slash), hreflang, OG + Twitter with sized image, index", () => {
    const h = headHtml(seoFor("/libro")!, data);
    expect(h).toContain(`<link rel="canonical" href="${SITE_URL}/libro" data-seo />`);
    expect(h).toContain(`<link rel="alternate" hreflang="es-MX" href="${SITE_URL}/libro" data-seo />`);
    expect(h).toContain(`<link rel="alternate" hreflang="x-default" href="${SITE_URL}/libro" data-seo />`);
    expect(h).toContain(`<meta property="og:image" content="${SITE_URL}/images/og-libro.jpg" data-seo />`);
    expect(h).toContain('<meta property="og:image:width" content="1200" data-seo />');
    expect(h).toContain('<meta property="og:image:height" content="630" data-seo />');
    expect(h).toContain('<meta property="og:type" content="book" data-seo />');
    expect(h).toContain('<meta property="og:locale" content="es_MX" data-seo />');
    expect(h).toContain('<meta name="twitter:card" content="summary_large_image" data-seo />');
    expect(h).toMatch(/content="index, follow, max-image-preview:large/);
    expect(headHtml(seoFor("/")!, data)).toContain(`<link rel="canonical" href="${SITE_URL}/" data-seo />`);
    expect(headHtml(null, data)).toContain('content="noindex, nofollow"');
    expect(headHtml(null, data)).not.toContain("canonical");
  });

  it("every share image exists in public/", async () => {
    const fs = await import("fs");
    for (const p of SEO_PAGES) expect(fs.existsSync(`public${p.image}`), p.image).toBe(true);
  });

  it("escapes attribute-breaking characters", () => {
    const h = headHtml({ ...SEO_PAGES[0], title: 'A "b" & <c>' }, data);
    expect(h).toContain("<title data-seo>A \"b\" &amp; &lt;c&gt;</title>");
    expect(h).toContain('content="A &quot;b&quot; &amp; &lt;c&gt;"');
  });

  it("JSON-LD can never break out of its <script>", () => {
    expect(safeJson({ x: "</script><script>alert(1)</script>" })).not.toContain("</script>");
    expect(safeJson({ x: "a b" })).toContain("\\u2028");
    const h = headHtml({ ...SEO_PAGES[0], jsonLd: () => [{ "@type": "Thing", name: "</script><img onerror=x>" }] }, data);
    expect(h.match(/<\/script>/g)).toHaveLength(1);
  });
});

describe("structured data", () => {
  it("every page carries Person + business + WebSite with stable @ids, plus WebPage and breadcrumbs", () => {
    for (const p of SEO_PAGES) {
      const t = types(p.path);
      expect(t, p.path).toEqual(expect.arrayContaining(["Person", "ProfessionalService", "FinancialService", "WebSite"]));
      if (p.path !== "/") expect(t, p.path).toContain("BreadcrumbList");
    }
    const crumbs = graph("/capitulo-gratis").find((n) => n["@type"] === "BreadcrumbList");
    expect(crumbs.itemListElement.map((i: any) => i.item)).toEqual([`${SITE_URL}/`, `${SITE_URL}/libro`, `${SITE_URL}/capitulo-gratis`]);
  });

  it("Silvia: credential, education, memberships, social profiles only when they're real https links", () => {
    const person = graph("/sobre-mi").find((n) => n["@type"] === "Person");
    expect(person.hasCredential[0].name).toContain("CNSG");
    expect(person.memberOf.map((m: any) => m.name)).toEqual(expect.arrayContaining([expect.stringContaining("MDRT")]));
    expect(person.sameAs).toEqual(["https://instagram.com/silvia"]);
    const noSocial = jsonLdFor(seoFor("/")!, { products: [], settings: { social_instagram: "instagram.com/x" } })["@graph"] as any[];
    expect(noSocial.find((n) => n["@type"] === "Person").sameAs).toBeUndefined();
    expect(types("/sobre-mi")).toContain("ProfilePage");
  });

  it("Book: author, offers in MXN from the live catalog (never invented), FAQ from the page", () => {
    const book = graph("/libro").find((n) => n["@type"] === "Book");
    expect(book.author["@id"]).toBe(`${SITE_URL}/#silvia`);
    expect(book.offers.map((o: any) => [o.name, o.price, o.priceCurrency])).toEqual([
      ["Edición Digital", "29.00", "MXN"],
      ["Edición Física", "47.00", "MXN"],
    ]);
    expect(book.offers[0].url).toBe(`${SITE_URL}/libro/comprar?sku=book-digital`);
    const faq = graph("/libro").find((n) => n["@type"] === "FAQPage");
    expect(faq.mainEntity).toHaveLength(es.book.faq.items.length);
    const empty = jsonLdFor(seoFor("/libro")!, { products: [], settings: null })["@graph"] as any[];
    expect(empty.find((n) => n["@type"] === "Book").offers).toBeUndefined();
  });

  it("Services: each active service with its MXN offer; monthly plans as unit prices", () => {
    const vip = { ...SITE_FIXTURE.products[3], sku: "svc-vip", name: "Coaching VIP", billing: "monthly" as const, price_cents: 199700 };
    const cat = (jsonLdFor(seoFor("/servicios")!, { products: [...SITE_FIXTURE.products, vip, { ...vip, sku: "off", active: false }], settings: null })["@graph"] as any[]).find((n) => n["@type"] === "OfferCatalog");
    expect(cat.itemListElement.map((s: any) => [s.name, s.offers.price])).toEqual([
      ["Auditoría Financiera", "297.00"],
      ["Plan de Construcción de Riqueza", "597.00"],
      ["Coaching VIP", "1997.00"],
    ]);
    expect(cat.itemListElement[2].offers.priceSpecification.unitCode).toBe("MON");
  });

  it("business contact data appears only when configured", () => {
    const biz = graph("/").find((n) => n["@id"] === `${SITE_URL}/#negocio`);
    expect(biz).toMatchObject({ telephone: "+5215512345678", email: "hola@example.com", currenciesAccepted: "MXN" });
  });

  it("home lists only real, permitted testimonials as reviews", () => {
    const t = (over = {}) => ({ id: 1, first_name: "Lucía", city: null, quote: "Por fin ahorro", photo_url: null, permission_confirmed: true, published: true, sort_order: 0, ...over });
    const g = (ts: any[]) => (jsonLdFor(seoFor("/")!, { ...data, testimonials: ts })["@graph"] as any[]).find((n) => n["@type"] === "ItemList");
    expect(g([t(), t({ id: 2, permission_confirmed: false })]).itemListElement).toHaveLength(1);
    expect(g([])).toBeUndefined();
  });
});

describe("prerendered HTML (what crawlers and link previews read)", () => {
  it.each(SEO_PAGES.map((p) => [p.path]))("%s renders real, visible content with crawlable links", (path) => {
    const html = ssr(path, data);
    expect(html.length).toBeGreaterThan(3000);
    expect(html.match(/<h1[\s>]/g)?.length, "exactly one h1").toBe(1);
    expect(html).not.toMatch(/opacity:\s*0[;"]/); // nothing hidden behind scroll animations
    expect(html).toContain('href="/aviso-de-privacidad"');
    expect(html).toContain('href="/libro"');
  });
  it("prices and key copy are in the HTML itself", () => {
    expect(ssr("/libro", data)).toContain("$29 MXN");
    expect(ssr("/servicios", data)).toContain("$597 MXN");
    expect(ssr("/", data)).toContain("SIN ARRIESGAR TU PATRIMONIO");
    expect(ssr("/", data)).not.toContain("Mentora de Dinero");
  });
  it("every image has alt text (decorative ones explicitly empty)", () => {
    for (const p of SEO_PAGES) for (const img of ssr(p.path, data).match(/<img [^>]*>/g) ?? []) expect(img, p.path).toMatch(/ alt="/);
  });
  it("unknown routes render the 404 page", () => {
    expect(ssr("/__nope__", data)).toContain("Esta página no existe");
  });
});

describe("server-rendered blog (API) matches the client", () => {
  const post: BlogPostDto = { id: 1, slug: "ahorro-101", title: 'Ahorra "ya" & <bien>', excerpt: "Empieza hoy", body_md: "", body_html: "<p>x</p>", category: "ahorro", cover_url: null, cover_alt: null, cover: null, cta: "libro", status: "published", published_at: "2030-01-01T12:00:00.000Z", scheduled_at: null, updated_at: "2030-01-02T00:00:00.000Z", seo_title: null, seo_description: null, focus_keyword: null, tags: [{ slug: "ahorro", name: "Ahorro" }], word_count: 900, reading_minutes: 5, toc: [] };

  it("article SEO has ONE source (the API sends it to the app): BlogPosting + 4-level breadcrumb, SEO overrides win", () => {
    const g = (blogPostJsonLd(post) as any)["@graph"];
    expect(g[0]).toMatchObject({ "@type": "BlogPosting", wordCount: 900, timeRequired: "PT5M", keywords: "Ahorro", articleSection: BLOG_CATEGORY_LABELS.ahorro });
    expect(g[1].itemListElement.map((i: any) => i.name)).toEqual(["Inicio", "Blog", "Ahorro", post.title]);
    const seo = blogPostSeo({ ...post, seo_title: "Cómo ahorrar", seo_description: "Guía práctica" });
    expect(seo).toMatchObject({ title: "Cómo ahorrar · Silvia Mercado", description: "Guía práctica" });
    expect(blogPostSeo(post).description).toBe("Empieza hoy");
  });
  it("same canonical / OG / Twitter values", () => {
    const html = seoHeadHtml({ title: `${post.title} · Silvia Mercado`, description: post.excerpt, path: `/blog/${post.slug}`, ogType: "article", published: post.published_at, modified: post.updated_at, jsonLd: blogPostJsonLd(post) });
    expect(html).toContain(`<link rel="canonical" href="${SITE_URL}/blog/ahorro-101" data-seo />`);
    expect(html).toContain('<meta property="og:type" content="article" data-seo />');
    expect(html).toContain('<meta property="article:published_time" content="2030-01-01T12:00:00.000Z" data-seo />');
    expect(html).toContain("Ahorra &quot;ya&quot; &amp; &lt;bien&gt;");
  });
  it.each(["", "# h1", "## T\n\n**b** *i* [x](https://e.com) [y](/libro) [z](javascript:1)\n\n- a\n- b\n\n1. c\n\n> q\n\n---", "<script>alert(1)</script>", "uno\r\ndos"])("markdown parity: %j", (md) => {
    expect(renderMarkdownServer(md)).toBe(renderMarkdown(md));
  });
  it("API sitemap lists exactly the registry pages with the same priority, frequency and image", () => {
    expect(SEO_SITEMAP.map(([p, prio, freq, img]) => [p, prio, freq, img])).toEqual(SEO_PAGES.map((p) => [p.path, p.priority, p.changefreq, p.image]));
  });
});

describe("vercel.json routing", () => {
  const routes = (vercel as any).routes as Array<{ src: string; dest?: string; status?: number; headers?: Record<string, string>; has?: unknown; continue?: boolean }>;
  /** First non-"continue" route that matches, like Vercel does. */
  const route = (path: string) => routes.find((r) => !r.continue && !r.has && new RegExp(`^${r.src}$`).test(path));

  it("every page goes to the function (one place for the lock + caching), which maps it to its prerendered file", () => {
    for (const p of [...SEO_PAGES.map((x) => x.path), "/cuenta", "/admin/blog/3", "/libro/comprar", "/no-existe"]) expect(route(p)!.dest, p).toBe("/api/index.ts");
    for (const p of SEO_PAGES) {
      if (p.path === "/blog") continue; // server-rendered by its own route
      expect(pageFileFor(p.path)).toMatchObject({ name: p.path === "/" ? "index.html" : `${p.path.slice(1)}/index.html`, status: 200, noindex: false });
    }
  });
  it.each(["/cuenta", "/cuenta/pedidos", "/admin", "/admin/blog/3", "/entrar", "/libro/comprar", "/gracias/compra", "/reserva/abc", "/confirmacion"])("%s → app shell with noindex", (path) => {
    expect(pageFileFor(path)).toMatchObject({ name: "app.html", noindex: true });
    expect(pageFileFor(path).cache).toContain("no-store");
  });
  it("blog posts and the sitemap go to the API", () => {
    expect(route("/blog/ahorro-101")!.dest).toBe("/api/index.ts");
    expect(route("/sitemap.xml")!.dest).toBe("/api/index.ts");
    expect(route("/robots.txt")!.dest).toBe("/$1");
  });
  it("old English URLs are permanent redirects; trailing slashes normalized", () => {
    expect(route("/about")).toMatchObject({ status: 301, headers: { Location: "/sobre-mi" } });
    expect(route("/contact/")).toMatchObject({ status: 301, headers: { Location: "/contacto" } });
    expect(route("/libro/")).toMatchObject({ status: 308, headers: { Location: "/$1" } });
  });
  it("unknown paths are a real 404, not a soft 200", () => {
    for (const p of ["/no-existe", "/libro/otra-cosa", "/../etc/passwd", "/cuentas"]) expect(pageFileFor(p), p).toMatchObject({ name: "404.html", status: 404, noindex: true });
  });
  it("www redirects to the canonical apex; HSTS everywhere", () => {
    expect(routes[0]).toMatchObject({ has: [{ type: "host", value: "www.silviamercadofinanzas.com" }], status: 308 });
    expect(routes.find((r) => r.continue && r.src === "/(.*)")!.headers!["Strict-Transport-Security"]).toContain("max-age=63072000");
  });
  it("the API function bundles every prerendered HTML file", () => {
    expect((vercel as any).functions["api/index.ts"].includeFiles).toBe("dist/**/*.html");
  });
});
