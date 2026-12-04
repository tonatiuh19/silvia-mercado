import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import { renderApp } from "@/test/render";
import { mockApi, signedIn } from "@/test/mockApi";
import CuentaShell from "@/pages/cuenta/CuentaShell";

describe("PortalShell", () => {
  it("sends signed-out visitors to the login with ?next", async () => {
    mockApi({ "GET /auth/me": () => ({ status: 401, data: { error: "errors.unauthorized" } }) });
    renderApp(<CuentaShell />, { url: "/cuenta/pedidos", path: "/cuenta/*", extraRoutes: <Route path="/entrar" element={<p>login page</p>} /> });
    expect(await screen.findByText("login page")).toBeInTheDocument();
  });

  it("renders rail + phone tab bar for a signed-in customer and signs out", async () => {
    const { calls } = mockApi({ "POST /auth/logout": () => ({ data: { ok: true } }) });
    renderApp(<CuentaShell />, { url: "/cuenta", path: "/cuenta/*", state: signedIn() as any, extraRoutes: <Route path="/" element={<p>home</p>} /> });
    expect(screen.getByRole("navigation", { name: "Navegación rápida" })).toHaveTextContent("Pedidos");
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Cerrar sesión/ }));
    expect(await screen.findByText("home")).toBeInTheDocument();
    expect(calls.at(-1)).toMatchObject({ method: "POST", url: "/auth/logout", body: { actor: "customer" } });
  });
});
