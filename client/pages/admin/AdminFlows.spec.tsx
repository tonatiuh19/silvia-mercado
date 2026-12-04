import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import { renderApp } from "@/test/render";
import { SITE, booking, mockApi } from "@/test/mockApi";
import Citas from "./Citas";
import Disponibilidad from "./Disponibilidad";
import BlogEditor from "./BlogEditor";
import Testimonios from "./Testimonios";
import Precios from "./Precios";
import Mensajes from "./Mensajes";
import Contactos from "./Contactos";
import Dashboard from "./Dashboard";
import AdminPedidos from "./Pedidos";

afterEach(() => vi.restoreAllMocks());

describe("Admin: Citas", () => {
  it("complete / no-show / cancel with reason (prompt cancelled = no call)", async () => {
    const { calls } = mockApi({
      "GET /admin/bookings": (_b, c) => ({ data: { bookings: c.params.scope === "past" ? [] : [booking({ goal: "Retiro" })] } }),
      "PATCH /admin/bookings/1": (b) => ({ data: { booking: booking({ status: b.status }) } }),
    });
    renderApp(<Citas />);
    expect(await screen.findByText(/Retiro/)).toBeInTheDocument();
    const prompt = vi.spyOn(window, "prompt").mockReturnValueOnce(null).mockReturnValueOnce("Enfermedad");
    await userEvent.click(screen.getByRole("button", { name: "Cancelar y avisar" }));
    expect(calls.filter((c) => c.method === "PATCH")).toHaveLength(0);
    await userEvent.click(screen.getByRole("button", { name: "Cancelar y avisar" }));
    await waitFor(() => expect(calls.at(-1)!.body).toEqual({ id: 1, status: "cancelled", reason: "Enfermedad" }));
    expect(prompt).toHaveBeenCalledTimes(2);
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pasadas" }));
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

describe("Admin: Blog editor", () => {
  it("new post → preview → save navigates to its URL; delete asks first", async () => {
    const saved = { id: 12, slug: "mi-post", title: "Mi post", excerpt: "E", body_md: "## Hola", category: "ahorro", cover_url: null, cta: "libro", status: "draft", published_at: null, updated_at: "2030-01-01T00:00:00Z" };
    const { calls } = mockApi({
      "POST /admin/blog": () => ({ status: 201, data: { post: saved } }),
      "GET /admin/blog/12": () => ({ data: { post: saved } }),
      "DELETE /admin/blog/12": () => ({ data: { ok: true } }),
    });
    renderApp(<BlogEditor />, { url: "/admin/blog/nuevo", path: "/admin/blog/:id", extraRoutes: <Route path="/admin/blog" element={<p>lista</p>} /> });
    await userEvent.type(screen.getByLabelText("Título"), "Mi post");
    await userEvent.type(screen.getByLabelText(/Resumen/), "E");
    await userEvent.type(document.querySelector("textarea.font-mono")!, "## Hola");
    await userEvent.click(screen.getByRole("button", { name: "Vista previa" }));
    expect(screen.getByRole("heading", { level: 2, name: "Hola" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ title: "Mi post", status: "draft", cover_url: null }));
    expect(await screen.findByDisplayValue("mi-post")).toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText("lista")).toBeInTheDocument();
  });
  it("shows slug conflicts from the API", async () => {
    mockApi({ "POST /admin/blog": () => ({ status: 409, data: { error: "errors.slugTaken" } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/nuevo", path: "/admin/blog/:id" });
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Ya existe un artículo con esa URL.")).toBeInTheDocument();
  });
});

describe("Admin: Testimonios", () => {
  it("create requires permission (API), edit, delete with confirm", async () => {
    let list: any[] = [];
    const { calls } = mockApi({
      "GET /admin/testimonials": () => ({ data: { testimonials: list } }),
      "POST /admin/testimonials": (b) => (b.published && !b.permission_confirmed ? { status: 400, data: { error: "validation.testimonialPermission" } } : ((list = [{ id: 3, ...b }]), { status: 201, data: { testimonial: { id: 3, ...b } } })),
      "PUT /admin/testimonials/3": (b) => ({ data: { testimonial: { id: 3, ...b } } }),
      "DELETE /admin/testimonials/3": () => ({ data: { ok: true } }),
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
    expect(calls.at(-1)!.body).toMatchObject({ city: null, photo_url: null, permission_confirmed: true, published: true });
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
  it("message tabs with new counts, status change, mailto reply", async () => {
    const { calls } = mockApi({
      "GET /admin/messages": () => ({ data: { contact: [{ id: 1, name: "Ana", email: "ana@example.com", topic: "libro", message: "Hola\nSilvia", status: "new", created_at: "2030-01-01T00:00:00Z" }], corporate: [{ id: 2, company: "ACME", contact_name: "Luis", email: "l@example.com", employees_range: "500+", format: "en_linea", topics: ["Ahorro"], city: "León", status: "new", created_at: "2030-01-01T00:00:00Z" }] } }),
      "PATCH /admin/contact/1": () => ({ data: { ok: true } }),
    });
    renderApp(<Mensajes />);
    expect(await screen.findByRole("button", { name: "Contacto (1)" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Responder/ })).toHaveAttribute("href", expect.stringContaining("mailto:ana@example.com"));
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "replied");
    await waitFor(() => expect(calls.at(-1)!.body).toEqual({ status: "replied" }));
    expect(await screen.findByRole("button", { name: "Contacto (0)" })).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Empresas (1)" }));
    expect(screen.getByText("ACME")).toBeInTheDocument();
    expect(screen.getByText(/Más de 500 · En línea · León/)).toBeInTheDocument();
  });
  it("contacts list + CSV link", async () => {
    mockApi({ "GET /admin/leads": () => ({ data: { leads: [{ id: 1, email: "ana@example.com", first_name: "Ana", source: "free_chapter", status: "confirmed", nurture_step: 2, confirmed_at: null, created_at: "2030-01-01T00:00:00Z" }] } }) });
    renderApp(<Contactos />);
    expect(await screen.findByText("ana@example.com")).toBeInTheDocument();
    expect(screen.getByText(/Capítulo gratis/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Exportar CSV/ })).toHaveAttribute("href", "/api/admin/leads.csv");
  });
  it("dashboard tiles link to their sections", async () => {
    mockApi({ "GET /admin/stats": () => ({ data: { stats: { revenue_month_cents: 199700, orders_paid_month: 1, orders_to_ship: 2, invoices_pending: 0, upcoming_bookings: 0, leads_confirmed: 0, leads_month: 0, messages_new: 0 } } }) });
    renderApp(<Dashboard />);
    expect(await screen.findByText("$1,997 MXN")).toBeInTheDocument();
    expect(screen.getByText("Por enviar").closest("a")).toHaveAttribute("href", "/admin/pedidos?estado=paid");
  });
  it("orders filter writes the status to the URL and the request", async () => {
    const { calls } = mockApi({ "GET /admin/orders": () => ({ data: { orders: [] } }) });
    renderApp(<AdminPedidos />, { url: "/admin/pedidos", path: "/admin/pedidos" });
    expect(await screen.findByText("No hay pedidos con este filtro.")).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText("Filtrar por estado"), "shipped");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "shipped" }));
  });
});
