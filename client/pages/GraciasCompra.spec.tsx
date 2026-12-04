import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { renderApp } from "@/test/render";
import { booking, mockApi, order, signedIn } from "@/test/mockApi";
import GraciasCompra from "./GraciasCompra";

const at = (url: string, state: any = signedIn()) => renderApp(<GraciasCompra />, { url, path: "/gracias/compra", state });

describe("Thank-you page", () => {
  it("paid digital book: download buttons for available formats only", async () => {
    mockApi({ "GET /checkout/confirm": () => ({ data: { order: order(), payment_status: null } }) });
    at("/gracias/compra?orden=SM-XYZ999");
    expect(await screen.findByText("¡Gracias por tu compra!")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PDF" })).toHaveAttribute("href", "/api/me/orders/9/download/pdf");
    expect(screen.queryByRole("link", { name: "EPUB" })).not.toBeInTheDocument();
  });

  it("paid but the file isn't uploaded yet", async () => {
    mockApi({ "GET /checkout/confirm": () => ({ data: { order: order({ downloads: [{ format: "pdf", available: false }] }), payment_status: null } }) });
    at("/gracias/compra?orden=SM-XYZ999");
    expect(await screen.findByText(/disponible en tu cuenta muy pronto/)).toBeInTheDocument();
  });

  it("consultation: session time + calendar note; physical: shipping note", async () => {
    mockApi({ "GET /checkout/confirm": () => ({ data: { order: order({ kind: "service", downloads: [], booking: booking(), shipping: { street: "a", ext_number: "1", neighborhood: "b", city: "c", state: "d", postal_code: "06000" } }), payment_status: null } }) });
    at("/gracias/compra?orden=SM-XYZ999");
    expect(await screen.findByText(/Te llegó la invitación para tu calendario/)).toBeInTheDocument();
    expect(screen.getByText(/guía de rastreo/)).toBeInTheDocument();
  });

  it("OXXO voucher pending", async () => {
    mockApi({ "GET /checkout/confirm": () => ({ data: { order: order({ status: "pending", downloads: [] }), payment_status: "processing" } }) });
    at("/gracias/compra?orden=SM-XYZ999");
    expect(await screen.findByText("Tu pedido está apartado")).toBeInTheDocument();
    expect(screen.getByText(/por ejemplo en OXXO/)).toBeInTheDocument();
  });

  it("card still settling: re-checks until paid", async () => {
    let n = 0;
    const { calls } = mockApi({ "GET /checkout/confirm": () => ({ data: n++ === 0 ? { order: order({ status: "pending", downloads: [] }), payment_status: "requires_payment" } : { order: order(), payment_status: null } }) });
    at("/gracias/compra?orden=SM-XYZ999");
    expect(await screen.findByText(/confirmando tu pago con el banco/)).toBeInTheDocument();
    expect(await screen.findByText("¡Gracias por tu compra!", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(calls.filter((c) => c.url === "/checkout/confirm").length).toBe(2);
  });

  it("unknown order / no order param", async () => {
    mockApi({ "GET /checkout/confirm": () => ({ status: 404, data: { error: "errors.notFound" } }) });
    at("/gracias/compra?orden=SM-NOPE00");
    expect(await screen.findByText(/No encontramos tu compra/)).toBeInTheDocument();
    const { calls } = mockApi({});
    at("/gracias/compra");
    expect(await screen.findAllByText(/No encontramos tu compra/)).not.toHaveLength(0);
    expect(calls.filter((c) => c.url === "/checkout/confirm")).toHaveLength(0);
  });

  it("signed out (new device / cleared cookies): asks for the email code", async () => {
    mockApi({ "GET /auth/me": () => ({ status: 401 }) });
    at("/gracias/compra?orden=SM-XYZ999", {});
    expect(await screen.findByRole("button", { name: "Enviarme un código" })).toBeInTheDocument();
  });
  void vi;
  void waitFor;
});
