import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarPlus, ChevronLeft, ChevronRight, ExternalLink, Repeat } from "lucide-react";
import type { AvailabilityRule, BlockKind, CalendarEvent, CalendarEventType, CalendarResponse } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { BlockDialog, emptyBlock, type BlockDraft } from "@/components/admin/BlockDialog";
import { Modal } from "@/components/ui/Modal";
import { FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { api, formatAxiosError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { BLOCK_STYLE, eventStyle, layoutLanes, minutesToTime, rangeOf, rulesFor, shift, timeToMinutes, touchesDay, viewDays, wallClock, type CalendarView } from "@/lib/calendar";
import { addDays, dayParts, formatDateLong, formatMXN, formatTime, monthLabel, todayLocal } from "@/lib/format";
import { useAppDispatch } from "@/store/hooks";
import { patchBooking } from "@/store/slices/adminSlice";

const VIEWS: CalendarView[] = ["month", "week", "day", "agenda"];
const LAYERS: CalendarEventType[] = ["booking", "hold", "order", "block", "post"];
const SLOT = 30; // minutes per row
const ROW = 24; // px per row
const isDate = (v: string | null): v is string => Boolean(v && /^\d{4}-\d{2}-\d{2}$/.test(v));
const phone = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 639px)").matches;

/**
 * Owner calendar: sessions, held slots, paid orders, blocks and blog posts on one timeline (CDMX time),
 * with the weekly bookable hours shaded. Month / week / day / agenda; view + date live in the URL.
 * Drag across empty time (week/day) to block it.
 */
export default function Calendario() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const view: CalendarView = VIEWS.includes(params.get("v") as CalendarView) ? (params.get("v") as CalendarView) : phone() ? "agenda" : "month";
  const anchor = isDate(params.get("d")) ? params.get("d")! : todayLocal();
  const days = useMemo(() => viewDays(view, anchor), [view, anchor]);
  const [data, setData] = useState<CalendarResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useState<CalendarEventType[]>([]);
  const [open, setOpen] = useState<CalendarEvent | null>(null);
  const [blockDraft, setBlockDraft] = useState<BlockDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const seq = useRef(0);

  const go = (patch: { v?: CalendarView; d?: string }) => {
    const next = new URLSearchParams(params);
    if (patch.v) next.set("v", patch.v);
    if (patch.d) next.set("d", patch.d);
    setParams(next, { replace: false });
  };

  const load = useCallback(async () => {
    const mine = ++seq.current;
    const { from, to } = rangeOf(days);
    try {
      const r = (await api.get<CalendarResponse>("/admin/calendar", { params: { from, to } })).data;
      if (mine === seq.current) (setData(r), setError(null));
    } catch (e) {
      if (mine === seq.current) setError(formatAxiosError(e));
    }
  }, [days]);
  useEffect(() => {
    void load();
  }, [load]);

  const events = useMemo(() => (data?.events ?? []).filter((e) => !hidden.includes(e.type)), [data, hidden]);
  const rules = data?.rules ?? [];
  const today = todayLocal();
  const title =
    view === "month"
      ? monthLabel(anchor.slice(0, 7))
      : view === "day"
        ? formatDateLong(`${anchor}T18:00:00Z`)
        : `${dayParts(days[0]).day} ${dayParts(days[0]).month} – ${dayParts(days[days.length - 1]).day} ${dayParts(days[days.length - 1]).month}`;

  const newBlock = (draft?: Partial<BlockDraft>) => setBlockDraft({ ...emptyBlock(anchor < today ? today : anchor), ...draft });
  const editBlock = (e: CalendarEvent) => {
    const s = wallClock(e.starts_at);
    const en = wallClock(e.ends_at);
    setOpen(null);
    setBlockDraft({
      id: e.ref_id,
      series_id: e.series_id ?? null,
      kind: e.status as BlockKind,
      all_day: e.all_day,
      start_date: s.date,
      // All-day blocks end at the next midnight; the form shows the last blocked day.
      end_date: e.all_day ? addDays(en.date, -1) : en.date,
      start_time: minutesToTime(s.minutes),
      end_time: minutesToTime(en.minutes),
      reason: e.title,
    });
  };

  return (
    <PortalPage
      title={t("admin.nav.calendar")}
      lead={t("admin.calendar.lead")}
      actions={
        <button type="button" className={cn(btnPrimary, "min-h-11 px-5 py-2 text-sm")} onClick={() => newBlock()}>
          <CalendarPlus className="h-4 w-4" /> {t("admin.blocks.newTitle")}
        </button>
      }
    >
      <div className="rounded-3xl bg-white ring-1 ring-border @container">
        {/* Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-border p-3 sm:p-4">
          <div className="flex items-center gap-1">
            <button type="button" className={cn(btnSmall, "h-10 w-10 px-0")} aria-label={t("admin.calendar.prev")} onClick={() => go({ d: shift(view, anchor, -1) })}>
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button type="button" className={btnSmall} onClick={() => go({ d: today })}>
              {t("admin.calendar.today")}
            </button>
            <button type="button" className={cn(btnSmall, "h-10 w-10 px-0")} aria-label={t("admin.calendar.next")} onClick={() => go({ d: shift(view, anchor, 1) })}>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <h2 className="min-w-0 flex-1 truncate font-display text-lg font-semibold capitalize text-navy-950" aria-live="polite">
            {title}
          </h2>
          <div className="flex rounded-full bg-secondary p-1" role="tablist" aria-label={t("admin.calendar.view")}>
            {VIEWS.map((v) => (
              <button key={v} type="button" role="tab" aria-selected={view === v} onClick={() => go({ v })} className={cn("min-h-9 rounded-full px-3 text-sm font-semibold transition", view === v ? "bg-white text-navy shadow" : "text-slate-600 hover:text-navy")}>
                {t(`admin.calendar.views.${v}`)}
              </button>
            ))}
          </div>
        </div>
        {/* Layers */}
        <div className="flex flex-wrap gap-2 border-b border-border px-3 py-2.5 sm:px-4" role="group" aria-label={t("admin.calendar.layers")}>
          {LAYERS.filter((l) => !data || data.layers.includes(l)).map((l) => {
            const on = !hidden.includes(l);
            const count = (data?.events ?? []).filter((e) => e.type === l).length;
            return (
              <button key={l} type="button" aria-pressed={on} onClick={() => setHidden((h) => (on ? [...h, l] : h.filter((x) => x !== l)))} className={cn("inline-flex min-h-9 items-center gap-2 rounded-full px-3 text-xs font-semibold ring-1 transition", on ? "bg-white text-navy-950 ring-border" : "bg-secondary text-slate-400 ring-transparent line-through")}>
                <LayerDot type={l} />
                {t(`admin.calendar.layer.${l}`)}
                <span className="tabular-nums text-slate-500">{count}</span>
              </button>
            );
          })}
        </div>
        {notice ? (
          <p role="status" className="mx-3 mt-3 rounded-2xl bg-emerald-50 px-4 py-2 text-sm text-emerald-800 sm:mx-4">
            {notice}
          </p>
        ) : null}
        {error ? (
          <div className="p-4">
            <FormError error={error} />
          </div>
        ) : null}
        {!data && !error ? (
          <SkeletonRegion className="p-4">
            <Sk className="h-[420px] w-full rounded-2xl" />
          </SkeletonRegion>
        ) : data ? (
          view === "month" ? (
            <MonthGrid days={days} month={anchor.slice(0, 7)} today={today} events={events} rules={rules} onOpen={setOpen} onDay={(d) => go({ v: "day", d })} />
          ) : view === "agenda" ? (
            <Agenda days={days} events={events} onOpen={setOpen} />
          ) : (
            <TimeGrid days={days} today={today} events={events} rules={rules} onOpen={setOpen} onDay={(d) => go({ v: "day", d })} onSelect={(date, from, to) => newBlock({ all_day: false, start_date: date, end_date: date, start_time: minutesToTime(from), end_time: minutesToTime(to) })} />
          )
        ) : null}
      </div>
      <Legend />

      <EventDialog
        event={open}
        onClose={() => setOpen(null)}
        onEditBlock={editBlock}
        onChanged={() => {
          setOpen(null);
          void load();
        }}
      />
      <BlockDialog
        open={Boolean(blockDraft)}
        initial={blockDraft}
        onClose={() => setBlockDraft(null)}
        onSaved={(r) => {
          setNotice(r.deleted ? t("admin.blocks.deleted") : r.cancelled ? t("admin.blocks.savedCancelled", { count: r.cancelled }) : t("admin.blocks.saved"));
          void load();
        }}
      />
    </PortalPage>
  );
}

function LayerDot({ type }: { type: CalendarEventType }) {
  if (type === "block") return <span className="h-2.5 w-2.5 rounded-sm bg-gradient-to-br from-sky-400 via-violet-400 to-amber-400" aria-hidden />;
  if (type === "hold") return <span className="h-2.5 w-2.5 rounded-full border border-dashed border-navy" aria-hidden />;
  return <span className={cn("h-2.5 w-2.5 rounded-full", { booking: "bg-navy", order: "bg-pink", post: "bg-teal-500" }[type])} aria-hidden />;
}

function Legend() {
  const { t } = useTranslation();
  return (
    <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 px-1 text-xs text-slate-600">
      {(Object.keys(BLOCK_STYLE) as BlockKind[]).map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className={cn("h-2.5 w-2.5 rounded-full", BLOCK_STYLE[k].dot)} aria-hidden /> {t(`admin.blocks.kinds.${k}`)}
        </span>
      ))}
      <span className="inline-flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-[repeating-linear-gradient(45deg,#e2e8f0_0_3px,#f8fafc_3px_6px)] ring-1 ring-slate-200" aria-hidden /> {t("admin.calendar.closed")}
      </span>
    </div>
  );
}

/** Short pill label: "10:00 Ana López" (all-day blocks show the kind). */
function useLabel() {
  const { t } = useTranslation();
  return (e: CalendarEvent) => {
    const what = e.type === "block" ? e.title || t(`admin.blocks.kinds.${e.status}`) : e.title;
    return e.all_day ? what : `${formatTime(e.starts_at)} ${what}`;
  };
}

function MonthGrid({ days, month, today, events, rules, onOpen, onDay }: { days: string[]; month: string; today: string; events: CalendarEvent[]; rules: AvailabilityRule[]; onOpen: (e: CalendarEvent) => void; onDay: (d: string) => void }) {
  const { t } = useTranslation();
  const label = useLabel();
  const MAX = 3;
  return (
    <div className="p-2 sm:p-3">
      <div className="grid grid-cols-7 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500">
        {days.slice(0, 7).map((d) => (
          <div key={d} className="py-1.5">
            {dayParts(d).weekday}
          </div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl bg-border ring-1 ring-border">
        {days.map((d) => {
          const list = events.filter((e) => touchesDay(e, d));
          // Blocks first (they shape the day), then by time.
          list.sort((a, b) => Number(b.type === "block" && b.all_day) - Number(a.type === "block" && a.all_day) || Date.parse(a.starts_at) - Date.parse(b.starts_at));
          const closed = !rulesFor(rules, d).length;
          const out = d.slice(0, 7) !== month;
          return (
            <div key={d} className={cn("flex min-h-[92px] min-w-0 flex-col gap-0.5 p-1 @3xl:min-h-[120px]", closed ? "bg-[repeating-linear-gradient(45deg,#f1f5f9_0_6px,#f8fafc_6px_12px)]" : "bg-white", out && "opacity-50")}>
              <button type="button" onClick={() => onDay(d)} aria-label={formatDateLong(`${d}T18:00:00Z`)} className={cn("mb-0.5 grid h-7 w-7 place-items-center self-start rounded-full text-xs font-semibold hover:bg-secondary", d === today ? "bg-pink text-navy-950" : "text-navy-950")}>
                {Number(d.slice(8))}
              </button>
              {/* Phones: dots only; wider: pills. */}
              <div className="flex flex-wrap gap-0.5 @2xl:hidden" aria-hidden>
                {list.slice(0, 6).map((e) => (
                  <span key={e.id} aria-hidden className={cn("h-2 w-2 rounded-full", eventStyle(e).dot)} />
                ))}
              </div>
              <div className="hidden min-w-0 flex-col gap-0.5 @2xl:flex">
                {list.slice(0, MAX).map((e) => (
                  <button key={e.id} type="button" onClick={() => onOpen(e)} className={cn("truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-medium leading-tight", eventStyle(e).pill)}>
                    {label(e)}
                  </button>
                ))}
                {list.length > MAX ? (
                  <button type="button" onClick={() => onDay(d)} className="px-1.5 text-left text-[11px] font-semibold text-slate-500 hover:text-navy">
                    {t("admin.calendar.more", { count: list.length - MAX })}
                  </button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Agenda({ days, events, onOpen }: { days: string[]; events: CalendarEvent[]; onOpen: (e: CalendarEvent) => void }) {
  const { t } = useTranslation();
  const groups = days.map((d) => ({ d, list: events.filter((e) => wallClock(e.starts_at).date === d || (e.all_day && touchesDay(e, d) && d === days[0])) })).filter((g) => g.list.length);
  if (!groups.length) return <p className="p-8 text-center text-sm text-slate-500">{t("admin.calendar.emptyAgenda")}</p>;
  return (
    <ol className="divide-y divide-border">
      {groups.map(({ d, list }) => (
        <li key={d} className="grid gap-2 p-3 sm:grid-cols-[120px_minmax(0,1fr)] sm:p-4">
          <p className="text-sm font-semibold capitalize text-navy-950">
            {dayParts(d).weekday} {dayParts(d).day} {dayParts(d).month}
          </p>
          <ul className="min-w-0 space-y-1.5">
            {list.map((e) => (
              <li key={e.id}>
                <button type="button" onClick={() => onOpen(e)} className="flex w-full min-w-0 items-start gap-3 rounded-2xl px-3 py-2 text-left hover:bg-secondary">
                  <span className={cn("mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full", eventStyle(e).dot)} aria-hidden />
                  <span className="w-24 shrink-0 text-sm tabular-nums text-slate-600">{e.all_day ? t("admin.blocks.allDayShort") : `${formatTime(e.starts_at)}`}</span>
                  <span className="min-w-0 flex-1">
                    <span className={cn("block truncate text-sm font-semibold text-navy-950", (e.status === "cancelled" || e.status === "refunded") && "text-slate-400 line-through")}>{e.type === "block" ? e.title || t(`admin.blocks.kinds.${e.status}`) : e.title}</span>
                    <span className="block truncate text-xs text-slate-500">
                      {t(`admin.calendar.layer.${e.type}`)} · {statusLabel(t, e)}
                      {e.subtitle ? ` · ${e.subtitle}` : ""}
                    </span>
                  </span>
                  {e.amount_cents != null ? <span className="shrink-0 text-sm font-semibold tabular-nums text-navy-950">{formatMXN(e.amount_cents)}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </li>
      ))}
    </ol>
  );
}

function statusLabel(t: (k: string) => string, e: CalendarEvent) {
  if (e.type === "block") return t(`admin.blocks.kinds.${e.status}`);
  if (e.type === "order") return t(`status.order.${e.status}`);
  if (e.type === "post") return t(`admin.calendar.post.${e.status}`);
  return t(`status.booking.${e.status}`);
}

function TimeGrid({ days, today, events, rules, onOpen, onDay, onSelect }: { days: string[]; today: string; events: CalendarEvent[]; rules: AvailabilityRule[]; onOpen: (e: CalendarEvent) => void; onDay: (d: string) => void; onSelect: (date: string, from: number, to: number) => void }) {
  const { t } = useTranslation();
  const label = useLabel();
  const timed = events.filter((e) => !e.all_day);
  const allDay = events.filter((e) => e.all_day);
  // Hours: 7–21 by default, stretched to fit open hours and events in view.
  const mins = [7 * 60, ...days.flatMap((d) => rulesFor(rules, d).map((r) => timeToMinutes(r.start_time))), ...timed.filter((e) => days.some((d) => wallClock(e.starts_at).date === d)).map((e) => wallClock(e.starts_at).minutes)];
  const maxs = [21 * 60, ...days.flatMap((d) => rulesFor(rules, d).map((r) => timeToMinutes(r.end_time))), ...timed.filter((e) => days.some((d) => wallClock(e.ends_at).date === d)).map((e) => wallClock(e.ends_at).minutes || 24 * 60)];
  const start = Math.floor(Math.min(...mins) / 60) * 60;
  const end = Math.min(24 * 60, Math.ceil(Math.max(...maxs) / 60) * 60);
  const rows = (end - start) / SLOT;
  const px = (m: number) => ((Math.min(Math.max(m, start), end) - start) / SLOT) * ROW;
  const [drag, setDrag] = useState<{ date: string; a: number; b: number } | null>(null);
  const [now, setNow] = useState(() => wallClock(new Date().toISOString()));
  useEffect(() => {
    const id = window.setInterval(() => setNow(wallClock(new Date().toISOString())), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const slotAt = (el: HTMLElement, clientY: number) => Math.max(0, Math.min(rows - 1, Math.floor((clientY - el.getBoundingClientRect().top) / ROW)));
  const finish = () => {
    if (!drag) return;
    const a = Math.min(drag.a, drag.b);
    const b = Math.max(drag.a, drag.b) + 1;
    setDrag(null);
    onSelect(drag.date, start + a * SLOT, start + b * SLOT);
  };
  const multi = days.length > 1;

  return (
    <div className={cn("overflow-x-auto", multi && "[&>div]:min-w-[680px]")}>
      <div>
        {/* Day headers + all-day row */}
        <div className="sticky top-0 z-10 grid border-b border-border bg-white" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div />
          {days.map((d) => (
            <button key={d} type="button" onClick={() => onDay(d)} disabled={!multi} className="flex flex-col items-center py-2 text-xs text-slate-500 enabled:hover:bg-secondary">
              <span className="uppercase">{dayParts(d).weekday}</span>
              <span className={cn("mt-0.5 grid h-8 w-8 place-items-center rounded-full font-display text-base font-semibold", d === today ? "bg-pink text-navy-950" : "text-navy-950")}>{Number(d.slice(8))}</span>
            </button>
          ))}
          <div className="self-center pr-2 text-right text-[10px] uppercase text-slate-400">{allDay.length ? t("admin.blocks.allDayShort") : ""}</div>
          {days.map((d) => (
            <div key={d} className="flex min-w-0 flex-col gap-0.5 px-0.5 pb-1">
              {allDay
                .filter((e) => touchesDay(e, d))
                .map((e) => (
                  <button key={e.id} type="button" onClick={() => onOpen(e)} className={cn("truncate rounded-md px-1.5 py-0.5 text-left text-[11px] font-semibold", eventStyle(e).pill)}>
                    {label(e)}
                  </button>
                ))}
            </div>
          ))}
        </div>
        {/* Grid */}
        <div className="relative grid" style={{ gridTemplateColumns: `56px repeat(${days.length}, minmax(0, 1fr))` }}>
          <div className="relative" style={{ height: rows * ROW }}>
            {Array.from({ length: rows / 2 }, (_, i) => (
              <span key={i} className="absolute right-2 -translate-y-1/2 text-[10px] tabular-nums text-slate-400" style={{ top: i * 2 * ROW }}>
                {i === 0 ? "" : minutesToTime(start + i * 60)}
              </span>
            ))}
          </div>
          {days.map((d) => {
            const open = rulesFor(rules, d);
            const dayEvents = timed.filter((e) => touchesDay(e, d));
            const lanes = layoutLanes(dayEvents);
            const sel = drag?.date === d ? { a: Math.min(drag.a, drag.b), b: Math.max(drag.a, drag.b) + 1 } : null;
            return (
              <div
                key={d}
                data-testid={`day-${d}`}
                className="relative touch-none select-none border-l border-border bg-[repeating-linear-gradient(45deg,#f1f5f9_0_6px,#f8fafc_6px_12px)]"
                style={{ height: rows * ROW }}
                onPointerDown={(ev) => {
                  if (ev.button !== 0 || (ev.target as HTMLElement).closest("button")) return;
                  (ev.currentTarget as HTMLElement).setPointerCapture?.(ev.pointerId);
                  const s = slotAt(ev.currentTarget, ev.clientY);
                  setDrag({ date: d, a: s, b: s });
                }}
                onPointerMove={(ev) => drag?.date === d && setDrag({ ...drag, b: slotAt(ev.currentTarget, ev.clientY) })}
                onPointerUp={finish}
                onPointerCancel={() => setDrag(null)}
                aria-label={t("admin.calendar.dragHint")}
              >
                {/* Open hours (white) over the closed hatch */}
                {open.map((r) => (
                  <div key={r.start_time} className="pointer-events-none absolute inset-x-0 bg-white" style={{ top: px(timeToMinutes(r.start_time)), height: px(timeToMinutes(r.end_time)) - px(timeToMinutes(r.start_time)) }} />
                ))}
                {Array.from({ length: rows }, (_, i) => (
                  <div key={i} className={cn("pointer-events-none absolute inset-x-0 border-t", i % 2 ? "border-dashed border-slate-100" : "border-slate-200")} style={{ top: i * ROW }} />
                ))}
                {lanes.map(({ event: e, lane, lanes: n }) => {
                  const s = wallClock(e.starts_at);
                  const en = wallClock(e.ends_at);
                  const top = s.date < d ? 0 : px(s.minutes);
                  const bottom = en.date > d ? rows * ROW : px(en.minutes);
                  const block = e.type === "block";
                  return (
                    <button
                      key={e.id}
                      type="button"
                      onClick={() => onOpen(e)}
                      className={cn("absolute overflow-hidden rounded-lg px-1.5 py-0.5 text-left text-[11px] leading-tight shadow-sm", eventStyle(e).pill, block && "border-l-4 opacity-90")}
                      style={{ top: top + 1, height: Math.max(bottom - top - 2, ROW - 4), left: `calc(${(lane / n) * 100}% + 2px)`, width: `calc(${100 / n}% - 4px)` }}
                    >
                      <span className="block truncate font-semibold">{block ? e.title || t(`admin.blocks.kinds.${e.status}`) : e.title}</span>
                      {bottom - top > ROW * 1.5 ? <span className="block truncate opacity-80">{`${formatTime(e.starts_at)}–${formatTime(e.ends_at)}`}</span> : null}
                    </button>
                  );
                })}
                {sel ? (
                  <div className="pointer-events-none absolute inset-x-1 rounded-lg bg-pink/30 ring-2 ring-pink" style={{ top: sel.a * ROW, height: (sel.b - sel.a) * ROW }}>
                    <span className="block px-1.5 text-[11px] font-semibold text-navy-950">{`${minutesToTime(start + sel.a * SLOT)}–${minutesToTime(start + sel.b * SLOT)}`}</span>
                  </div>
                ) : null}
                {d === now.date && now.minutes >= start && now.minutes <= end ? (
                  <div className="pointer-events-none absolute inset-x-0 z-[1] h-0.5 bg-pink-strong" style={{ top: px(now.minutes) }} aria-hidden>
                    <span className="absolute -left-1 -top-1 h-2.5 w-2.5 rounded-full bg-pink-strong" />
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
        <p className="px-4 py-2 text-xs text-slate-500">{t("admin.calendar.dragHint")}</p>
      </div>
    </div>
  );
}

function EventDialog({ event: e, onClose, onEditBlock, onChanged }: { event: CalendarEvent | null; onClose: () => void; onEditBlock: (e: CalendarEvent) => void; onChanged: () => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setCancelling(false);
    setReason("");
    setError(null);
  }, [e]);
  if (!e) return null;
  const act = async (status: "completed" | "no_show" | "cancelled") => {
    setBusy(status);
    const r = await dispatch(patchBooking({ id: e.ref_id, status, reason: reason.trim() || undefined }));
    setBusy(null);
    if (patchBooking.fulfilled.match(r)) onChanged();
    else setError(r.payload ?? "errors.submitFailed");
  };
  const s = wallClock(e.starts_at);
  const en = wallClock(e.ends_at);
  const when = e.all_day
    ? `${formatDateLong(e.starts_at)}${addDays(en.date, -1) !== s.date ? ` – ${formatDateLong(new Date(Date.parse(e.ends_at) - 3600_000).toISOString())}` : ""}`
    : e.type === "order" || e.type === "post"
      ? `${formatDateLong(e.starts_at)}, ${formatTime(e.starts_at)}`
      : `${formatDateLong(e.starts_at)}, ${formatTime(e.starts_at)} – ${s.date !== en.date ? `${formatDateLong(e.ends_at)}, ` : ""}${formatTime(e.ends_at)}`;
  const isPast = Date.parse(e.starts_at) < Date.now();
  return (
    <Modal open title={e.type === "block" ? e.title || t(`admin.blocks.kinds.${e.status}`) : e.title} onClose={onClose}>
      <div className="space-y-3 text-sm">
        <p className="flex flex-wrap items-center gap-2">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold", eventStyle(e).pill)}>{t(`admin.calendar.layer.${e.type}`)}</span>
          <span className="rounded-full bg-secondary px-2.5 py-1 text-xs font-semibold text-slate-700">{statusLabel(t, e)}</span>
          {e.series_id ? (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <Repeat className="h-3.5 w-3.5" /> {t("admin.blocks.repeats")}
            </span>
          ) : null}
        </p>
        <p className="font-medium capitalize text-navy-950">{when}</p>
        {e.subtitle ? <p className="text-slate-600">{e.subtitle}</p> : null}
        {e.amount_cents != null ? <p className="font-display text-xl font-semibold text-navy-950">{formatMXN(e.amount_cents)}</p> : null}
        {e.type === "block" && e.title ? <p className="rounded-2xl bg-secondary px-3 py-2 text-slate-700">{e.title}</p> : null}
        <FormError error={error} />
        <div className="flex flex-wrap gap-2 pt-1">
          {e.href ? (
            <Link to={e.href} className={btnSmall}>
              <ExternalLink className="h-4 w-4" /> {t(`admin.calendar.open.${e.type}`)}
            </Link>
          ) : null}
          {e.type === "block" ? (
            <button type="button" className={btnSmall} onClick={() => onEditBlock(e)}>
              {t("admin.blocks.editTitle")}
            </button>
          ) : null}
          {e.type === "booking" && e.status === "confirmed" && !cancelling ? (
            <>
              {isPast ? (
                <>
                  <button type="button" className={btnSmall} disabled={Boolean(busy)} onClick={() => act("completed")}>
                    {busy === "completed" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.complete")}
                  </button>
                  <button type="button" className={btnSmall} disabled={Boolean(busy)} onClick={() => act("no_show")}>
                    {busy === "no_show" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.noShow")}
                  </button>
                </>
              ) : null}
              <button type="button" className={cn(btnSmall, "text-destructive")} onClick={() => setCancelling(true)}>
                {t("admin.bookings.cancel")}
              </button>
            </>
          ) : null}
        </div>
        {cancelling ? (
          <div className="space-y-2 rounded-2xl bg-secondary/70 p-3">
            <label htmlFor="cal-cancel-reason" className="block text-sm font-medium text-navy-950">
              {t("admin.bookings.cancelReason")}
            </label>
            <input id="cal-cancel-reason" value={reason} onChange={(ev) => setReason(ev.target.value)} maxLength={300} placeholder={t("admin.bookings.cancelPlaceholder")} className={inputClass} />
            <p className="text-xs text-slate-600">{t("admin.bookings.cancelNote")}</p>
            <div className="flex gap-2">
              <button type="button" className={cn(btnSmall, "text-destructive")} disabled={Boolean(busy)} onClick={() => act("cancelled")}>
                {busy === "cancelled" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.confirmCancel")}
              </button>
              <button type="button" className={btnSmall} onClick={() => setCancelling(false)}>
                {t("common.back")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

