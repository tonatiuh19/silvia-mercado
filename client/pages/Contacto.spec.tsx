import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { SITE, mockApi, siteState } from "@/test/mockApi";
import Contacto from "./Contacto";

describe("Contact page", () => {
  it("validates, submits, shows success; WhatsApp + email cards from settings", async () => {
    const { calls } = mockApi({ "POST /contact": () => ({ status: 201, data: { ok: true } }) });
    renderApp(<Contacto />, { state: siteState({ settings: { ...SITE.settings, whatsapp_number: "5215512345678" } }) as any });
    expect(screen.getByRole("link", { name: /WhatsApp/ })).toHaveAttribute("href", expect.stringContaining("wa.me/5215512345678"));
    expect(screen.getByRole("link", { name: /hola@example.com/ })).toHaveAttribute("href", "mailto:hola@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findAllByText("Este campo es obligatorio.")).toHaveLength(2);
    expect(screen.getByText("Elige una opción.")).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Nombre"), "Ana");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.selectOptions(screen.getByLabelText("¿En qué te puedo ayudar?"), "empresas");
    await userEvent.type(screen.getByLabelText("Mensaje"), "corto");
    await userEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText(/mínimo 10 caracteres/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("Mensaje"), " pero ahora más largo");
    await userEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText("¡Gracias por escribirme!")).toBeInTheDocument();
    expect(calls[0].body).toMatchObject({ name: "Ana", email: "ana@example.com", topic: "empresas", website: "" });
  });
  it("API error is shown and the form stays filled", async () => {
    mockApi({ "POST /contact": () => ({ status: 500, data: { error: "errors.server" } }) });
    renderApp(<Contacto />, { state: siteState() as any });
    await userEvent.type(screen.getByLabelText("Nombre"), "Ana");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.selectOptions(screen.getByLabelText("¿En qué te puedo ayudar?"), "otro");
    await userEvent.type(screen.getByLabelText("Mensaje"), "Un mensaje suficientemente largo");
    await userEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText(/Algo salió mal de nuestro lado/)).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Ana");
  });
  it("network down", async () => {
    const { api } = await import("@/lib/api");
    api.defaults.adapter = async () => {
      throw Object.assign(new Error("Network Error"), { isAxiosError: true });
    };
    renderApp(<Contacto />, { state: siteState() as any });
    await userEvent.type(screen.getByLabelText("Nombre"), "Ana");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.selectOptions(screen.getByLabelText("¿En qué te puedo ayudar?"), "otro");
    await userEvent.type(screen.getByLabelText("Mensaje"), "Un mensaje suficientemente largo");
    await userEvent.click(screen.getByRole("button", { name: "Enviar mensaje" }));
    expect(await screen.findByText(/No hay conexión/)).toBeInTheDocument();
  });
});
