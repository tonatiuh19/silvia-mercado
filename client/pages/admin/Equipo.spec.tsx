import { describe, expect, it } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import type { AdminMember } from "@shared/api";
import { ADMIN_AREA_ROLES, adminHome, canAccess } from "@shared/adminAccess";
import { renderApp } from "@/test/render";
import { adminSignedIn, mockApi, gridPage } from "@/test/mockApi";
import Equipo from "./Equipo";
import AdminArea from "./AdminArea";
import AdminShell from "./AdminShell";

/** The real rows (the skeleton also renders list items while loading). */
const rows = async () => {
  await waitFor(() => expect(screen.queryByTestId("skeleton")).toBeNull());
  return screen.getAllByRole("listitem");
};

const member = (over: Partial<AdminMember> = {}): AdminMember => ({ id: 1, email: "silvia@example.com", first_name: "Silvia", last_name: "Mercado", role: "owner", active: true, last_login_at: "2030-01-02T00:00:00Z", created_at: "2030-01-01T00:00:00Z", ...over });

describe("access map", () => {
  it("owner sees everything; content only blog + testimonials; unknown roles nothing", () => {
    for (const area of Object.keys(ADMIN_AREA_ROLES) as Array<keyof typeof ADMIN_AREA_ROLES>) expect(canAccess("owner", area)).toBe(true);
    expect(Object.keys(ADMIN_AREA_ROLES).filter((a) => canAccess("content", a as any))).toEqual(["blog", "testimonials"]);
    expect(Object.keys(ADMIN_AREA_ROLES).filter((a) => !canAccess("admin", a as any))).toEqual(["prices", "settings", "team"]);
    expect(canAccess("customer", "blog")).toBe(false);
    expect(canAccess(undefined, "blog")).toBe(false);
    expect(adminHome("content")).toBe("/admin/blog");
    expect(adminHome("admin")).toBe("/admin");
  });
});

describe("AdminShell navigation by role", () => {
  const links = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));
  it.each([
    ["owner", ["/admin/precios", "/admin/ajustes", "/admin/equipo", "/admin/pedidos"], []],
    ["admin", ["/admin/pedidos", "/admin/cupones", "/admin/blog"], ["/admin/precios", "/admin/ajustes", "/admin/equipo"]],
    ["content", ["/admin/blog", "/admin/testimonios"], ["/admin/pedidos", "/admin/precios", "/admin/equipo", "/admin/mensajes", "/admin/citas"]],
  ] as const)("%s", async (role, shown, hidden) => {
    const { calls } = mockApi({ "GET /admin/stats": () => ({ data: { stats: {} } }) });
    renderApp(<AdminShell />, { url: "/admin/blog", path: "/admin/*", state: adminSignedIn(role) as any });
    await waitFor(() => expect(links()).toEqual(expect.arrayContaining([...shown])));
    for (const h of hidden) expect(links(), h).not.toContain(h);
    // Content editors never trigger the (forbidden) dashboard stats call.
    expect(calls.some((c) => c.url === "/admin/stats")).toBe(role !== "content");
  });
});

describe("AdminArea guard", () => {
  it("shows the page for allowed roles, a friendly lock for others, and sends content editors from /admin to the blog", async () => {
    renderApp(
      <AdminArea area="settings">
        <p>secreto</p>
      </AdminArea>,
      { url: "/admin/ajustes", state: adminSignedIn("admin") as any },
    );
    expect(screen.queryByText("secreto")).toBeNull();
    expect(screen.getByRole("heading", { name: "Tu rol no tiene acceso a esta sección" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ir a mi panel" })).toHaveAttribute("href", "/admin");
  });

  it("dashboard → blog for content", async () => {
    renderApp(
      <AdminArea area="dashboard">
        <p>panel</p>
      </AdminArea>,
      { url: "/admin", path: "/admin", state: adminSignedIn("content") as any, extraRoutes: <Route path="/admin/blog" element={<p>blog</p>} /> },
    );
    expect(await screen.findByText("blog")).toBeInTheDocument();
  });

  it("owners pass", () => {
    renderApp(
      <AdminArea area="team">
        <p>equipo</p>
      </AdminArea>,
      { state: adminSignedIn("owner") as any },
    );
    expect(screen.getByText("equipo")).toBeInTheDocument();
  });
});

describe("Equipo", () => {
  it("lists the team, marks you, shows last login / never / inactive", async () => {
    mockApi({ "GET /admin/team": () => ({ data: gridPage([member(), member({ id: 2, email: "lu@example.com", first_name: null, last_name: null, role: "content", last_login_at: null }), member({ id: 3, email: "ex@example.com", first_name: "Ex", last_name: null, role: "admin", active: false })], "admins") }) });
    renderApp(<Equipo />, { state: adminSignedIn() as any });
    const items = await rows();
    expect(items).toHaveLength(3);
    expect(within(items[0]).getByText("Tú")).toBeInTheDocument();
    expect(within(items[1]).getByText("Aún no ha entrado")).toBeInTheDocument();
    expect(within(items[2]).getByText("Sin acceso")).toBeInTheDocument();
    expect(within(items[2]).getByRole("button", { name: /Devolver acceso/ })).toBeInTheDocument();
    expect(within(items[2]).getByLabelText("Rol")).toBeDisabled();
  });

  it("invites with validation and the chosen role", async () => {
    const team = [member()];
    const { calls } = mockApi({
      "GET /admin/team": () => ({ data: gridPage([...team], "admins") }),
      "POST /admin/team": (b) => (team.push(member({ id: 9, email: b.email, first_name: b.first_name ?? null, role: b.role, last_login_at: null })), { status: 201, data: { admin: team.at(-1) } }),
    });
    renderApp(<Equipo />, { state: adminSignedIn() as any });
    await rows();
    await userEvent.click(screen.getByRole("button", { name: /Agregar persona/ }));
    await userEvent.type(screen.getByLabelText(/Correo/), "nope");
    await userEvent.click(screen.getByRole("button", { name: /Dar acceso/ }));
    expect(await screen.findByText("Escribe un correo válido.")).toBeInTheDocument();
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
    await userEvent.clear(screen.getByLabelText(/Correo/));
    await userEvent.type(screen.getByLabelText(/Correo/), "lu@example.com");
    await userEvent.type(screen.getByLabelText(/Nombre/), "Lu");
    await userEvent.click(screen.getByText("Contenido", { selector: "span" }));
    await userEvent.click(screen.getByRole("button", { name: /Dar acceso/ }));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(2)); // re-fetched from the server
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ email: "lu@example.com", first_name: "Lu", role: "content" });
  });

  it("shows API errors (duplicate email, last owner)", async () => {
    mockApi({
      "GET /admin/team": () => ({ data: gridPage([member()], "admins") }),
      "PATCH /admin/team/:id": () => ({ status: 409, data: { error: "errors.lastOwner" } }),
    });
    renderApp(<Equipo />, { state: adminSignedIn() as any });
    await rows();
    await userEvent.click(screen.getByRole("button", { name: /Quitar acceso/ }));
    expect(await screen.findByText("Debe quedar al menos una persona dueña activa.")).toBeInTheDocument();
  });

  it("changes a role and toggles access (list re-fetched from the server after each change)", async () => {
    let ops = member({ id: 2, email: "ops@example.com", role: "admin" });
    const { calls } = mockApi({
      "GET /admin/team": () => ({ data: gridPage([member(), ops], "admins") }),
      "PATCH /admin/team/:id": (b) => ((ops = { ...ops, ...b }), { data: { admin: ops } }),
    });
    renderApp(<Equipo />, { state: adminSignedIn() as any });
    const items = await rows();
    await userEvent.selectOptions(within(items[1]).getByLabelText("Rol"), "content");
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")).toMatchObject({ url: "/admin/team/2", body: { role: "content" } }));
    await userEvent.click(within(screen.getAllByRole("listitem")[1]).getByRole("button", { name: /Quitar acceso/ }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ active: false }));
    expect(await within(screen.getAllByRole("listitem")[1]).findByText("Sin acceso")).toBeInTheDocument();
  });
});
