import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi } from "@/test/mockApi";
import Reserva from "./Reserva";

// The slot picker shows the current month: pin "today" so the January 2030 fixtures are in view.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-01-05T16:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const booking = { id: 1, user_id: 1, product_id: 4, product_name: "Auditoría Financiera", order_id: 1, starts_at: "2030-01-08T17:00:00.000Z", ends_at: "2030-01-08T17:30:00.000Z", status: "confirmed", goal: null, meeting_url: "https://meet.example.com/x", reschedule_count: 0, created_at: "" };
const NEW = "2030-01-09T18:00:00.000Z";

describe("Booking self-service", () => {
  it("reschedules to a new slot", async () => {
    const { calls } = mockApi({
      "GET /bookings/manage/tok": () => ({ data: { booking, can_change: true, min_notice_hours: 24 } }),
      "GET /bookings/manage/tok/availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 30, days: [{ date: "2030-01-09", slots: [NEW] }] } }),
      "POST /bookings/manage/tok/reschedule": () => ({ data: { booking: { ...booking, starts_at: NEW, reschedule_count: 1 } } }),
    });
    renderApp(<Reserva />, { url: "/reserva/tok", path: "/reserva/:token" });
    expect(await screen.findByRole("heading", { name: "Auditoría Financiera" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Entrar a la videollamada/ })).toHaveAttribute("href", "https://meet.example.com/x");
    await userEvent.click(screen.getByRole("button", { name: /Reprogramar/ }));
    await userEvent.click(await screen.findByRole("option", { name: /12:00/ }));
    await userEvent.click(screen.getByRole("button", { name: "Confirmar nueva fecha" }));
    expect(await screen.findByText(/Tu sesión cambió de fecha/)).toBeInTheDocument();
    expect(calls.at(-1)!.body).toEqual({ starts_at: NEW });
  });

  it("explains when it's too late to change", async () => {
    mockApi({ "GET /bookings/manage/tok": () => ({ data: { booking, can_change: false, min_notice_hours: 24 } }) });
    renderApp(<Reserva />, { url: "/reserva/tok", path: "/reserva/:token" });
    expect(await screen.findByText(/Faltan menos de 24 horas/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Reprogramar/ })).not.toBeInTheDocument();
  });

  it("cancels with a reason", async () => {
    const { calls } = mockApi({
      "GET /bookings/manage/tok": () => ({ data: { booking, can_change: true, min_notice_hours: 24 } }),
      "POST /bookings/manage/tok/cancel": () => ({ data: { booking: { ...booking, status: "cancelled" } } }),
    });
    renderApp(<Reserva />, { url: "/reserva/tok", path: "/reserva/:token" });
    await userEvent.click(await screen.findByRole("button", { name: "Cancelar sesión" }));
    await userEvent.type(screen.getByLabelText(/Motivo/), "Viaje");
    await userEvent.click(screen.getByRole("button", { name: "Sí, cancelar" }));
    expect(await screen.findByText(/Tu sesión fue cancelada/)).toBeInTheDocument();
    expect(calls.at(-1)!.body).toEqual({ reason: "Viaje" });
  });

  it("unknown link", async () => {
    mockApi({});
    renderApp(<Reserva />, { url: "/reserva/nope", path: "/reserva/:token" });
    expect(await screen.findByText("No encontramos esta sesión")).toBeInTheDocument();
  });
});
