import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import "@/i18n";
import { addDays, todayLocal } from "@/lib/format";
import { SlotPicker } from "./SlotPicker";

const day = (date: string, slots: string[]) => ({ date, slots });

describe("SlotPicker", () => {
  it("can't go before today; next/prev move by two weeks", async () => {
    const onRange = vi.fn();
    render(<SlotPicker availability={{ timezone: "America/Mexico_City", duration_min: 30, days: [] }} loading={false} value={null} onChange={vi.fn()} onRangeChange={onRange} />);
    expect(onRange).toHaveBeenLastCalledWith(todayLocal());
    expect(screen.getByRole("button", { name: "Semana anterior" })).toBeDisabled();
    await userEvent.click(screen.getByRole("button", { name: "Semana siguiente" }));
    expect(onRange).toHaveBeenLastCalledWith(addDays(todayLocal(), 14));
    await userEvent.click(screen.getByRole("button", { name: "Semana anterior" }));
    expect(onRange).toHaveBeenLastCalledWith(todayLocal());
  });
  it("empty days are disabled; picks the first day with slots; selecting a time reports the ISO", async () => {
    const onChange = vi.fn();
    render(<SlotPicker availability={{ timezone: "America/Mexico_City", duration_min: 30, days: [day("2030-01-07", []), day("2030-01-08", ["2030-01-08T16:00:00.000Z", "2030-01-08T16:30:00.000Z"])] }} loading={false} value={null} onChange={onChange} onRangeChange={vi.fn()} />);
    const [first, second] = screen.getAllByRole("option").slice(0, 2);
    expect(first).toBeDisabled();
    expect(second).toHaveAttribute("aria-selected", "true");
    await userEvent.click(screen.getByRole("option", { name: /10:30/ }));
    expect(onChange).toHaveBeenCalledWith("2030-01-08T16:30:00.000Z");
  });
  it("no availability at all / loading states", () => {
    const { rerender } = render(<SlotPicker availability={{ timezone: "America/Mexico_City", duration_min: 30, days: [day("2030-01-07", [])] }} loading={false} value={null} onChange={vi.fn()} onRangeChange={vi.fn()} />);
    expect(screen.getByText(/No hay horarios disponibles/)).toBeInTheDocument();
    rerender(<SlotPicker availability={null} loading value={null} onChange={vi.fn()} onRangeChange={vi.fn()} />);
    expect(screen.getByText("Buscando horarios…")).toBeInTheDocument();
  });
});
