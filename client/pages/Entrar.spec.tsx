import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import { Route } from "react-router-dom";
import { renderApp } from "@/test/render";
import { mockApi, signedIn } from "@/test/mockApi";
import Entrar from "./Entrar";

const routes = (
  <>
    <Route path="/cuenta" element={<p>cuenta home</p>} />
    <Route path="/cuenta/pedidos" element={<p>cuenta pedidos</p>} />
    <Route path="/admin" element={<p>admin home</p>} />
  </>
);

describe("Sign-in redirects", () => {
  it("already signed in → straight to ?next when it's inside the account", async () => {
    mockApi({});
    renderApp(<Entrar actor="customer" />, { url: "/entrar?next=/cuenta/pedidos", path: "/entrar", state: signedIn() as any, extraRoutes: routes });
    expect(await screen.findByText("cuenta pedidos")).toBeInTheDocument();
  });
  it.each(["//evil.example.com", "https://evil.example.com", "/admin", "javascript:alert(1)"])("ignores an unsafe next=%s (no open redirect)", async (next) => {
    mockApi({});
    renderApp(<Entrar actor="customer" />, { url: `/entrar?next=${encodeURIComponent(next)}`, path: "/entrar", state: signedIn() as any, extraRoutes: routes });
    expect(await screen.findByText("cuenta home")).toBeInTheDocument();
  });
  it("signed out: shows the passwordless form", async () => {
    mockApi({ "GET /auth/me": () => ({ status: 401 }) });
    renderApp(<Entrar actor="admin" />, { url: "/admin/entrar", path: "/admin/entrar" });
    expect(await screen.findByText(/Si tu correo tiene acceso/)).toBeInTheDocument();
  });
});
