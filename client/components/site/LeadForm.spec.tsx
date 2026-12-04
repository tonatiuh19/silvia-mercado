import { describe, expect, it } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import { LeadForm } from "./LeadForm";

describe("LeadForm", () => {
  it("validates the email before calling the API", async () => {
    const { calls } = mockApi({});
    renderApp(<LeadForm />);
    await userEvent.type(screen.getByPlaceholderText("tu@correo.com"), "nope");
    await userEvent.click(screen.getByRole("button", { name: /Descargar Capítulo Gratis/ }));
    expect(await screen.findByText("Escribe un correo válido.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
  });

  it("submits and shows the double opt-in notice", async () => {
    const { calls } = mockApi({ "POST /leads": () => ({ status: 202, data: { status: "pending" } }) });
    renderApp(<LeadForm withName />);
    await userEvent.type(screen.getByPlaceholderText("¿Cómo te llamas?"), "Ana");
    await userEvent.type(screen.getByPlaceholderText("tu@correo.com"), "ana@example.com");
    await userEvent.click(screen.getByRole("button", { name: /Descargar Capítulo Gratis/ }));
    expect(await screen.findByText("¡Revisa tu correo!")).toBeInTheDocument();
    expect(calls[0].body).toMatchObject({ email: "ana@example.com", first_name: "Ana", source: "free_chapter", website: "" });
  });

  it("shows API errors translated", async () => {
    mockApi({ "POST /leads": () => ({ status: 429, data: { error: "errors.tooManyRequests" } }) });
    renderApp(<LeadForm source="newsletter" />);
    await userEvent.type(screen.getByPlaceholderText("tu@correo.com"), "ana@example.com");
    await userEvent.click(screen.getByRole("button", { name: /Suscribirme/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Demasiados intentos"));
  });
});
