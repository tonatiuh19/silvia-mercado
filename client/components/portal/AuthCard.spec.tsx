import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import AuthCard from "./AuthCard";

const user = { id: 1, email: "ana@example.com", first_name: "Ana", last_name: null, phone: null, role: "customer" };

describe("AuthCard (passwordless)", () => {
  it("email → 6-digit code → signed in (auto-submits on the 6th digit)", async () => {
    const { calls } = mockApi({
      "POST /auth/otp/request": () => ({ data: { sent: true } }),
      "POST /auth/otp/verify": (b) => (b.code === "123456" ? { data: { user } } : { status: 400, data: { error: "validation.otpInvalid" } }),
    });
    const onSignedIn = vi.fn();
    renderApp(<AuthCard actor="customer" onSignedIn={onSignedIn} />);
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "Ana@Example.com");
    await userEvent.click(screen.getByRole("button", { name: "Enviarme un código" }));
    expect(await screen.findByText(/Te enviamos un código a ana@example.com/)).toBeInTheDocument();

    const first = screen.getByLabelText("Dígito 1 de 6");
    await userEvent.click(first);
    await userEvent.paste("123456");
    await waitFor(() => expect(onSignedIn).toHaveBeenCalledWith(user));
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["POST /auth/otp/request", "POST /auth/otp/verify"]);
    expect(calls[1].body).toEqual({ email: "ana@example.com", code: "123456", actor: "customer" });
  });

  it("shows a wrong-code error and lets you go back", async () => {
    mockApi({
      "POST /auth/otp/request": () => ({ data: { sent: true } }),
      "POST /auth/otp/verify": () => ({ status: 400, data: { error: "validation.otpInvalid" } }),
    });
    renderApp(<AuthCard actor="customer" />);
    await userEvent.type(screen.getByLabelText("Correo electrónico"), "ana@example.com");
    await userEvent.click(screen.getByRole("button", { name: "Enviarme un código" }));
    await userEvent.click(await screen.findByLabelText("Dígito 1 de 6"));
    await userEvent.paste("000000");
    expect(await screen.findByText("El código no es correcto. Revisa e intenta de nuevo.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Usar otro correo/ }));
    expect(screen.getByLabelText("Correo electrónico")).toBeInTheDocument();
  });
});
