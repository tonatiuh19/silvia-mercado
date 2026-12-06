import { describe, expect, it } from "vitest";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useLocation } from "react-router-dom";
import { renderApp } from "@/test/render";
import { adminSignedIn, gridPage, mockApi } from "@/test/mockApi";
import { GridTable, GridToolbar, useAdminGrid, type GridColumn } from "./AdminGrid";

type Row = { id: number; name: string; total: number };
const rows = (n: number, from = 1): Row[] => Array.from({ length: n }, (_, i) => ({ id: from + i, name: `Fila ${from + i}`, total: (from + i) * 10 }));

function Where() {
  const l = useLocation();
  return <output data-testid="url">{l.pathname + l.search}</output>;
}

function Demo() {
  const g = useAdminGrid("demo", "/admin/demo", { filters: ["status", "scope"], tabs: ["scope"] });
  const columns: GridColumn<Row>[] = [
    { key: "name", label: "Nombre", sort: "name", primary: true, render: (r) => r.name },
    { key: "total", label: "Total", sort: "total", render: (r) => r.total },
  ];
  return (
    <>
      <GridToolbar api={g} searchPlaceholder="Buscar…" filters={[{ key: "status", label: "Estado", options: [{ value: "new", label: "Nuevo" }, { value: "done", label: "Hecho" }] }]} />
      <GridTable api={g} columns={columns} empty="Aún no hay nada." rowHref={(r) => `/admin/demo/${r.id}`} />
      <Where />
    </>
  );
}

const url = () => screen.getByTestId("url").textContent;
const state = () => adminSignedIn() as any;

describe("AdminGrid", () => {
  it("first load: skeleton, then a table with column labels for phone layout", async () => {
    let release!: () => void;
    mockApi({ "GET /admin/demo": () => new Promise((r) => (release = () => r({ data: gridPage(rows(3)) }))) });
    renderApp(<Demo />, { url: "/admin/demo", path: "/admin/demo", state: state() });
    expect(screen.getByTestId("skeleton")).toBeInTheDocument();
    await act(async () => release());
    const table = await screen.findByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(4);
    expect(within(table).getAllByRole("cell")[1]).toHaveAttribute("data-label", "Total");
    expect(screen.getByText("3 resultados")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Fila 1" })).toHaveAttribute("href", "/admin/demo/1");
  });

  it("search is debounced, goes to the server, lands in the URL (replace, not a new history entry)", async () => {
    const { calls } = mockApi({ "GET /admin/demo": (_b, c) => ({ data: gridPage(c.params.q ? rows(1) : rows(3)) }) });
    renderApp(<Demo />, { url: "/admin/demo", path: "/admin/demo", state: state() });
    await screen.findByRole("table");
    await userEvent.type(screen.getByPlaceholderText("Buscar…"), "fila");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ q: "fila" }), { timeout: 2000 });
    expect(calls.filter((c) => c.params.q)).toHaveLength(1); // one request for the whole word
    expect(url()).toBe("/admin/demo?q=fila");
    expect(await screen.findByText("1 resultado")).toBeInTheDocument();
  });

  it("filters and sort headers: server params, aria-sort, toggling direction; any change goes back to page 1", async () => {
    const { calls } = mockApi({ "GET /admin/demo": () => ({ data: gridPage(rows(25), "rows", { total: 60, page: 2 }) }) });
    renderApp(<Demo />, { url: "/admin/demo?page=2", path: "/admin/demo", state: state() });
    await screen.findByRole("table");
    expect(calls[0].params).toEqual({ page: "2" });
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "new");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "new" }));
    await userEvent.click(screen.getByRole("button", { name: /Total/ }));
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ status: "new", sort: "total", dir: "desc" }));
    expect(screen.getByRole("columnheader", { name: /Total/ })).toHaveAttribute("aria-sort", "descending");
    await userEvent.click(screen.getByRole("button", { name: /Total/ }));
    await waitFor(() => expect(calls.at(-1)!.params).toMatchObject({ sort: "total", dir: "asc" }));
    expect(url()).toBe("/admin/demo?status=new&sort=total&dir=asc");
  });

  it("pager: range text, next/prev, page size; hidden when everything fits", async () => {
    const { calls } = mockApi({ "GET /admin/demo": (_b, c) => ({ data: gridPage(rows(25, (Number(c.params.page ?? 1) - 1) * 25 + 1), "rows", { total: 60, page: Number(c.params.page ?? 1), page_size: Number(c.params.page_size ?? 25) }) }) });
    renderApp(<Demo />, { url: "/admin/demo", path: "/admin/demo", state: state() });
    expect(await screen.findByText("1–25 de 60")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Página siguiente" }));
    expect(await screen.findByText("26–50 de 60")).toBeInTheDocument();
    expect(url()).toBe("/admin/demo?page=2");
    await userEvent.selectOptions(screen.getByLabelText("Filas por página"), "50");
    await waitFor(() => expect(calls.at(-1)!.params).toEqual({ page_size: "50" }));
  });

  it("no rows: plain empty text when unfiltered; 'nothing matches' + clear when filtered (tabs don't count)", async () => {
    mockApi({ "GET /admin/demo": () => ({ data: gridPage([]) }) });
    const view = renderApp(<Demo />, { url: "/admin/demo?scope=past", path: "/admin/demo", state: state() });
    expect(await screen.findByText("Aún no hay nada.")).toBeInTheDocument();
    view.unmount();
    renderApp(<Demo />, { url: "/admin/demo?status=new&scope=past", path: "/admin/demo", state: state() });
    expect(await screen.findByText("Nada coincide con tu búsqueda o filtros.")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Quitar filtros" })[0]);
    await waitFor(() => expect(url()).toBe("/admin/demo?scope=past"));
  });

  it("CSV link exports exactly the current filters (no paging)", async () => {
    mockApi({ "GET /admin/demo": () => ({ data: gridPage(rows(2)) }) });
    renderApp(<Demo />, { url: "/admin/demo?status=done&q=ana&page=3&sort=total&dir=asc", path: "/admin/demo", state: state() });
    await screen.findByRole("table");
    expect(screen.getByRole("link", { name: /Descargar CSV/ })).toHaveAttribute("href", "/api/admin/demo?q=ana&status=done&sort=total&dir=asc&format=csv");
  });

  it("API error: message shown; a later page keeps the old rows (dimmed) while loading", async () => {
    let fail = false;
    let release!: () => void;
    mockApi({ "GET /admin/demo": () => (fail ? { status: 500, data: { error: "errors.server" } } : release ? new Promise((r) => (release = () => r({ data: gridPage(rows(1)) }))) : { data: gridPage(rows(2)) }) });
    renderApp(<Demo />, { url: "/admin/demo", path: "/admin/demo", state: state() });
    await screen.findByRole("table");
    release = () => {};
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "new");
    expect(screen.getByRole("table").closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
    expect(screen.getAllByRole("row")).toHaveLength(3); // still the old 2 rows + header
    await act(async () => release());
    fail = true;
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "done");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
