import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { booking, mockApi, order, signedIn } from "@/test/mockApi";
import Resumen from "./Resumen";
import Pedidos from "./Pedidos";
import Sesiones from "./Sesiones";
import Perfil from "./Perfil";

describe("Customer account", () => {
  it("overview: next upcoming session with join + manage; book card only when no book yet", async () => {
    mockApi({
      "GET /me/orders": () => ({ data: { orders: [] } }),
      "GET /me/bookings": () => ({ data: { bookings: [{ ...booking({ id: 1, starts_at: "2020-01-01T17:00:00Z" }), manage_url: null }, { ...booking({ id: 2, starts_at: "2099-01-01T17:00:00Z" }), manage_url: "/reserva/t" }] } }),
    });
    renderApp(<Resumen />, { state: signedIn() as any });
    expect(await screen.findByRole("link", { name: "Reprogramar o cancelar" })).toHaveAttribute("href", "/reserva/t");
    expect(screen.getByText(/2099/)).toBeInTheDocument();
    expect(screen.getByText("¿Aún no tienes el libro?")).toBeInTheDocument();
  });
  it("orders: downloads, pending formats, tracking, invoice, expired-link notice", async () => {
    mockApi({ "GET /me/orders": () => ({ data: { orders: [order({ tracking_number: "EST123", carrier: "Estafeta", needs_invoice: true, status: "shipped" })] } }) });
    renderApp(<Pedidos />, { url: "/cuenta/pedidos?descarga=vencida", path: "/cuenta/pedidos", state: signedIn() as any });
    expect(await screen.findByRole("link", { name: "PDF" })).toHaveAttribute("href", "/api/me/orders/9/download/pdf");
    expect(screen.getByText(/EPUB · Disponible pronto/)).toBeInTheDocument();
    expect(screen.getByText(/Estafeta EST123/)).toBeInTheDocument();
    expect(screen.getByText("Factura solicitada")).toBeInTheDocument();
    expect(screen.getByText(/Ese enlace de descarga venció/)).toBeInTheDocument();
  });
  it("orders empty + pending-file notice", async () => {
    mockApi({ "GET /me/orders": () => ({ data: { orders: [] } }) });
    renderApp(<Pedidos />, { url: "/cuenta/pedidos?descarga=pendiente", path: "/cuenta/pedidos", state: signedIn() as any });
    expect(await screen.findByText("Todavía no tienes compras.")).toBeInTheDocument();
    expect(screen.getByText(/aún no está disponible/)).toBeInTheDocument();
  });
  it("sessions: join only when confirmed; manage only when allowed", async () => {
    mockApi({ "GET /me/bookings": () => ({ data: { bookings: [{ ...booking({ id: 1, status: "cancelled" }), manage_url: null }] } }) });
    renderApp(<Sesiones />, { state: signedIn() as any });
    expect(await screen.findByText("Cancelada")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /videollamada/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Reprogramar/ })).not.toBeInTheDocument();
  });
  it("profile: prefilled (without +52), validates, saves, shows API errors", async () => {
    let fail = true;
    const { calls } = mockApi({ "PATCH /me/profile": (b) => (fail ? ((fail = false), { status: 400, data: { error: "validation.phone" } }) : { data: { user: { id: 7, email: "ana@example.com", role: "customer", ...b, phone: `+52${b.phone}` } } }) });
    renderApp(<Perfil />, { state: signedIn() as any });
    expect(screen.getByLabelText("WhatsApp o celular")).toHaveValue("5512345678");
    expect(screen.getByLabelText("Correo electrónico")).toBeDisabled();
    await userEvent.clear(screen.getByLabelText("Nombre"));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Este campo es obligatorio.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await userEvent.type(screen.getByLabelText("Nombre"), "Ana María");
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Escribe un número de 10 dígitos.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Guardado")).toBeInTheDocument();
    await waitFor(() => expect(calls.at(-1)!.body.first_name).toBe("Ana María"));
  });
});
