import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import type { AvailabilityResponse } from "@shared/api";
import { addMonths, dayPeriod, daysInMonth, monthRange, visitorTime, weekdayMon0 } from "@/lib/format";
import { SlotPicker } from "./SlotPicker";

// "Today" = Friday 4 Dec 2026, 10:00 in Mexico City.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-04T16:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

/** Mexico City is UTC-6: 10:00 local = 16:00Z. */
const at = (date: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8)), h + 6, m)).toISOString();
};
const avail = (days: Array<[string, string[]]>): AvailabilityResponse => ({ timezone: "America/Mexico_City", duration_min: 30, days: days.map(([date, times]) => ({ date, slots: times.map((x) => at(date, x)) })) });

const DEC = avail([
  ["2026-12-04", []],
  ["2026-12-05", []], // Saturday
  ["2026-12-07", ["10:00", "11:30", "16:00", "19:00"]],
  ["2026-12-08", ["09:00"]],
  ["2026-12-09", ["10:00", "10:30", "11:00", "11:30", "12:00", "12:30", "13:00", "13:30", "14:00"]],
]);

function Harness({ data, loading = false, onRange = () => {}, initial = null }: { data: AvailabilityResponse | null; loading?: boolean; onRange?: (from: string, days: number) => void; initial?: string | null }) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <SlotPicker availability={data} loading={loading} value={value} onChange={setValue} onRangeChange={onRange} />
      <div data-testid="value">{value ?? ""}</div>
    </>
  );
}

describe("format helpers", () => {
  it("month math, ranges and periods", () => {
    expect(addMonths("2026-12", 1)).toBe("2027-01");
    expect(addMonths("2027-01", -1)).toBe("2026-12");
    expect(daysInMonth("2028-02")).toBe(29);
    expect(weekdayMon0("2026-12-07")).toBe(0); // Monday
    expect(weekdayMon0("2026-12-06")).toBe(6); // Sunday
    expect(monthRange("2026-12", "2026-12-04")).toEqual({ from: "2026-12-04", days: 28 });
    expect(monthRange("2027-01", "2026-12-04")).toEqual({ from: "2027-01-01", days: 31 });
    expect([at("2026-12-07", "11:59"), at("2026-12-07", "12:00"), at("2026-12-07", "18:00")].map(dayPeriod)).toEqual(["morning", "afternoon", "evening"]);
  });
  it("visitor time only when it differs from Mexico City", () => {
    expect(visitorTime(at("2026-12-07", "11:00"), "America/Mexico_City")).toBeNull();
    expect(visitorTime(at("2026-12-07", "11:00"), "America/Monterrey")).toBeNull(); // same offset
    expect(visitorTime(at("2026-12-07", "11:00"), "Europe/Madrid")!.time).toMatch(/6:00/);
    expect(visitorTime(at("2026-12-07", "11:00"), "America/Los_Angeles")!.time).toMatch(/9:00/);
  });
});

describe("SlotPicker", () => {
  it("asks for the rest of the current month, then whole months; can't go before this month or beyond 3 months", () => {
    const onRange = vi.fn();
    render(<Harness data={DEC} onRange={onRange} />);
    expect(onRange).toHaveBeenLastCalledWith("2026-12-04", 28);
    expect(screen.getByText("Diciembre de 2026")).toBeInTheDocument(); // first letter only, not "De"
    expect(screen.getByRole("button", { name: "Mes anterior" })).toBeDisabled();
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByRole("button", { name: "Mes siguiente" }));
    expect(onRange).toHaveBeenLastCalledWith("2027-03-01", 31);
    expect(screen.getByRole("button", { name: "Mes siguiente" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Mes anterior" }));
    expect(onRange).toHaveBeenLastCalledWith("2027-02-01", 28);
  });

  it("calendar: bookable days are buttons, empty days disabled, first bookable day pre-selected", () => {
    render(<Harness data={DEC} />);
    const cal = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[0];
    const day = (n: number) => cal.querySelector<HTMLButtonElement>(`[data-date="2026-12-${String(n).padStart(2, "0")}"]`)!;
    expect(day(5)).toBeDisabled();
    expect(day(4)).toBeDisabled();
    expect(day(7)).toHaveAttribute("aria-selected", "true");
    expect(day(7)).toHaveAccessibleName(/4 horarios/);
    expect(day(8)).toHaveAccessibleName(/1 horario$/);
  });

  it("strip: only bookable days, 'Hoy'/'Mañana'-style labels, availability dots", () => {
    render(<Harness data={DEC} />);
    const strip = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[1];
    const opts = within(strip).getAllByRole("option");
    expect(opts.map((o) => o.dataset.date)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(opts[2].querySelectorAll("span.rounded-full")).toHaveLength(3); // 9 slots → 3 dots
    expect(opts[1].querySelectorAll("span.rounded-full")).toHaveLength(1);
  });

  it("times grouped Mañana / Tarde / Noche with counts; picking one reports the ISO and confirms it", async () => {
    render(<Harness data={DEC} />);
    expect(await screen.findByRole("listbox", { name: "Mañana" })).toBeInTheDocument();
    expect(within(screen.getByRole("listbox", { name: "Tarde" })).getAllByRole("option")).toHaveLength(1);
    expect(within(screen.getByRole("listbox", { name: "Noche" })).getAllByRole("option")).toHaveLength(1);
    await userEvent.click(await screen.findByRole("option", { name: /11:30/ }));
    expect(screen.getByTestId("value").textContent).toBe(at("2026-12-07", "11:30"));
    expect(screen.getByRole("option", { name: /11:30/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/Elegiste:/)).toHaveTextContent(/7 de diciembre/);
    expect(screen.getByText("Lunes, 7 de diciembre de 2026")).toBeInTheDocument();
  });

  it("selecting another day swaps the times", async () => {
    render(<Harness data={DEC} />);
    const strip = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[1];
    await userEvent.click(within(strip).getByRole("option", { name: /8 dic/ }));
    expect(await screen.findByRole("option", { name: /9:00/ })).toBeInTheDocument();
    expect(screen.queryByRole("listbox", { name: "Tarde" })).toBeNull();
  });

  it("arrow keys move between bookable days (and skip empty ones)", () => {
    render(<Harness data={DEC} />);
    const strip = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[1];
    const d7 = within(strip).getByRole("option", { name: /7 dic/ });
    d7.focus();
    fireEvent.keyDown(d7, { key: "ArrowRight" });
    expect(within(strip).getByRole("option", { name: /8 dic/ })).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(within(strip).getByRole("option", { name: /8 dic/ }));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
    expect(within(strip).getByRole("option", { name: /7 dic/ })).toHaveAttribute("aria-selected", "true");
    // Calendar: ↓ jumps a week to the next bookable day on/after it (none → stays).
    const cal = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[0];
    const c7 = cal.querySelector<HTMLButtonElement>('[data-date="2026-12-07"]')!;
    fireEvent.keyDown(c7, { key: "ArrowDown" });
    expect(c7).toHaveAttribute("aria-selected", "true");
  });

  it("keeps an already chosen slot's day selected (e.g. coming back from the next step)", async () => {
    render(<Harness data={DEC} initial={at("2026-12-09", "13:00")} />);
    const strip = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[1];
    expect(within(strip).getByRole("option", { name: /9 dic/ })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("option", { name: /^1:00/ })).toHaveAttribute("aria-selected", "true");
  });

  it("a month with no times left jumps to the next month once; later empty months offer 'Ver …'", () => {
    const onRange = vi.fn();
    const empty = avail([["2026-12-30", []], ["2026-12-31", []]]);
    const { rerender } = render(<Harness data={empty} onRange={onRange} />);
    expect(onRange).toHaveBeenLastCalledWith("2027-01-01", 31);
    rerender(<Harness data={avail([["2027-01-04", []]])} onRange={onRange} />);
    expect(screen.getByText("Ya no hay horarios en enero de 2027.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ver febrero de 2027/ }));
    expect(onRange).toHaveBeenLastCalledWith("2027-02-01", 28);
  });

  it("first load shows the skeleton; later loads keep the month visible, dimmed (no jump)", () => {
    const { rerender } = render(<Harness data={null} loading />);
    expect(screen.getByRole("status")).toHaveTextContent("Buscando horarios…");
    rerender(<Harness data={DEC} loading />);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[0].closest("[aria-busy]")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("button", { name: "Mes siguiente" })).toBeDisabled();
  });

  it("data from another month never shows in this month's calendar", () => {
    render(<Harness data={avail([["2027-01-04", ["10:00"]]])} loading />);
    expect(screen.getByRole("status")).toBeInTheDocument(); // treated as not loaded yet
  });

  it("visitors outside Mexico City see their own time under each slot and in the confirmation", async () => {
    const spy = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "Europe/Madrid" } as Intl.ResolvedDateTimeFormatOptions);
    render(<Harness data={DEC} />);
    expect(screen.getByText(/Debajo de cada hora ves la tuya/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("option", { name: /11:30/ }));
    expect(screen.getByText(/En tu zona horaria:/)).toHaveTextContent(/6:30/);
    spy.mockRestore();
  });

  it("times in the calendar layout and the strip share one selection (one component, two layouts)", async () => {
    render(<Harness data={DEC} />);
    const cal = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[0];
    await act(async () => fireEvent.click(cal.querySelector<HTMLButtonElement>('[data-date="2026-12-09"]')!));
    const strip = screen.getAllByRole("listbox", { name: "Elige fecha y hora" })[1];
    expect(within(strip).getByRole("option", { name: /9 dic/ })).toHaveAttribute("aria-selected", "true");
  });
});
