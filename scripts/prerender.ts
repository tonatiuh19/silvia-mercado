/**
 * Build step (after `vite build` + the SSR build of client/entry-server.tsx):
 *  - dist/<public page>/index.html  real HTML + per-page <head> (title, description, canonical, hreflang, OG/Twitter, JSON-LD)
 *  - dist/app.html                  SPA shell for account / admin / checkout routes (noindex)
 *  - dist/404.html                  real "not found" page (vercel.json serves it with HTTP 404)
 *  - dist/proximamente.html        "Próximamente" teaser (COMING_SOON=true; the API serves it with 503)
 *  - dist/shell.html                untouched template for the API's server-rendered blog pages
 * Prices, testimonials and contact data come from TiDB at build time (structured data must match what's sold).
 * No DB → the build fails, unless SEO_ALLOW_NO_DB=1 (then catalog-dependent JSON-LD is omitted, never invented).
 */
import "dotenv/config";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import type { Product, PublicSettings, Testimonial } from "../shared/api";

const DIST = path.resolve("dist");
const SSR = path.resolve("dist-ssr/entry-server.js");
const mod = (await import(pathToFileURL(SSR).href)) as typeof import("../client/entry-server");

async function loadData(): Promise<{ products: Product[]; settings: Partial<PublicSettings> | null; testimonials: Testimonial[] }> {
  try {
    if (!process.env.DB_HOST) throw new Error("DB_HOST not set");
    const { createPool, createSqlRepo } = await import("../api/index");
    const pool = createPool();
    try {
      const repo = createSqlRepo(pool);
      const [products, testimonials, s] = await Promise.all([repo.listProducts(), repo.listTestimonials(true), repo.getSettings()]);
      const pick = (k: keyof PublicSettings) => String(s[k] ?? "");
      return {
        products: products.filter((p) => p.active),
        testimonials,
        settings: { whatsapp_number: pick("whatsapp_number").replace(/\D/g, ""), contact_email: pick("contact_email"), social_instagram: pick("social_instagram"), social_facebook: pick("social_facebook"), social_linkedin: pick("social_linkedin"), social_youtube: pick("social_youtube"), social_tiktok: pick("social_tiktok") },
      };
    } finally {
      await pool.end();
    }
  } catch (e) {
    if (process.env.SEO_ALLOW_NO_DB === "1") {
      console.warn(`⚠️  Prerender without catalog data (${(e as Error).message}): prices omitted from structured data.`);
      return { products: [], settings: null, testimonials: [] };
    }
    throw new Error(`Prerender needs the database for prices / structured data: ${(e as Error).message}. Set the DB_* env vars for the build (or SEO_ALLOW_NO_DB=1 locally).`);
  }
}

const template = readFileSync(path.join(DIST, "index.html"), "utf8");
if (!template.includes("<!--seo:start-->") || !template.includes("<!--seo:end-->") || !template.includes("<!--app-html-->")) throw new Error("index.html is missing the SEO/app markers");

const HERO_PRELOAD = `<link rel="preload" as="image" href="/images/silvia/silvia-hero-640.webp" imagesrcset="/images/silvia/silvia-hero-640.webp 640w, /images/silvia/silvia-hero-1200.webp 1200w" imagesizes="(min-width: 1024px) 384px, 80vw" fetchpriority="high" />`;
const fill = (head: string, html: string) => template.replace(/<!--seo:start-->[\s\S]*?<!--seo:end-->/, head).replace("<!--app-html-->", html);
const write = (rel: string, content: string) => {
  const file = path.join(DIST, rel);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, content);
};

const data = await loadData();

// 1) Raw template for the API (blog pages) + app shell for private routes (never indexed).
write("shell.html", template);
write("app.html", fill(mod.headHtml(null, data), ""));

// 2) Public pages.
for (const page of mod.SEO_PAGES) {
  const html = mod.render(page.path, data);
  if (html.length < 2000 || !/<h1[\s>]/.test(html)) throw new Error(`prerender produced too little for ${page.path} (${html.length} chars)`);
  const head = mod.headHtml(page, data) + (page.path === "/" ? `\n    ${HERO_PRELOAD}` : "");
  write(page.path === "/" ? "index.html" : `${page.path.slice(1)}/index.html`, fill(head, html));
}

// 3) Real 404 (served with status 404 by vercel.json).
write("404.html", fill(mod.headHtml(null, data).replace(/<title data-seo>[^<]*<\/title>/, "<title data-seo>Página no encontrada · Silvia Mercado</title>"), mod.render("/__no-existe__", data)));

// 4) "Próximamente" teaser (static, no data).
const teaser = mod.renderComingSoon();
if (!teaser.includes("Próximamente")) throw new Error("prerender: coming-soon page is empty");
write("proximamente.html", fill(mod.comingSoonHead(), teaser));

rmSync(path.resolve("dist-ssr"), { recursive: true, force: true });
console.log(`✅ Prerendered ${mod.SEO_PAGES.length} public pages (+ app shell, 404, blog shell, próximamente) with ${data.products.length} products in structured data`);
