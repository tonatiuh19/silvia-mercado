import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi, siteState } from "@/test/mockApi";
import SiteLayout from "./SiteLayout";
import { Testimonials } from "./Testimonials";

describe("SiteLayout (groundwork mobile pattern)", () => {
  it("bottom tab bar + 'Más' opens the sheet with the rest of the links", async () => {
    mockApi({});
    renderApp(<SiteLayout />, { state: siteState() as any });
    const tabbar = screen.getByRole("navigation", { name: "Navegación rápida" });
    expect(tabbar).toHaveTextContent("Inicio");
    expect(tabbar).toHaveTextContent("Agendar");
    const more = screen.getByRole("button", { name: "Más" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("complementary", { name: "Menú" })).toHaveClass("is-open");
    await userEvent.keyboard("{Escape}");
    expect(more).toHaveAttribute("aria-expanded", "false");
  });

  it("WhatsApp button only when a number is configured", () => {
    mockApi({});
    const { unmount } = renderApp(<SiteLayout />, { state: siteState() as any });
    expect(screen.queryByLabelText("Escríbeme por WhatsApp")).not.toBeInTheDocument();
    unmount();
    renderApp(<SiteLayout />, { state: siteState({ settings: { ...siteState().site.data.settings, whatsapp_number: "5215512345678" } }) as any });
    expect(screen.getByLabelText("Escríbeme por WhatsApp")).toHaveAttribute("href", expect.stringContaining("https://wa.me/5215512345678"));
  });

  it("footer shows the current year and the disclaimer", () => {
    mockApi({});
    renderApp(<SiteLayout />, { state: siteState() as any });
    expect(screen.getByText(`© ${new Date().getFullYear()} Silvia Mercado. Todos los derechos reservados.`)).toBeInTheDocument();
    expect(screen.getByText(/no constituye una recomendación de inversión/)).toBeInTheDocument();
  });

  it("fetches site data when it isn't loaded", () => {
    const { calls } = mockApi({ "GET /public/site": () => ({ data: siteState().site.data }) });
    renderApp(<SiteLayout />);
    expect(calls.some((c) => c.url === "/public/site")).toBe(true);
  });
});

describe("Testimonials", () => {
  it("renders nothing without real testimonials", () => {
    const { container } = renderApp(<Testimonials />, { state: siteState() as any });
    expect(container).toBeEmptyDOMElement();
  });
  it("renders published testimonials", () => {
    renderApp(<Testimonials />, { state: siteState({ testimonials: [{ id: 1, first_name: "Lucía", city: "Puebla", quote: "Por fin tengo un plan de ahorro", photo_url: null, permission_confirmed: true, published: true, sort_order: 0 }] }) as any });
    expect(screen.getByText("Por fin tengo un plan de ahorro")).toBeInTheDocument();
    expect(screen.getByText("Puebla")).toBeInTheDocument();
  });
});
