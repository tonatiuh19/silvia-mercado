import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Check, ChevronLeft, ChevronRight, Globe, Moon, Sun, Sunrise, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { AvailabilityResponse } from "@shared/api";
import { cn } from "@/lib/cn";
import { addDays, addMonths, capFirst, dayParts, daysInMonth, dayPeriod, formatTime, formatWhen, monthLabel, monthOf, monthRange, todayLocal, visitorTime, weekdayMon0 } from "@/lib/format";
import { SlotPickerSkeleton } from "@/components/ui/Skeleton";

/** How far ahead the month arrows go (the API also enforces booking_max_days_ahead). */
const MAX_MONTHS_AHEAD = 3;
const PERIODS: Array<{ key: "morning" | "afternoon" | "evening"; icon: LucideIcon }> = [
  { key: "morning", icon: Sunrise },
  { key: "afternoon", icon: Sun },
  { key: "evening", icon: Moon },
];

/** 1–3 dots: how open a day is. */
const dotsFor = (n: number) => (n >= 8 ? 3 : n >= 4 ? 2 : 1);

/**
 * Adaptive date & time picker (container query, so it fits wherever it's placed):
 *  - wide (≥ 42rem of room): month calendar on the left, the day's times grouped by period on the right;
 *  - narrow: a swipeable strip of bookable days only, times below.
 * One month is fetched at a time via `onRangeChange(from, days)`; while the next month loads the
 * current one stays on screen, dimmed (no jump). Arrow keys move between days.
 * Times are Mexico City; visitors in another timezone also see their own time.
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
  onRangeChange: (from: string, days: number) => void;
}) {
  const { t } = useTranslation();
  const today = todayLocal();
  const thisMonth = monthOf(today);
  const lastMonth = addMonths(thisMonth, MAX_MONTHS_AHEAD);
  const [month, setMonth] = useState(() => (value ? monthOf(value.slice(0, 10)) : thisMonth));
  const [day, setDay] = useState<string | null>(null);
  const autoAdvanced = useRef(false);
  const stripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const r = monthRange(month, today);
    onRangeChange(r.from, r.days);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month]);

  // Only trust data that belongs to the month on screen.
  const days = useMemo(() => (availability?.days ?? []).filter((d) => monthOf(d.date) === month), [availability, month]);
  const bookable = useMemo(() => days.filter((d) => d.slots.length), [days]);
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d.slots])), [days]);
  const hasData = days.length > 0;
  const firstLoad = loading && !hasData;

  // The month ran out of times (e.g. the last days of the month): open the next one, once.
  useEffect(() => {
    if (!loading && hasData && !bookable.length && !autoAdvanced.current && month === thisMonth && !value) {
      autoAdvanced.current = true;
      setMonth(addMonths(month, 1));
    }
  }, [loading, hasData, bookable.length, month, thisMonth, value]);

  // Keep the chosen slot's day selected; otherwise the first bookable day of the month.
  useEffect(() => {
    const valueDay = value ? bookable.find((d) => d.slots.includes(value))?.date : null;
    setDay((cur) => valueDay ?? (cur && byDate.get(cur)?.length ? cur : (bookable[0]?.date ?? null)));
  }, [bookable, byDate, value]);

  // Strip: bring the selected day into view.
  useEffect(() => {
    if (!day) return;
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-date="${day}"]`);
    el?.scrollIntoView?.({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [day]);

  const slots = (day && byDate.get(day)) || [];
  const groups = PERIODS.map((p) => ({ ...p, slots: slots.filter((s) => dayPeriod(s) === p.key) })).filter((g) => g.slots.length);
  const local = value ? visitorTime(value) : slots[0] ? visitorTime(slots[0]) : null;

  /** Arrow keys between bookable days (calendar: ↑/↓ = a week; strip: ←/→). */
  const onDayKey = (e: KeyboardEvent<HTMLButtonElement>, date: string) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    const dates = bookable.map((d) => d.date);
    let target: string | undefined;
    if (Math.abs(step) === 1) target = dates[dates.indexOf(date) + step];
    else {
      const want = addDays(date, step);
      target = step > 0 ? dates.find((d) => d >= want) : [...dates].reverse().find((d) => d <= want);
    }
    if (!target) return;
    setDay(target);
    (e.currentTarget.closest("[data-days]")?.querySelector<HTMLElement>(`[data-date="${target}"]`) ?? null)?.focus();
  };

  const header = (
    <div className="flex items-center justify-between gap-2">
      <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full ring-1 ring-border transition hover:ring-pink disabled:opacity-30" onClick={() => setMonth(addMonths(month, -1))} disabled={month <= thisMonth || loading} aria-label={t("checkout.prevMonth")}>
        <ChevronLeft className="h-5 w-5" />
      </button>
      <p className="min-w-0 text-center font-display text-lg font-semibold text-navy-950" aria-live="polite">
        {capFirst(monthLabel(month))}
      </p>
      <button type="button" className="grid h-10 w-10 shrink-0 place-items-center rounded-full ring-1 ring-border transition hover:ring-pink disabled:opacity-30" onClick={() => setMonth(addMonths(month, 1))} disabled={month >= lastMonth || loading} aria-label={t("checkout.nextMonth")}>
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );

  // ── Month calendar (wide) ──
  const lead = weekdayMon0(`${month}-01`);
  const calendarDays = Array.from({ length: daysInMonth(month) }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`);
  const calendar = (
    <div className="hidden @2xl:block" data-days>
      <div className="grid grid-cols-7 pb-2 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-400" aria-hidden>
        {(t("checkout.weekdaysShort", { returnObjects: true }) as string[]).map((w, i) => (
          <span key={i}>{w}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1" role="listbox" aria-label={t("checkout.chooseDate")}>
        {Array.from({ length: lead }, (_, i) => (
          <span key={`b${i}`} aria-hidden />
        ))}
        {calendarDays.map((date) => {
          const n = byDate.get(date)?.length ?? 0;
          const selected = day === date;
          return (
            <button
              key={date}
              type="button"
              role="option"
              data-date={date}
              aria-selected={selected}
              aria-label={`${dayParts(date).weekday} ${Number(date.slice(8))}${n ? `, ${t("checkout.slotsCount", { count: n })}` : ""}`}
              disabled={!n}
              tabIndex={selected ? 0 : -1}
              onClick={() => setDay(date)}
              onKeyDown={(e) => onDayKey(e, date)}
              className={cn(
                "relative grid aspect-square place-items-center rounded-2xl text-sm font-semibold transition",
                selected ? "bg-navy text-white shadow-lg shadow-navy/25" : n ? "bg-navy-tint text-navy-950 hover:bg-white hover:ring-2 hover:ring-pink" : "text-slate-300",
                date === today && !selected && "ring-2 ring-pink/60",
              )}
            >
              {Number(date.slice(8))}
              {n ? <span aria-hidden className={cn("absolute bottom-1.5 h-1 w-1 rounded-full", selected ? "bg-pink" : "bg-navy/60")} /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );

  // ── Day strip (narrow): bookable days only ──
  const relLabel = (date: string) => (date === today ? t("checkout.today") : date === addDays(today, 1) ? t("checkout.tomorrow") : dayParts(date).weekday);
  const strip = (
    <div className="slot-strip @2xl:hidden" data-days>
      <div ref={stripRef} className="slot-strip-track" role="listbox" aria-label={t("checkout.chooseDate")}>
        {bookable.map((d) => {
          const p = dayParts(d.date);
          const selected = day === d.date;
          return (
            <button
              key={d.date}
              type="button"
              role="option"
              data-date={d.date}
              aria-selected={selected}
              aria-label={`${p.weekday} ${p.day} ${p.month}, ${t("checkout.slotsCount", { count: d.slots.length })}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setDay(d.date)}
              onKeyDown={(e) => onDayKey(e, d.date)}
              className={cn("slot-strip-day", selected ? "bg-navy text-white shadow-lg shadow-navy/25 ring-navy" : "bg-white text-navy-950 ring-border hover:ring-pink")}
            >
              <span className={cn("text-[11px] font-semibold uppercase", selected ? "text-pink" : "text-slate-500")}>{relLabel(d.date)}</span>
              <span className="font-display text-2xl font-bold leading-none">{p.day}</span>
              <span className="text-[11px]">{p.month}</span>
              <span aria-hidden className="mt-1 flex gap-0.5">
                {Array.from({ length: dotsFor(d.slots.length) }, (_, i) => (
                  <span key={i} className={cn("h-1 w-1 rounded-full", selected ? "bg-pink" : "bg-navy/50")} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  // ── Times for the selected day ──
  const times = (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div key={day ?? "none"} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.18 }} className="min-w-0 space-y-4">
        {day ? <p className="text-sm font-semibold text-navy-950">{capFirst(formatWhen(`${day}T18:00:00Z`).split(",").slice(0, 2).join(","))}</p> : null}
        {groups.map((g) => (
          <div key={g.key}>
            <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
              <g.icon className="h-3.5 w-3.5" aria-hidden /> {t(`checkout.period.${g.key}`)} <span className="font-normal normal-case tracking-normal text-slate-400">· {g.slots.length}</span>
            </p>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2" role="listbox" aria-label={t(`checkout.period.${g.key}`)}>
              {g.slots.map((s) => {
                const on = value === s;
                const mine = visitorTime(s);
                return (
                  <button
                    key={s}
                    type="button"
                    role="option"
                    aria-selected={on}
                    onClick={() => onChange(s)}
                    className={cn("relative flex min-h-11 flex-col items-center justify-center rounded-xl px-2 py-2 text-sm font-semibold ring-1 transition active:scale-[0.97]", on ? "bg-pink text-navy-950 shadow-md shadow-pink/30 ring-pink" : "bg-white text-navy-950 ring-border hover:-translate-y-0.5 hover:ring-pink")}
                  >
                    {on ? (
                      <span aria-hidden className="absolute -right-1.5 -top-1.5 grid h-5 w-5 place-items-center rounded-full bg-navy text-white ring-2 ring-white">
                        <Check className="h-3 w-3" />
                      </span>
                    ) : null}
                    {formatTime(s)}
                    {mine ? <span className="text-[10px] font-medium opacity-70">{mine.time}</span> : null}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </motion.div>
    </AnimatePresence>
  );

  return (
    <div className="@container min-w-0 space-y-4">
      {header}

      {firstLoad ? (
        <SlotPickerSkeleton label={t("checkout.loadingSlots")} />
      ) : !bookable.length && !loading ? (
        <div className="rounded-2xl bg-secondary p-6 text-center">
          <p className="text-sm text-navy-950">{t("checkout.noSlotsMonth", { month: monthLabel(month) })}</p>
          {month < lastMonth ? (
            <button type="button" className="mt-3 inline-flex items-center gap-1 rounded-full bg-navy px-4 py-2 text-sm font-semibold text-white" onClick={() => setMonth(addMonths(month, 1))}>
              {t("checkout.seeMonth", { month: monthLabel(addMonths(month, 1)) })} <ChevronRight className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      ) : (
        <div className={cn("grid gap-5 transition-opacity @2xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @2xl:gap-7", loading && "pointer-events-none opacity-50")} aria-busy={loading}>
          {calendar}
          {strip}
          {times}
        </div>
      )}

      <p className="flex items-center gap-1.5 text-xs text-slate-500">
        <Globe className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>
          {t("checkout.timezoneNote")}
          {local ? ` ${t("checkout.localHint", { zone: local.zone })}` : ""}
        </span>
      </p>

      {value ? (
        <p className="rounded-2xl bg-pink-tint px-4 py-3 text-sm font-medium text-navy-950" aria-live="polite">
          {t("checkout.selected", { when: formatWhen(value) })}
          {visitorTime(value) ? <span className="block text-xs font-normal text-slate-600">{t("checkout.selectedLocal", { time: visitorTime(value)!.time, zone: visitorTime(value)!.zone })}</span> : null}
        </p>
      ) : null}
    </div>
  );
}
