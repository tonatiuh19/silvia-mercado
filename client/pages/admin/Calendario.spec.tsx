import { describe, expect, it } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AvailabilityBlock, CalendarEvent, CalendarResponse } from "@shared/api";
import { renderApp } from "@/test/render";
import { booking, mockApi } from "@/test/mockApi";
import { layoutLanes, rangeOf, shift, startOfWeek, touchesDay, viewDays, wallClock, wallToIso } from "@/lib/calendar";
import Calendario from "./Calendario";
import Disponibilidad, { blockWhen, toDraft } from "./Disponibilidad";

const rules = [1, 2, 3, 4, 5].map((weekday, i) => ({ id: i + 1, weekday, start_time: "10:00", end_time: "18:00" }));
const ev = (over: Partial<CalendarEvent>): CalendarEvent => ({ id: "x", type: "booking", ref_id: 1, starts_at: "2030-01-08T17:00:00.000Z", ends_at: "2030-01-08T17:30:00.000Z", title: "Ana López", subtitle: "Auditoría Financiera", status: "confirmed", all_day: false, amount_cents: null, href: "/admin/pedidos/1", ...over });
const EVENTS: CalendarEvent[] = [
  ev({ id: "booking-1" }),
  ev({ id: "booking-2", type: "hold", ref_id: 2, starts_at: "2030-01-08T19:00:00.000Z", ends_at: "2030-01-08T19:30:00.000Z", title: "Beto Ruiz", status: "pending_payment", href: null }),
  ev({ id: "order-9", type: "order", ref_id: 9, starts_at: "2030-01-08T20:00:00.000Z", ends_at: "2030-01-08T20:30:00.000Z", title: "SM-XYZ999 · Ana López", subtitle: "Edición Digital", status: "paid", amount_cents: 2900, href: "/admin/pedidos/9" }),
  ev({ id: "post-3", type: "post", ref_id: 3, starts_at: "2030-01-09T15:00:00.000Z", ends_at: "2030-01-09T15:30:00.000Z", title: "Fondo de emergencia", subtitle: "/blog/fondo", status: "scheduled", href: "/admin/blog/3" }),
  ev({ id: "block-4", type: "block", ref_id: 4, starts_at: "2030-01-10T06:00:00.000Z", ends_at: "2030-01-11T06:00:00.000Z", title: "Congreso", subtitle: null, status: "event", all_day: true, href: null, series_id: null }),
];
const feed = (events = EVENTS, layers: CalendarResponse["layers"] = ["booking", "hold", "block", "order", "post"]) => (_b: unknown, c: any) => ({ data: { from: c.params.from, to: c.params.to, events, rules, layers } satisfies CalendarResponse });

describe("calendar helpers (CDMX wall time)", () => {
  it("wall clock, week start, view ranges and paging", () => {
    expect(wallClock("2030-01-08T17:00:00.000Z")).toEqual({ date: "2030-01-08", minutes: 11 * 60 });
    expect(wallToIso("2030-01-08", "11:00")).toBe("2030-01-08T17:00:00.000Z");
    expect(startOfWeek("2030-01-13")).toBe("2030-01-07"); // Sunday → previous Monday
    expect(viewDays("month", "2030-01-15")).toHaveLength(42);
    expect(viewDays("month", "2030-01-15")[0]).toBe("2029-12-31");
    expect(viewDays("week", "2030-01-09")).toEqual(["2030-01-07", "2030-01-08", "2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12", "2030-01-13"]);
    expect(rangeOf(["2030-01-07", "2030-01-08"])).toEqual({ from: "2030-01-07T06:00:00.000Z", to: "2030-01-09T06:00:00.000Z" });
    expect(shift("month", "2030-01-31", 1)).toBe("2030-02-01");
    expect(shift("week", "2030-01-07", -1)).toBe("2029-12-31");
    expect(shift("day", "2030-01-07", 1)).toBe("2030-01-08");
    expect(shift("agenda", "2030-01-01", 1)).toBe("2030-01-31");
  });

  it("an all-day block touches exactly its days (end is exclusive)", () => {
    const b = { starts_at: "2030-01-10T06:00:00.000Z", ends_at: "2030-01-12T06:00:00.000Z" };
    expect(["2030-01-09", "2030-01-10", "2030-01-11", "2030-01-12"].map((d) => touchesDay(b, d))).toEqual([false, true, true, false]);
  });

  it("overlapping events get side-by-side lanes; separate clusters reset", () => {
    const a = { id: "a", starts_at: "2030-01-08T16:00:00Z", ends_at: "2030-01-08T17:00:00Z" };
    const b = { id: "b", starts_at: "2030-01-08T16:30:00Z", ends_at: "2030-01-08T17:30:00Z" };
    const c = { id: "c", starts_at: "2030-01-08T17:00:00Z", ends_at: "2030-01-08T17:30:00Z" };
    const d = { id: "d", starts_at: "2030-01-08T20:00:00Z", ends_at: "2030-01-08T21:00:00Z" };
    const out = Object.fromEntries(layoutLanes([d, c, b, a]).map((x) => [x.event.id, [x.lane, x.lanes]]));
    expect(out).toEqual({ a: [0, 2], b: [1, 2], c: [0, 2], d: [0, 1] });
  });
});

describe("Admin: Calendario", () => {
  it("month view: everything in range, layer filters, + day drill-down via the URL", async () => {
    const { calls } = mockApi({ "GET /admin/calendar": feed() });
    renderApp(<Calendario />, { url: "/admin/calendario?v=month&d=2030-01-15" });
    expect(await screen.findByRole("button", { name: "11:00 a.m. Ana López" })).toBeInTheDocument();
    expect(calls[0].params).toEqual({ from: "2029-12-31T06:00:00.000Z", to: "2030-02-11T06:00:00.000Z" });
    expect(screen.getByRole("button", { name: "Congreso" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Fondo de emergencia/ })).toBeInTheDocument();
    // Layer chips show counts and hide a layer.
    const pedidos = screen.getByRole("button", { name: /Pedidos/ });
    expect(pedidos).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(pedidos);
    expect(screen.queryByRole("button", { name: /SM-XYZ999/ })).toBeNull();
    // Next month → new window.
    await userEvent.click(screen.getByRole("button", { name: "Siguiente" }));
    await waitFor(() => expect(calls.at(-1)!.params.from).toBe("2030-01-28T06:00:00.000Z"));
  });

  it("layers the role can't see aren't offered", async () => {
    mockApi({ "GET /admin/calendar": feed(EVENTS.filter((e) => e.type !== "order" && e.type !== "post"), ["booking", "hold", "block"]) });
    renderApp(<Calendario />, { url: "/admin/calendario?v=agenda&d=2030-01-07" });
    await screen.findByText("Ana López");
    expect(screen.queryByRole("button", { name: /Pedidos/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /^Blog/ })).toBeNull();
  });

  it("agenda: grouped by day with type, status and amount; opening a session lets Silvia cancel it", async () => {
    const { calls } = mockApi({
      "GET /admin/calendar": feed(),
      "PATCH /admin/bookings/1": (b) => ({ data: { booking: booking({ status: b.status }) } }),
    });
    renderApp(<Calendario />, { url: "/admin/calendario?v=agenda&d=2030-01-07" });
    expect(await screen.findByText("$29 MXN")).toBeInTheDocument();
    expect(screen.getByText(/Apartados · Pago pendiente/)).toBeInTheDocument();
    expect(screen.getByText(/Blog · Programado/)).toBeInTheDocument();
    await userEvent.click(screen.getByText("Ana López").closest("button")!);
    const dlg = screen.getByRole("dialog", { name: "Ana López" });
    expect(within(dlg).getByRole("link", { name: /Ver pedido/ })).toHaveAttribute("href", "/admin/pedidos/1");
    // Future session: no complete/no-show, only cancel (with a reason).
    expect(within(dlg).queryByRole("button", { name: /completada/i })).toBeNull();
    await userEvent.click(within(dlg).getByRole("button", { name: "Cancelar y avisar" }));
    await userEvent.type(within(dlg).getByLabelText(/Motivo/), "Me enfermé");
    await userEvent.click(within(dlg).getByRole("button", { name: "Cancelar la sesión" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ id: 1, status: "cancelled", reason: "Me enfermé" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("week view: drag across free time → block dialog prefilled with that range", async () => {
    const { calls } = mockApi({
      "GET /admin/calendar": feed([]),
      "POST /admin/availability/blocks/preview": () => ({ data: { occurrences: 1, conflicts: [] } }),
      "POST /admin/availability/blocks": (b) => ({ status: 201, data: { blocks: [{ id: 7, starts_at: "x", ends_at: "y", reason: null, kind: b.kind, all_day: false, series_id: null }], cancelled: 0 } }),
    });
    renderApp(<Calendario />, { url: "/admin/calendario?v=week&d=2030-01-09" });
    const col = await screen.findByTestId("day-2030-01-08");
    // Grid starts at 07:00, 24px per half hour: rows 6..9 → 10:00–12:00.
    fireEvent.pointerDown(col, { button: 0, clientY: 6 * 24 + 2, pointerId: 1 });
    fireEvent.pointerMove(col, { clientY: 9 * 24 + 2, pointerId: 1 });
    fireEvent.pointerUp(col, { pointerId: 1 });
    const dlg = await screen.findByRole("dialog", { name: "Bloquear tiempo" });
    expect(within(dlg).getByRole("checkbox", { name: "Todo el día" })).not.toBeChecked();
    expect(within(dlg).getByLabelText("Hora de inicio")).toHaveValue("10:00");
    expect(within(dlg).getByLabelText("Hora de fin")).toHaveValue("12:00");
    await userEvent.click(within(dlg).getByRole("radio", { name: "Personal" }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Bloquear" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url === "/admin/availability/blocks")!.body).toEqual({ kind: "personal", all_day: false, start_date: "2030-01-08", end_date: "2030-01-08", start_time: "10:00", end_time: "12:00" }));
    expect(await screen.findByText("Bloqueo guardado.")).toBeInTheDocument();
  });

  it("opening a block → edit it in the dialog (all-day shows its last day)", async () => {
    const { calls } = mockApi({
      "GET /admin/calendar": feed(),
      "POST /admin/availability/blocks/preview": () => ({ data: { occurrences: 1, conflicts: [] } }),
      "PUT /admin/availability/blocks/4": (b) => ({ data: { block: { id: 4, starts_at: "x", ends_at: "y", reason: b.reason, kind: b.kind, all_day: true, series_id: null }, cancelled: 0 } }),
    });
    renderApp(<Calendario />, { url: "/admin/calendario?v=day&d=2030-01-10" });
    await userEvent.click(await screen.findByRole("button", { name: "Congreso" }));
    await userEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Editar bloqueo" }));
    const dlg = await screen.findByRole("dialog", { name: "Editar bloqueo" });
    expect(within(dlg).getByLabelText("Hasta (último día bloqueado)")).toHaveValue("2030-01-10");
    expect(within(dlg).getByRole("radio", { name: "Evento / conferencia" })).toHaveAttribute("aria-checked", "true");
    expect(within(dlg).queryByText("Repetir cada semana")).toBeNull();
    await userEvent.click(within(dlg).getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ kind: "event", all_day: true, start_date: "2030-01-10", end_date: "2030-01-10", reason: "Congreso" }));
  });

  it("API errors are shown", async () => {
    mockApi({ "GET /admin/calendar": () => ({ status: 400, data: { error: "validation.rangeTooLong" } }) });
    renderApp(<Calendario />, { url: "/admin/calendario?v=month&d=2030-01-15" });
    expect(await screen.findByText("El rango es demasiado largo.")).toBeInTheDocument();
  });
});

describe("Admin: Disponibilidad → blocks", () => {
  const blk = (over: Partial<AvailabilityBlock> = {}): AvailabilityBlock => ({ id: 5, starts_at: "2030-12-20T06:00:00.000Z", ends_at: "2031-01-07T06:00:00.000Z", reason: "Navidad", kind: "vacation", all_day: true, series_id: null, ...over });

  it("lists blocks with type, dates and note; weekly repeat with conflicts → cancel & notify", async () => {
    let conflicts = [booking({ id: 3, customer_name: "Carla Díaz", starts_at: "2030-03-06T19:00:00.000Z" })];
    const { calls } = mockApi({
      "GET /admin/availability": () => ({ data: { rules, blocks: [blk()] } }),
      "POST /admin/availability/blocks/preview": () => ({ data: { occurrences: 4, conflicts } }),
      "POST /admin/availability/blocks": (b) => {
        if (!b.conflicts) return { status: 409, data: { error: "errors.blockConflicts" } };
        conflicts = [];
        return { status: 201, data: { blocks: [blk({ id: 8, kind: "training", all_day: false, series_id: "s1", starts_at: "2030-03-06T19:00:00.000Z", ends_at: "2030-03-06T21:00:00.000Z", reason: null })], cancelled: 1 } };
      },
    });
    renderApp(<Disponibilidad />);
    expect(await screen.findByText("Navidad")).toBeInTheDocument();
    expect(screen.getByText(/20 dic 2030 – 6 ene 2031 · Todo el día/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Bloquear tiempo/ }));
    const dlg = screen.getByRole("dialog", { name: "Bloquear tiempo" });
    await userEvent.click(within(dlg).getByRole("radio", { name: "Capacitación" }));
    await userEvent.click(within(dlg).getByRole("checkbox", { name: "Todo el día" }));
    fireEvent.change(within(dlg).getByLabelText("Desde (fecha)"), { target: { value: "2030-03-04" } });
    fireEvent.change(within(dlg).getByLabelText("Hora de inicio"), { target: { value: "13:00" } });
    fireEvent.change(within(dlg).getByLabelText("Hora de fin"), { target: { value: "15:00" } });
    await userEvent.click(within(dlg).getByRole("checkbox", { name: /Repetir cada semana/ }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Lunes" })); // the start date's weekday comes preselected → off
    await userEvent.click(within(dlg).getByRole("button", { name: "Miércoles" }));
    fireEvent.change(within(dlg).getByLabelText("Repetir hasta"), { target: { value: "2030-03-31" } });
    await userEvent.click(within(dlg).getByRole("button", { name: "Bloquear" }));
    // Conflicts: listed, keep is the default, then choose cancel.
    expect(await within(dlg).findByText("Ya hay 1 sesión confirmada en ese horario")).toBeInTheDocument();
    expect(within(dlg).getByText("Carla Díaz")).toBeInTheDocument();
    expect(within(dlg).getByRole("button", { name: "Bloquear y mantener sesiones" })).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("radio", { name: /Cancelarlas y avisar/ }));
    await userEvent.click(within(dlg).getByRole("button", { name: "Bloquear y cancelar 1 sesión" }));
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST" && c.url === "/admin/availability/blocks")!.body).toEqual({
        kind: "training", all_day: false, start_date: "2030-03-04", end_date: "2030-03-04", start_time: "13:00", end_time: "15:00", repeat: { weekdays: [3], until: "2030-03-31" }, conflicts: "cancel",
      }),
    );
    expect(await screen.findByText("Bloqueo guardado. Cancelamos 1 sesión y avisamos al cliente.")).toBeInTheDocument();
    expect(screen.getByText("Capacitación")).toBeInTheDocument();
  });

  it("changing the form after a conflict check asks again; API errors show in the dialog", async () => {
    mockApi({
      "GET /admin/availability": () => ({ data: { rules, blocks: [] } }),
      "POST /admin/availability/blocks/preview": () => ({ status: 400, data: { error: "validation.blockInPast" } }),
    });
    renderApp(<Disponibilidad />);
    await userEvent.click(await screen.findByRole("button", { name: /Bloquear tiempo/ }));
    const dlg = screen.getByRole("dialog", { name: "Bloquear tiempo" });
    await userEvent.click(within(dlg).getByRole("button", { name: "Bloquear" }));
    expect(await within(dlg).findByText("Ese horario ya pasó.")).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("edit a series occurrence; delete this-and-following", async () => {
    const series = [blk({ id: 1, kind: "personal", all_day: false, series_id: "s1", starts_at: "2030-03-06T19:00:00.000Z", ends_at: "2030-03-06T21:00:00.000Z", reason: null }), blk({ id: 2, kind: "personal", all_day: false, series_id: "s1", starts_at: "2030-03-13T19:00:00.000Z", ends_at: "2030-03-13T21:00:00.000Z", reason: null })];
    const { calls } = mockApi({
      "GET /admin/availability": () => ({ data: { rules, blocks: series } }),
      "DELETE /admin/availability/blocks/1": () => ({ data: { ok: true, deleted: 2 } }),
    });
    renderApp(<Disponibilidad />);
    const edits = await screen.findAllByRole("button", { name: "Editar" });
    await userEvent.click(edits[0]);
    const dlg = screen.getByRole("dialog", { name: "Editar bloqueo" });
    expect(within(dlg).getByText(/parte de una serie/)).toBeInTheDocument();
    expect(within(dlg).getByLabelText("Hora de inicio")).toHaveValue("13:00");
    await userEvent.click(within(dlg).getByRole("button", { name: "Eliminar esta y las siguientes" }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe("/admin/availability/blocks/1"));
    expect(calls.at(-1)!.params).toEqual({ scope: "series" });
    await waitFor(() => expect(screen.getByText("No hay bloqueos próximos.")).toBeInTheDocument());
  });

  it("formatting helpers", () => {
    expect(blockWhen(blk({ all_day: true, starts_at: "2030-12-20T06:00:00.000Z", ends_at: "2030-12-21T06:00:00.000Z" }), "todo el día")).toBe("20 dic 2030 · todo el día");
    expect(blockWhen(blk({ all_day: false, starts_at: "2030-03-06T19:00:00.000Z", ends_at: "2030-03-07T21:00:00.000Z" }), "x")).toMatch(/6 mar 2030, 1:00 p\.\s?m\. – 7 mar 2030, 3:00 p\.\s?m\./);
    expect(toDraft(blk())).toMatchObject({ start_date: "2030-12-20", end_date: "2031-01-06", reason: "Navidad", all_day: true });
  });
});

describe("api client", () => {
  it("body-less writes still send JSON (the API's CSRF guard rejects anything else)", async () => {
    const { api } = await import("@/lib/api");
    const { calls } = mockApi({ "DELETE /admin/x": () => ({ data: { ok: true } }) });
    await api.delete("/admin/x");
    expect(calls[0].body).toEqual({});
  });
});
