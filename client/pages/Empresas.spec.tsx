import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import Empresas from "./Empresas";

describe("Corporate quote wizard", () => {
  it("company → program → contact → sent", async () => {
    const { calls } = mockApi({ "POST /corporate": () => ({ status: 201, data: { ok: true } }) });
    renderApp(<Empresas />);
    const next = () => userEvent.click(screen.getByRole("button", { name: /Continuar/ }));
    await next();
    expect((await screen.findAllByText("Este campo es obligatorio.")).length).toBeGreaterThan(0);
    await userEvent.type(screen.getByLabelText("Empresa"), "ACME");
    await userEvent.selectOptions(screen.getByLabelText("Número de colaboradores"), "51-200");
    await userEvent.type(screen.getByLabelText("Ciudad"), "Monterrey");
    await next();

    await next();
    expect(await screen.findByText("Elige un formato.")).toBeInTheDocument();
    expect(screen.getByText("Elige al menos un tema.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: /En línea/ }));
    await userEvent.click(screen.getByRole("button", { name: "Ahorro y manejo de deudas" }));
    await next();

    await userEvent.type(screen.getByLabelText("Persona de contacto"), "Luis");
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "luis@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Solicitar cotización" }));
    expect(await screen.findByText("¡Gracias! Recibí tu solicitud.")).toBeInTheDocument();
    expect(calls[0].body).toMatchObject({ company: "ACME", employees_range: "51-200", city: "Monterrey", format: "en_linea", topics: ["Ahorro y manejo de deudas"], contact_name: "Luis", email: "luis@example.com" });
  });
});
