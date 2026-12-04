import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Globe } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AvailabilityResponse } from "@shared/api";
import { cn } from "@/lib/cn";
import { addDays, dayParts, formatTime, formatWhen, todayLocal } from "@/lib/format";
import { Spinner } from "@/components/site/primitives";

const WINDOW_DAYS = 14;

/**
 * Two-week slot picker: day chips in a 7-column grid (two rows), times in a wrapping grid.
 * Nothing scrolls sideways at any width. Parent owns loading (Redux) through `onRangeChange`.
 */
export function SlotPicker({
  availability,
  loading,
  value,
  onChange,
  onRangeChange,
}: {
  availability: AvailabilityResponse | null;
  loading: boolean;
  value: string | null;
  onChange: (iso: string) => void;
  onRangeChange: (from: string) => void;
}) {
  const { t } = useTranslation();
  const today = todayLocal();
  const [from, setFrom] = useState(today);
  const days = availability?.days ?? [];
  const firstWithSlots = useMemo(() => days.find((d) => d.slots.length)?.date ?? null, [days]);
  const [day, setDay] = useState<string | null>(null);

  useEffect(() => {
    onRangeChange(from);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from]);

  useEffect(() => {
    // Keep the chosen slot's day selected; otherwise jump to the first day with times.
    const valueDay = value ? days.find((d) => d.slots.includes(value))?.date : null;
    setDay(valueDay ?? firstWithSlots);
  }, [days, firstWithSlots, value]);

  const selected = days.find((d) => d.date === day);
  const anySlots = days.some((d) => d.slots.length);

  return (
    <div className="min-w-0 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-border transition hover:ring-pink disabled:opacity-40" onClick={() => setFrom(addDays(from, -WINDOW_DAYS))} disabled={from <= today || loading} aria-label={t("checkout.prevWeek")}>
          <ChevronLeft className="h-5 w-5" />
        </button>
        <p className="flex min-w-0 items-center gap-1.5 text-center text-xs text-slate-500">
          <Globe className="h-3.5 w-3.5 shrink-0" />
          <span>{t("checkout.timezoneNote")}</span>
        </p>
        <button type="button" className="grid h-10 w-10 place-items-center rounded-full ring-1 ring-border transition hover:ring-pink disabled:opacity-40" onClick={() => setFrom(addDays(from, WINDOW_DAYS))} disabled={loading} aria-label={t("checkout.nextWeek")}>
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {loading ? (
        <p className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500" aria-live="polite">
          <Spinner className="h-4 w-4" /> {t("checkout.loadingSlots")}
        </p>
      ) : !anySlots ? (
        <p className="rounded-2xl bg-secondary p-5 text-center text-sm text-navy-950">{t("checkout.noSlots")}</p>
      ) : (
        <>
          <div className="slot-days" role="listbox" aria-label={t("checkout.chooseDate")}>
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {days.map((d) => {
                const p = dayParts(d.date);
                const empty = !d.slots.length;
                return (
                  <button
                    key={d.date}
                    type="button"
                    role="option"
                    aria-selected={day === d.date}
                    disabled={empty}
                    onClick={() => setDay(d.date)}
                    className={cn("flex min-w-0 flex-col items-center rounded-xl px-0.5 py-2 text-center ring-1 ring-border transition sm:rounded-2xl sm:py-2.5", day === d.date ? "bg-navy text-white ring-navy" : "bg-white hover:ring-pink", empty && "opacity-35")}
                  >
                    <span className="text-[10px] font-semibold uppercase sm:text-[11px]">{p.weekday}</span>
                    <span className="font-display text-lg font-bold leading-tight sm:text-xl">{p.day}</span>
                    <span className="text-[10px] sm:text-[11px]">{p.month}</span>
                  </button>
                );
              })}
            </div>
          </div>
          {selected?.slots.length ? (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="listbox" aria-label={selected.date}>
              {selected.slots.map((s) => (
                <button key={s} type="button" role="option" aria-selected={value === s} onClick={() => onChange(s)} className={cn("min-h-11 rounded-xl px-2 py-2.5 text-sm font-semibold ring-1 ring-border transition", value === s ? "bg-pink text-navy-950 ring-pink" : "bg-white text-navy-950 hover:ring-pink")}>
                  {formatTime(s)}
                </button>
              ))}
            </div>
          ) : (
            <p className="text-center text-sm text-slate-500">{t("checkout.noSlotsDay")}</p>
          )}
        </>
      )}
      {value ? (
        <p className="rounded-2xl bg-pink-tint px-4 py-3 text-sm font-medium text-navy-950" aria-live="polite">
          {t("checkout.selected", { when: formatWhen(value) })}
        </p>
      ) : null}
    </div>
  );
}
