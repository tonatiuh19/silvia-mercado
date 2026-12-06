import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { Provider } from "react-redux";
import { HelmetProvider } from "react-helmet-async";
import { MemoryRouter } from "react-router-dom";
import { render } from "@testing-library/react";
import { makeStore } from "@/store";
import { AppRoutes } from "./App";
import { SITE, SETTINGS, adminSignedIn, booking, gridPage, mockApi, order, signedIn } from "@/test/mockApi";

/** Every route renders (lazy chunks included) with a realistic API behind it. */
function boot(url: string, state: any = {}) {
  mockApi({
    "GET /public/site": () => ({ data: SITE }),
    "GET /auth/me": (_b, c) => (c.params?.actor === "admin" ? (state.auth?.admin?.user ? { data: { user: state.auth.admin.user } } : { status: 401 }) : state.auth?.customer?.user ? { data: { user: state.auth.customer.user } } : { status: 401 }),
    "GET /public/blog": () => ({ data: gridPage([], "posts") }),
    "GET /public/blog/:slug": () => ({ status: 404, data: { error: "errors.notFound" } }),
    "GET /availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 60, days: [] } }),
    "GET /bookings/manage/:t": () => ({ status: 404, data: { error: "errors.bookingNotFound" } }),
    "GET /me/orders": () => ({ data: gridPage([order()], "orders") }),
    "GET /me/bookings": () => ({ data: gridPage([{ ...booking(), manage_url: "/reserva/abc" }], "bookings") }),
    "GET /admin/stats": () => ({ data: { stats: { revenue_month_cents: 59700, orders_paid_month: 2, orders_to_ship: 1, invoices_pending: 1, upcoming_bookings: 3, leads_confirmed: 10, leads_month: 4, messages_new: 2 } } }),
    "GET /admin/orders": () => ({ data: gridPage([order()], "orders") }),
    "GET /admin/orders/:id": () => ({ data: { order: order() } }),
    "GET /admin/bookings": () => ({ data: gridPage([booking()], "bookings") }),
    "GET /admin/availability": () => ({ data: { rules: [{ id: 1, weekday: 1, start_time: "10:00", end_time: "18:00" }], blocks: [] } }),
    "GET /admin/leads": () => ({ data: gridPage([], "leads") }),
    "GET /admin/messages": () => ({ data: gridPage([], "contact") }),
    "GET /admin/blog": () => ({ data: gridPage([], "posts") }),
    "GET /admin/testimonials": () => ({ data: gridPage([], "testimonials") }),
    "GET /admin/products": () => ({ data: { products: SITE.products } }),
    "GET /admin/settings": () => ({ data: { settings: SETTINGS } }),
    "GET /admin/coupons": () => ({ data: gridPage([], "coupons") }),
    "GET /checkout/confirm": () => ({ status: 404, data: { error: "errors.notFound" } }),
  });
  const store = makeStore(state);
  render(
    <Provider store={store}>
      <HelmetProvider>
        <MemoryRouter initialEntries={[url]}>
          <AppRoutes />
        </MemoryRouter>
      </HelmetProvider>
    </Provider>,
  );
}

const PUBLIC: Array<[string, RegExp]> = [
  ["/", /Toma control de tus Finanzas/],
  ["/sobre-mi", /Coach Financiera Certificada y Autora/],
  ["/libro", /Finanzas Felices con el Método F.E.L.I.Z./],
  ["/libro/comprar", /Compra Finanzas Felices/],
  ["/servicios", /Elige cómo quieres empezar/],
  ["/agendar", /Reserva tu consulta/],
  ["/empresas", /Bienestar financiero para tu equipo/],
  ["/blog", /Tu dinero, paso a paso/],
  ["/blog/no-existe", /No encontramos este artículo/],
  ["/contacto", /Hablemos/],
  ["/capitulo-gratis", /Lee el primer capítulo/],
  ["/confirmacion?estado=ok", /Correo confirmado/],
  ["/confirmacion?estado=baja", /Te diste de baja/],
  ["/confirmacion?estado=raro", /ya no es válido/],
  ["/reserva/x", /No encontramos esta sesión/],
  ["/aviso-de-privacidad", /Aviso de privacidad/],
  ["/terminos", /Términos y condiciones/],
  ["/reembolsos", /Política de reembolsos/],
  ["/entrar", /Entra a tu cuenta/],
  ["/admin/entrar", /Panel de administración/],
  ["/no-existe", /Esta página no existe/],
];

describe("every route renders", () => {
  it.each(PUBLIC)("%s", async (url, heading) => {
    boot(url);
    expect(await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 4000 })).toBeInTheDocument();
  });

  it.each([
    ["/about", /Coach Financiera Certificada/],
    ["/book", /Finanzas Felices con el Método/],
    ["/services", /Elige cómo quieres empezar/],
    ["/booking", /Reserva tu consulta/],
    ["/contact", /Hablemos/],
  ])("old English route %s redirects", async (url, heading) => {
    boot(url);
    expect(await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 4000 })).toBeInTheDocument();
  });

  it.each([
    ["/cuenta", /Hola, Ana/],
    ["/cuenta/pedidos", /Pedidos/],
    ["/cuenta/sesiones", /Sesiones/],
    ["/cuenta/perfil", /Tus datos/],
  ])("account %s", async (url, heading) => {
    boot(url, signedIn());
    expect(await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 4000 })).toBeInTheDocument();
  });

  it.each([
    ["/admin", /Resumen/],
    ["/admin/pedidos", /Pedidos/],
    ["/admin/pedidos/9", /Pedido SM-XYZ999/],
    ["/admin/citas", /Citas/],
    ["/admin/disponibilidad", /Disponibilidad/],
    ["/admin/contactos", /Contactos/],
    ["/admin/mensajes", /Mensajes/],
    ["/admin/blog", /Blog/],
    ["/admin/blog/nuevo", /Nuevo artículo/],
    ["/admin/testimonios", /Testimonios/],
    ["/admin/precios", /Precios/],
    ["/admin/ajustes", /Ajustes/],
    ["/admin/cupones", /Cupones/],
  ])("admin %s", async (url, heading) => {
    boot(url, adminSignedIn());
    expect(await screen.findByRole("heading", { level: 1, name: heading }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("signed-out visitors to /admin land on the admin sign-in", async () => {
    boot("/admin/pedidos");
    expect(await screen.findByRole("heading", { level: 1, name: /Panel de administración/ }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("a customer session can't open the admin", async () => {
    boot("/admin", signedIn());
    expect(await screen.findByRole("heading", { level: 1, name: /Panel de administración/ }, { timeout: 4000 })).toBeInTheDocument();
  });

  it("every page sets a title", async () => {
    boot("/libro");
    await waitFor(() => expect(document.title).toContain("Finanzas Felices"));
  });
});
