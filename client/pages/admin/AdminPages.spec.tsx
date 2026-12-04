import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import PedidoDetalle from "./PedidoDetalle";
import Ajustes from "./Ajustes";

const order = {
  id: 9, order_number: "SM-XYZ999", kind: "book", status: "paid", currency: "MXN", subtotal_cents: 4700, shipping_cents: 0, total_cents: 4700,
  contact_name: "Ana López", contact_email: "ana@example.com", contact_phone: "+525512345678",
  shipping: { street: "Reforma", ext_number: "1", neighborhood: "Centro", city: "CDMX", state: "CDMX", postal_code: "06000" },
  carrier: null, tracking_number: null, shipped_at: null, needs_invoice: true, invoice: { rfc: "GOMT800101AB1", legal_name: "Ana", tax_regime: "612", postal_code: "06000", cfdi_use: "G03" }, invoice_sent_at: null,
  payment_method: "card", paid_at: "2030-01-01T00:00:00Z", notes: null, items: [{ sku: "book-physical", name: "Edición Física", unit_price_cents: 4700, quantity: 1 }], booking: null, downloads: [], created_at: "2030-01-01T00:00:00Z",
};

describe("Admin", () => {
  it("ships a physical order with carrier + tracking", async () => {
    const { calls } = mockApi({
      "GET /admin/orders/9": () => ({ data: { order } }),
      "PATCH /admin/orders/9": (b) => ({ data: { order: { ...order, ...b, status: "shipped", carrier: b.carrier, tracking_number: b.tracking_number } } }),
    });
    renderApp(<PedidoDetalle />, { url: "/admin/pedidos/9", path: "/admin/pedidos/:id" });
    expect(await screen.findByText(/RFC GOMT800101AB1/)).toBeInTheDocument();
    const ship = screen.getByRole("button", { name: "Marcar enviado y avisar" });
    expect(ship).toBeDisabled();
    await userEvent.type(screen.getByLabelText("Paquetería"), "Estafeta");
    await userEvent.type(screen.getByLabelText("Número de guía"), "EST123");
    await userEvent.click(ship);
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { status: "shipped", carrier: "Estafeta", tracking_number: "EST123" } });
    expect(await screen.findByText("Enviado")).toBeInTheDocument();
  });

  it("settings save shows API validation errors", async () => {
    const settings = { meeting_url: "", admin_notify_email: "", whatsapp_number: "", contact_email: "", social_instagram: "", social_facebook: "", social_linkedin: "", social_youtube: "", social_tiktok: "", free_chapter_url: "", asset_pdf_url: "", asset_epub_url: "", asset_mobi_url: "", booking_min_notice_hours: "24", booking_max_days_ahead: "60" };
    mockApi({ "GET /admin/settings": () => ({ data: { settings } }), "PUT /admin/settings": () => ({ status: 400, data: { error: "validation.url" } }) });
    renderApp(<Ajustes />);
    await userEvent.type(await screen.findByLabelText("Enlace de videollamada (Zoom o Meet)"), "http://zoom");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Usa un enlace que empiece con https://")).toBeInTheDocument();
  });
});
