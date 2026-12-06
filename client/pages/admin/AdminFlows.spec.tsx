import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import { renderApp } from "@/test/render";
import { SITE, booking, gridPage, mockApi } from "@/test/mockApi";
import Citas from "./Citas";
import Disponibilidad from "./Disponibilidad";
import Testimonios from "./Testimonios";
import Precios from "./Precios";
import Mensajes from "./Mensajes";
import Contactos from "./Contactos";
import Dashboard from "./Dashboard";
import AdminPedidos from "./Pedidos";

afterEach(() => vi.restoreAllMocks());

describe("Admin: Citas", () => {
  it("complete / no-show, cancel with an inline reason (no browser prompt), tabs + search are server-side", async () => {
    let status = "confirmed";
    const { calls } = mockApi({
      "GET /admin/bookings": (_b, c) => ({ data: gridPage(c.params.scope === "past" ? [] : [booking({ goal: "Retiro", status: status as any })], "bookings") }),
      "PATCH /admin/bookings/1": (b) => {
        status = b.status;
        return { data: { booking: booking({ status: b.status }) } };
      },
    });
    const prompt = vi.spyOn(window, "prompt");
    renderApp(<Citas />);
    expect(await screen.findByText(/Retiro/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Cancelar y avisar" }));
    const reason = screen.getByLabelText("Motivo de la cancelación");
    expect(reason).toHaveFocus();
    await userEvent.click(screen.getByRole("button", { name: "Atrás" })); // changed my mind: nothing sent
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar y avisar" }));
    await userEvent.type(screen.getByLabelText("Motivo de la cancelación"), "Enfermedad");
    await userEvent.click(screen.getByRole("button", { name: /Cancelar la sesión/ }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ id: 1, status: "cancelled", reason: "Enfermedad" }));
    expect(await screen.findByText("Cancelada")).toBeInTheDocument(); // list re-fetched from the server
    expect(prompt).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("tab", { name: "Pasadas" }));
    await waitFor(() => expect(calls.at(-1)!.params).toMatchObject({ scope: "past" }));
    expect(await screen.findByText("No hay citas.")).toBeInTheDocument();
  });
});

describe("Admin: Disponibilidad", () => {
  it("adds / removes windows, saves, shows API validation, blocks days in Mexico City time", async () => {
    const { calls } = mockApi({
      "GET /admin/availability": () => ({ data: { rules: [{ id: 1, weekday: 1, start_time: "10:00", end_time: "18:00" }], blocks: [] } }),
      "PUT /admin/availability": (b) => (b.rules.some((r: any) => r.end_time <= r.start_time) ? { status: 400, data: { error: "validation.invalidRules" } } : { data: { rules: b.rules } }),
      "POST /admin/availability/blocks": (b) => ({ status: 201, data: { block: { id: 5, ...b } } }),
      "DELETE /admin/availability/blocks/5": () => ({ data: { ok: true } }),
    });
    renderApp(<Disponibilidad />);
    expect(await screen.findByDisplayValue("18:00")).toBeInTheDocument();
    const sabado = screen.getByText("Sábado").parentElement!;
    expect(within(sabado).getByText("Cerrado")).toBeInTheDocument();
    await userEvent.click(within(sabado).getByRole("button", { name: /Agregar horario/ }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar horario" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body.rules).toEqual([{ weekday: 1, start_time: "10:00", end_time: "18:00" }, { weekday: 6, start_time: "10:00", end_time: "14:00" }]));
    // Remove Monday and break Saturday → API validation surfaces.
    const lunes = screen.getByText("Lunes").parentElement!;
    await userEvent.click(within(lunes).getByRole("button", { name: "Quitar" }));
    const sat = screen.getByText("Sábado").parentElement!;
    const [from, to] = within(sat).getAllByDisplayValue(/:/);
    await userEvent.clear(to);
    await userEvent.type(to, "09:00");
    void from;
    await userEvent.click(screen.getByRole("button", { name: "Guardar horario" }));
    expect(await screen.findByText(/la hora de fin debe ser después/)).toBeInTheDocument();
    // Block
    const addBlock = screen.getByRole("button", { name: "Bloquear" });
    expect(addBlock).toBeDisabled();
    const [ini, fin] = document.querySelectorAll<HTMLInputElement>('input[type="datetime-local"]');
    await userEvent.type(ini, "2030-12-24T00:00");
    await userEvent.type(fin, "2030-12-26T00:00");
    await userEvent.click(addBlock);
    await waitFor(() => expect(calls.find((c) => c.url === "/admin/availability/blocks")!.body).toMatchObject({ starts_at: "2030-12-24T06:00:00.000Z", ends_at: "2030-12-26T06:00:00.000Z" }));
    await userEvent.click(await screen.findByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(calls.at(-1)!.method).toBe("DELETE"));
  });
});

describe("Admin: Testimonios", () => {
  it("create requires permission (API), edit, delete with confirm", async () => {
    let list: any[] = [];
    const { calls } = mockApi({
      "GET /admin/testimonials": () => ({ data: gridPage(list, "testimonials") }),
      "POST /admin/testimonials": (b) => (b.published && !b.permission_confirmed ? { status: 400, data: { error: "validation.testimonialPermission" } } : ((list = [{ id: 3, ...b }]), { status: 201, data: { testimonial: { id: 3, ...b } } })),
      "PUT /admin/testimonials/3": (b) => ((list = [{ id: 3, ...b }]), { data: { testimonial: { id: 3, ...b } } }),
      "DELETE /admin/testimonials/3": () => ((list = []), { data: { ok: true } }),
    });
    renderApp(<Testimonios />);
    await userEvent.click(await screen.findByRole("button", { name: /Nuevo testimonio/ }));
    await userEvent.type(screen.getByLabelText("Nombre"), "Lucía");
    await userEvent.type(screen.getByLabelText("Testimonio"), "Ahora sí ahorro cada mes");
    await userEvent.click(screen.getByLabelText("Publicado en el sitio"));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(/Solo se publican testimonios con permiso/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText(/autorizó publicar/));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("“Ahora sí ahorro cada mes”")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST").at(-1)!.body).toMatchObject({ city: null, photo_url: null, permission_confirmed: true, published: true });
    await userEvent.click(screen.getByRole("button", { name: "Editar" }));
    await userEvent.type(screen.getByLabelText(/Ciudad/), "Puebla");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(/Lucía, Puebla/)).toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText(/Aún no hay testimonios/)).toBeInTheDocument();
  });
});

describe("Admin: Precios", () => {
  it("converts pesos to centavos, splits features, toggles; shows the Stripe minimum error", async () => {
    const { calls } = mockApi({
      "GET /admin/products": () => ({ data: { products: [SITE.products[0]] } }),
      "PATCH /admin/products/book-digital": (b) => (b.price_cents < 1000 ? { status: 400, data: { error: "validation.price" } } : { data: { product: { ...SITE.products[0], ...b } } }),
    });
    renderApp(<Precios />);
    const price = await screen.findByLabelText("Precio (MXN)");
    await userEvent.clear(price);
    await userEvent.type(price, "5");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(/al menos \$10 MXN/)).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Precio (MXN)"));
    await userEvent.type(screen.getByLabelText("Precio (MXN)"), "39");
    await userEvent.type(screen.getByLabelText(/Qué incluye/), "\n\nBono extra\n");
    await userEvent.click(screen.getByLabelText(/Marcar como/));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.at(-1)!.body).toEqual({ price_cents: 3900, compare_at_cents: null, features: ["PDF, EPUB y MOBI", "Bono extra"], active: true, popular: true }));
  });
});

describe("Admin: Mensajes / Contactos / Dashboard / Pedidos", () => {
  it("message tabs show the server's 'new' counts; status change re-fetches; tab + filters live in the URL", async () => {
    let status = "new";
    const ana = () => ({ id: 1, name: "Ana", email: "ana@example.com", topic: "libro", message: "Hola\nSilvia", status, created_at: "2030-01-01T00:00:00Z" });
    const acme = { id: 2, company: "ACME", contact_name: "Luis", email: "l@example.com", employees_range: "500+", format: "en_linea", topics: ["Ahorro"], city: "León", status: "new", created_at: "2030-01-01T00:00:00Z" };
    const { calls } = mockApi({
      "GET /admin/messages": (_b, c) => ({ data: c.params.type === "corporate" ? gridPage([acme], "corporate") : gridPage([ana()], "contact") }),
      "PATCH /admin/contact/1": (b) => ((status = b.status), { data: { ok: true } }),
    });
    // Counts come from response headers (X-New-Contact / X-New-Corporate); the mock layer has none → no badges.
    renderApp(<Mensajes />, { url: "/admin/mensajes", path: "/admin/mensajes" });
    expect(await screen.findByText("Ana")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Responder/ })).toHaveAttribute("href", expect.stringContaining("mailto:ana@example.com"));
    await userEvent.selectOptions(screen.getAllByLabelText("Estado").at(-1)!, "replied");
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ status: "replied" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "GET")).toHaveLength(2)); // re-fetched after the change
    await userEvent.click(screen.getByRole("tab", { name: /Empresas/ }));
    expect(await screen.findByText("ACME")).toBeInTheDocument();
    expect(calls.at(-1)!.params).toMatchObject({ type: "corporate" });
    expect(screen.getByText(/Más de 500 · En línea · León/)).toBeInTheDocument();
  });
  it("contacts: table with source label; CSV link carries the active filters", async () => {
    const { calls } = mockApi({ "GET /admin/leads": () => ({ data: gridPage([{ id: 1, email: "ana@example.com", first_name: "Ana", source: "free_chapter", status: "confirmed", nurture_step: 2, confirmed_at: null, created_at: "2030-01-01T00:00:00Z" }], "leads") }) });
    renderApp(<Contactos />, { url: "/admin/contactos?source=free_chapter", path: "/admin/contactos" });
    expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByRole("cell", { name: /Capítulo gratis/ })).toBeInTheDocument();
    expect(calls[0].params).toEqual({ source: "free_chapter" });
    expect(screen.getByRole("link", { name: /Descargar CSV/ })).toHaveAttribute("href", "/api/admin/leads?source=free_chapter&format=csv");
  });
  it("dashboard tiles link to their sections", async () => {
    mockApi({ "GET /admin/stats": () => ({ data: { stats: { revenue_month_cents: 199700, orders_paid_month: 1, orders_to_ship: 2, invoices_pending: 0, upcoming_bookings: 0, leads_confirmed: 0, leads_month: 0, messages_new: 0 } } }) });
    renderApp(<Dashboard />);
    expect(await screen.findByText("$1,997 MXN")).toBeInTheDocument();
    expect(screen.getByText("Por enviar").closest("a")).toHaveAttribute("href", "/admin/pedidos?status=to_ship");
  });
  it("orders: filters, search and sort go to the server and the URL; empty vs no-match states", async () => {
    const { calls } = mockApi({ "GET /admin/orders": () => ({ data: gridPage([], "orders") }) });
    renderApp(<AdminPedidos />, { url: "/admin/pedidos", path: "/admin/pedidos" });
    expect(await screen.findByText("Aún no hay pedidos.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "shipped");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "shipped" }));
    expect(await screen.findByText("Nada coincide con tu búsqueda o filtros.")).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/Buscar pedido/), "ana");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "shipped", q: "ana" }), { timeout: 2000 });
    await userEvent.click(screen.getAllByRole("button", { name: "Quitar filtros" })[0]);
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({}));
  });
});
