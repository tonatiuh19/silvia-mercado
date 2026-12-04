import { describe, expect, it } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import Blog from "./Blog";
import BlogPost from "./BlogPost";

const summary = { id: 1, slug: "ahorro-101", title: "Ahorro 101", excerpt: "Empieza hoy", category: "ahorro", cover_url: null, cta: "consulta", status: "published", published_at: "2030-01-01T12:00:00Z", updated_at: "2030-01-02T00:00:00Z" };

describe("Blog", () => {
  it("lists posts and filters by category through the URL", async () => {
    const { calls } = mockApi({ "GET /public/blog": (_b, c) => ({ data: { posts: c.params?.category === "deudas" ? [] : [summary] } }) });
    renderApp(<Blog />, { url: "/blog", path: "/blog" });
    expect(await screen.findByRole("link", { name: /Ahorro 101/ })).toHaveAttribute("href", "/blog/ahorro-101");
    await userEvent.click(screen.getByRole("button", { name: "Deudas" }));
    expect(await screen.findByText("Estamos preparando los primeros artículos")).toBeInTheDocument();
    expect(calls.at(-1)!.params).toEqual({ category: "deudas" });
    expect(screen.getByRole("button", { name: "Deudas" })).toHaveAttribute("aria-pressed", "true");
  });
  it("ignores unknown categories in the URL", async () => {
    const { calls } = mockApi({ "GET /public/blog": () => ({ data: { posts: [] } }) });
    renderApp(<Blog />, { url: "/blog?categoria=cripto", path: "/blog" });
    await screen.findByText("Estamos preparando los primeros artículos");
    expect(calls[0].params).toEqual({});
  });
  it("post: renders safe markdown, date, CTA and newsletter", async () => {
    mockApi({ "GET /public/blog/ahorro-101": () => ({ data: { post: { ...summary, body_md: "## Paso 1\n\n**Ahorra** primero.\n\n<script>alert(1)</script>" } } }) });
    const { container } = renderApp(<BlogPost />, { url: "/blog/ahorro-101", path: "/blog/:slug" });
    expect(await screen.findByRole("heading", { level: 2, name: "Paso 1" })).toBeInTheDocument();
    expect(container.querySelector("script")).toBeNull();
    expect(screen.getByText(/Publicado el/)).toBeInTheDocument();
    const cta = screen.getByRole("heading", { name: "¿Quieres revisarlo con tu caso?" }).closest("aside")!;
    expect(within(cta).getByRole("link")).toHaveAttribute("href", "/agendar");
    expect(screen.getByRole("button", { name: /Suscribirme al boletín/ })).toBeInTheDocument();
  });
});
