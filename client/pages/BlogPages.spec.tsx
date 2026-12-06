import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import type { BlogPost as Post, BlogPostSummary } from "@shared/api";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import Blog from "./Blog";
import BlogPost from "./BlogPost";

const summary = (over: Partial<BlogPostSummary> = {}): BlogPostSummary => ({ id: 1, slug: "ahorro-101", title: "Ahorro 101", excerpt: "Empieza hoy", category: "ahorro", cover_url: null, cover_alt: null, cover: null, cta: "consulta", status: "published", published_at: "2030-01-01T12:00:00Z", scheduled_at: null, updated_at: "2030-01-02T00:00:00Z", seo_title: null, seo_description: null, focus_keyword: null, tags: [{ slug: "ahorro", name: "Ahorro" }], word_count: 900, reading_minutes: 5, ...over });
const post = (over: Partial<Post> = {}): Post => ({
  ...summary(),
  body_md: "",
  body_html: '<h2 id="paso-1">Paso 1</h2><p><strong>Ahorra</strong> <a href="/libro">el libro</a></p><h2 id="paso-2">Paso 2</h2><p>x</p><h3 id="detalle">Detalle</h3><figure><img src="https://blob.test/a-w1200.webp" alt="Libreta" /><figcaption>Mi método</figcaption></figure>',
  toc: [{ id: "paso-1", text: "Paso 1", level: 2 }, { id: "paso-2", text: "Paso 2", level: 2 }, { id: "detalle", text: "Detalle", level: 3 }],
  ...over,
});
const page = (posts: BlogPostSummary[], total = posts.length, tags = [{ slug: "ahorro", name: "Ahorro", count: 3 }]) => ({ data: { posts, total, page: 1, page_size: 12, tags } });

describe("Blog list", () => {
  it("cards show category, reading time and link; categories, search and pages go through the URL + API", async () => {
    const { calls } = mockApi({ "GET /public/blog": (_b, c) => (c.params?.category === "deudas" ? page([], 0) : page([summary(), summary({ id: 2, slug: "b", title: "Inversión 101" })], 30)) });
    renderApp(<Blog />, { url: "/blog", path: "/blog" });
    expect(await screen.findByRole("link", { name: /Ahorro 101/ })).toHaveAttribute("href", "/blog/ahorro-101");
    expect(screen.getAllByText("5 min de lectura")).toHaveLength(2);
    expect(screen.getByText("Página 1 de 3")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Anteriores/ }));
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ page: "2" }));
    await userEvent.type(screen.getByPlaceholderText("Buscar artículos…"), "fondo");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ q: "fondo" }), { timeout: 2000 }); // search resets the page
    await userEvent.click(screen.getByRole("button", { name: "Deudas" }));
    expect(await screen.findByText("No encontramos artículos con esa búsqueda.")).toBeInTheDocument();
    expect(calls.at(-1)!.params).toEqual({ category: "deudas", q: "fondo" });
  });

  it("popular tags link to their tag pages; a tag page filters by that tag", async () => {
    const { calls } = mockApi({ "GET /public/blog": () => page([summary()]) });
    const v = renderApp(<Blog />, { url: "/blog", path: "/blog" });
    expect(await screen.findByRole("link", { name: "#Ahorro" })).toHaveAttribute("href", "/blog/tema/ahorro");
    v.unmount();
    renderApp(<Blog />, { url: "/blog/tema/ahorro", path: "/blog/tema/:tag" });
    expect(await screen.findByRole("heading", { level: 1, name: "Ahorro" })).toBeInTheDocument();
    expect(calls.at(-1)!.params).toEqual({ tag: "ahorro" });
  });

  it("clearing the search box clears the search", async () => {
    const { calls } = mockApi({ "GET /public/blog": () => page([summary()]) });
    renderApp(<Blog />, { url: "/blog?q=fondo", path: "/blog" });
    await screen.findByRole("link", { name: /Ahorro 101/ });
    expect(calls[0].params).toEqual({ q: "fondo" });
    await userEvent.click(screen.getByRole("button", { name: "Borrar búsqueda" }));
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({}), { timeout: 2000 });
  });

  it("no posts at all → newsletter invitation", async () => {
    mockApi({ "GET /public/blog": () => page([], 0, []) });
    renderApp(<Blog />, { url: "/blog", path: "/blog" });
    expect(await screen.findByText(/Estamos preparando los primeros artículos/)).toBeInTheDocument();
  });
});

describe("Blog post", () => {
  const seo = { title: "Ahorro 101 · Silvia Mercado", description: "Empieza hoy", image: null, image_alt: "Ahorro 101", json_ld: { "@context": "https://schema.org" } };

  it("renders the article: meta line, TOC, figure, tags, share, author, CTA and related", async () => {
    mockApi({ "GET /public/blog/:slug": () => ({ data: { post: post(), related: [summary({ id: 9, slug: "otro", title: "Otro artículo" })], seo } }) });
    renderApp(<BlogPost />, { url: "/blog/ahorro-101", path: "/blog/:slug" });
    expect(await screen.findByRole("heading", { level: 1, name: "Ahorro 101" })).toBeInTheDocument();
    expect(screen.getByText("5 min de lectura")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: "Paso 1" })).toHaveAttribute("id", "paso-1");
    expect(screen.getAllByRole("link", { name: "Paso 2" })[0]).toHaveAttribute("href", "#paso-2");
    expect(screen.getByText("Mi método")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "#Ahorro" })).toHaveAttribute("href", "/blog/tema/ahorro");
    expect(screen.getByRole("link", { name: "Compartir en WhatsApp" })).toHaveAttribute("href", expect.stringContaining("wa.me/?text="));
    expect(screen.getByRole("link", { name: /Conoce a Silvia/ })).toHaveAttribute("href", "/sobre-mi");
    expect(screen.getByRole("link", { name: /Otro artículo/ })).toHaveAttribute("href", "/blog/otro");
    expect(screen.getByRole("progressbar", { name: "Progreso de lectura" })).toBeInTheDocument();
  });

  it("phones: the table of contents is a collapsible card", async () => {
    mockApi({ "GET /public/blog/:slug": () => ({ data: { post: post(), related: [], seo } }) });
    renderApp(<BlogPost />, { url: "/blog/ahorro-101", path: "/blog/:slug" });
    const toggle = await screen.findByRole("button", { name: /En este artículo/ });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
  });

  it("copy link puts the canonical URL on the clipboard", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    mockApi({ "GET /public/blog/:slug": () => ({ data: { post: post(), related: [], seo } }) });
    renderApp(<BlogPost />, { url: "/blog/ahorro-101", path: "/blog/:slug" });
    await userEvent.click(await screen.findByRole("button", { name: /Copiar enlace/ }));
    expect(writeText).toHaveBeenCalledWith("https://silviamercadofinanzas.com/blog/ahorro-101");
    expect(await screen.findByText("¡Copiado!")).toBeInTheDocument();
  });

  it("phones: the native share sheet gets title, summary and the canonical URL", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    mockApi({ "GET /public/blog/:slug": () => ({ data: { post: post(), related: [], seo } }) });
    renderApp(<BlogPost />, { url: "/blog/ahorro-101", path: "/blog/:slug" });
    await userEvent.click(await screen.findByRole("button", { name: /^Compartir$/ }));
    expect(share).toHaveBeenCalledWith({ title: "Ahorro 101", text: "Empieza hoy", url: "https://silviamercadofinanzas.com/blog/ahorro-101" });
    delete (navigator as any).share;
  });

  it("a renamed post replaces the URL with its new slug", async () => {
    mockApi({
      "GET /public/blog/viejo": () => ({ data: { redirect: "nuevo" } }),
      "GET /public/blog/nuevo": () => ({ data: { post: post({ slug: "nuevo", title: "Nuevo título" }), related: [], seo } }),
    });
    renderApp(<BlogPost />, { url: "/blog/viejo", path: "/blog/:slug" });
    expect(await screen.findByRole("heading", { level: 1, name: "Nuevo título" })).toBeInTheDocument();
  });

  it("missing post → friendly not-found", async () => {
    mockApi({ "GET /public/blog/:slug": () => ({ status: 404, data: { error: "errors.notFound" } }) });
    renderApp(<BlogPost />, { url: "/blog/nada", path: "/blog/:slug", extraRoutes: <Route path="/blog" element={<p>lista</p>} /> });
    expect(await screen.findByText("No encontramos este artículo")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).toBeNull();
  });
});
