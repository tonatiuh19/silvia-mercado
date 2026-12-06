import type { ReactElement } from "react";
import { describe, expect, it } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import "@/i18n";
import { renderApp } from "@/test/render";
import { SETTINGS, adminSignedIn, mockApi, order, signedIn, gridPage } from "@/test/mockApi";
import { ListSkeleton, PortalShellSkeleton, SkeletonRegion, Sk } from "./Skeleton";
import CuentaPedidos from "@/pages/cuenta/Pedidos";
import CuentaSesiones from "@/pages/cuenta/Sesiones";
import CuentaResumen from "@/pages/cuenta/Resumen";
import AdminCitas from "@/pages/admin/Citas";
import AdminContactos from "@/pages/admin/Contactos";
import AdminBlog from "@/pages/admin/Blog";
import AdminTestimonios from "@/pages/admin/Testimonios";
import AdminCupones from "@/pages/admin/Cupones";
import AdminMensajes from "@/pages/admin/Mensajes";
import AdminPrecios from "@/pages/admin/Precios";
import AdminAjustes from "@/pages/admin/Ajustes";
import AdminDisponibilidad from "@/pages/admin/Disponibilidad";
import AdminDashboard from "@/pages/admin/Dashboard";
import AdminPedidoDetalle from "@/pages/admin/PedidoDetalle";

/** A response we release by hand, so the page can be inspected while it's still loading. */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}
const skeleton = () => screen.queryAllByTestId("skeleton")[0] ?? null;

describe("Skeleton primitives", () => {
  it("region announces loading to screen readers, blocks are hidden from them", () => {
    render(
      <SkeletonRegion label="Buscando tu sesión…">
        <Sk className="h-4" />
      </SkeletonRegion>,
    );
    const region = screen.getByRole("status");
    expect(region).toHaveAttribute("aria-busy", "true");
    expect(region).toHaveTextContent("Buscando tu sesión…");
    expect(region.querySelector(".sk")).toHaveAttribute("aria-hidden");
    expect(region).toHaveClass("sk-region"); // 150 ms delay + fade (CSS)
  });
  it("default label is the generic 'Cargando…'", () => {
    render(<ListSkeleton rows={2} actions={1} />);
    expect(screen.getByRole("status")).toHaveTextContent("Cargando…");
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
  });
  it("portal shell skeleton keeps the real shell's layout classes (no jump when it swaps in)", () => {
    const { container } = render(<PortalShellSkeleton actor="admin" />);
    expect(container.firstChild).toHaveClass("portal-shell", "portal-shell--admin");
    expect(container.querySelector(".portal-main")).toBeTruthy();
  });
});

type Case = [name: string, ui: ReactElement, route: string, empty: string, data: unknown, state?: object];
const ADMIN_LISTS: Case[] = [
  ["Citas", <AdminCitas />, "GET /admin/bookings", "Aún no hay citas", gridPage([], "bookings")],
  ["Contactos", <AdminContactos />, "GET /admin/leads", "Aún no hay contactos.", gridPage([], "leads")],
  ["Blog", <AdminBlog />, "GET /admin/blog", "", gridPage([], "posts")],
  ["Testimonios", <AdminTestimonios />, "GET /admin/testimonials", "", gridPage([], "testimonials")],
  ["Cupones", <AdminCupones />, "GET /admin/coupons", "", gridPage([], "coupons")],
  ["Mensajes", <AdminMensajes />, "GET /admin/messages", "", gridPage([], "contact")],
];

describe("admin lists: skeleton first, never a flash of 'empty'", () => {
  it.each(ADMIN_LISTS)("%s", async (_n, ui, route, _empty, data) => {
    const d = deferred<{ data: unknown }>();
    mockApi({ [route]: () => d.promise, "GET /admin/products": () => ({ data: { products: [] } }) });
    const { container } = renderApp(ui, { state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    const emptyBefore = container.textContent;
    await act(async () => d.resolve({ data }));
    await waitFor(() => expect(skeleton()).toBeNull());
    // The "empty" copy only appears once the API has answered.
    expect(emptyBefore).not.toMatch(/Aún no hay|No hay/);
  });
});

describe("customer account", () => {
  it.each([
    ["Pedidos", <CuentaPedidos />, "GET /me/orders", { orders: [] }],
    ["Sesiones", <CuentaSesiones />, "GET /me/bookings", { bookings: [] }],
  ] as const)("%s: skeleton, then the list or empty state", async (_n, ui, route, data) => {
    const d = deferred<{ data: unknown }>();
    mockApi({ [route]: () => d.promise });
    renderApp(ui, { state: signedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText(/Aún no tienes/)).toBeNull();
    await act(async () => d.resolve({ data }));
    await waitFor(() => expect(skeleton()).toBeNull());
  });

  it("Resumen: no '(0)' counters while orders and sessions load", async () => {
    const o = deferred<{ data: unknown }>();
    mockApi({ "GET /me/orders": () => o.promise, "GET /me/bookings": () => ({ data: gridPage([], "bookings") }) });
    renderApp(<CuentaResumen />, { state: signedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    expect(screen.queryByText(/\(0\)/)).toBeNull();
    await act(async () => o.resolve({ data: gridPage([order()], "orders") }));
    expect(await screen.findByText(/\(1\)/)).toBeInTheDocument();
    expect(skeleton()).toBeNull();
  });
});

describe("admin forms never render editable-but-empty", () => {
  it("Ajustes: no inputs until settings arrive (a quick Save can't blank them)", async () => {
    const d = deferred<{ data: unknown }>();
    mockApi({ "GET /admin/settings": () => d.promise });
    const { container } = renderApp(<AdminAjustes />, { state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    expect(container.querySelectorAll("input, textarea, button[type=submit]")).toHaveLength(0);
    await act(async () => d.resolve({ data: { settings: { ...SETTINGS, contact_email: "hola@example.com" } } }));
    expect(await screen.findByDisplayValue("hola@example.com")).toBeInTheDocument();
  });

  it("Disponibilidad: weekly hours aren't editable until loaded", async () => {
    const d = deferred<{ data: unknown }>();
    mockApi({ "GET /admin/availability": () => d.promise });
    const { container } = renderApp(<AdminDisponibilidad />, { state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    expect(container.querySelectorAll("input, select, button")).toHaveLength(0);
    await act(async () => d.resolve({ data: { rules: [{ weekday: 1, start_time: "09:00", end_time: "14:00" }], blocks: [] } }));
    await waitFor(() => expect(skeleton()).toBeNull());
    expect(screen.getByDisplayValue("09:00")).toBeInTheDocument();
  });

  it("Precios: product editors only after the catalog loads", async () => {
    const d = deferred<{ data: unknown }>();
    mockApi({ "GET /admin/products": () => d.promise });
    const { container } = renderApp(<AdminPrecios />, { state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    expect(container.querySelectorAll("input")).toHaveLength(0);
    await act(async () => d.resolve({ data: { products: [] } }));
    await waitFor(() => expect(skeleton()).toBeNull());
  });

  it("Dashboard: stat tiles skeleton until stats arrive", async () => {
    const d = deferred<{ data: unknown }>();
    mockApi({ "GET /admin/stats": () => d.promise });
    renderApp(<AdminDashboard />, { state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    await act(async () => d.resolve({ data: { stats: { revenue_month_cents: 0, orders_month: 0, orders_to_ship: 0, invoices_pending: 0, bookings_upcoming: 0, leads_month: 0, messages_new: 0, subscribers: 0 } } }));
    await waitFor(() => expect(skeleton()).toBeNull());
  });
});

describe("detail pages", () => {
  it("PedidoDetalle: skeleton while loading, a clear error (not an endless shimmer) when the order doesn't exist", async () => {
    const d = deferred<{ status: number; data: unknown }>();
    mockApi({ "GET /admin/orders/:id": () => d.promise });
    renderApp(<AdminPedidoDetalle />, { url: "/admin/pedidos/404", path: "/admin/pedidos/:id", state: adminSignedIn() as any });
    expect(skeleton()).toBeInTheDocument();
    await act(async () => d.resolve({ status: 404, data: { error: "errors.notFound" } }));
    await waitFor(() => expect(skeleton()).toBeNull());
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Todos los pedidos/ })).toHaveAttribute("href", "/admin/pedidos");
  });
});
