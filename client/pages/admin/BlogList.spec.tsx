import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { BlogPostSummary } from "@shared/api";
import { renderApp } from "@/test/render";
import { adminSignedIn, gridPage, mockApi } from "@/test/mockApi";
import AdminBlog from "./Blog";

const row = (over: Partial<BlogPostSummary>): BlogPostSummary => ({ id: 1, slug: "a", title: "Ahorro 101", excerpt: "", category: "ahorro", cover_url: null, cover_alt: null, cover: null, cta: "libro", status: "published", published_at: "2030-01-02T12:00:00Z", scheduled_at: null, updated_at: "2030-01-03T12:00:00Z", seo_title: null, seo_description: null, focus_keyword: null, tags: [], word_count: 0, reading_minutes: 1, ...over });

describe("Admin blog list", () => {
  it("table: title links to the editor, category, status (incl. scheduled), dates; status filter goes to the server", async () => {
    const { calls } = mockApi({ "GET /admin/blog": () => ({ data: gridPage([row({}), row({ id: 2, title: "Pronto", status: "scheduled", published_at: null })], "posts") }) });
    renderApp(<AdminBlog />, { url: "/admin/blog", path: "/admin/blog", state: adminSignedIn() as any });
    expect(await screen.findByRole("link", { name: "Ahorro 101" })).toHaveAttribute("href", "/admin/blog/1");
    const rows = screen.getAllByRole("row");
    expect(within(rows[1]).getByText("Publicado")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Programado")).toBeInTheDocument();
    expect(within(rows[2]).getByText("—")).toBeInTheDocument(); // not published yet
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "scheduled");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "scheduled" }));
    expect(screen.getByRole("link", { name: /Nuevo artículo/ })).toHaveAttribute("href", "/admin/blog/nuevo");
  });
});
