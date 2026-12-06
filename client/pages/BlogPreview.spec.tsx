import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import type { BlogPost } from "@shared/api";
import { renderApp } from "@/test/render";
import { SITE, mockApi } from "@/test/mockApi";
import BlogPreview from "./BlogPreview";

const post: BlogPost = {
  id: 0, slug: "borrador", title: "Mi borrador", excerpt: "Resumen", body_md: "", category: "ahorro", cover_url: null, cover_alt: null, cover: null, cta: "libro", status: "draft",
  published_at: "2030-01-01T00:00:00Z", scheduled_at: null, updated_at: "2030-01-01T00:00:00Z", seo_title: null, seo_description: null, focus_keyword: null, tags: [], word_count: 10, reading_minutes: 1, toc: [],
  body_html: '<p>Texto</p><aside class="product-card" data-sku="book-digital"></aside><aside class="product-card" data-sku="newsletter"></aside><aside class="product-card" data-sku="ya-no-existe"></aside>',
};
const seo = { title: "Mi borrador · Silvia Mercado", description: "Resumen", image: null, image_alt: "Mi borrador", json_ld: {} };

describe("Blog preview (private link)", () => {
  it("renders the real article with a 'not published' banner and live product / newsletter cards", async () => {
    const { calls } = mockApi({ "GET /public/blog-preview/:token": () => ({ data: { post, related: [], seo, expires_at: "2030-01-08T00:00:00Z" } }), "GET /public/site": () => ({ data: SITE }) });
    renderApp(<BlogPreview />, { url: "/vista-previa/5.abc", path: "/vista-previa/:token" });
    expect(await screen.findByText("Vista previa · aún no publicado")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Mi borrador" })).toBeInTheDocument();
    expect(calls[0].url).toBe("/public/blog-preview/5.abc");
    // Product card: live name + price + buy link; newsletter card: the sign-up form; unknown SKU: nothing.
    const buy = await screen.findByRole("link", { name: "Comprar" });
    expect(buy).toHaveAttribute("href", "/libro/comprar?sku=book-digital");
    expect(document.querySelectorAll("aside.product-card")[1].querySelector("form")).not.toBeNull();
    expect(document.querySelectorAll("aside.product-card")[2].childElementCount).toBe(0);
  });

  it("expired and unknown links explain themselves", async () => {
    mockApi({ "GET /public/blog-preview/:token": () => ({ status: 410, data: { error: "errors.previewExpired" } }) });
    const v = renderApp(<BlogPreview />, { url: "/vista-previa/5.abc", path: "/vista-previa/:token" });
    expect(await screen.findByText("Esta vista previa ya venció")).toBeInTheDocument();
    v.unmount();
    mockApi({ "GET /public/blog-preview/:token": () => ({ status: 404, data: { error: "errors.notFound" } }) });
    renderApp(<BlogPreview />, { url: "/vista-previa/x", path: "/vista-previa/:token" });
    expect(await screen.findByText("Esta vista previa no existe")).toBeInTheDocument();
  });
});
