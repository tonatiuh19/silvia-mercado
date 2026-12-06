import type { AvailabilityRule, BlockKind, CalendarEvent, CalendarEventType } from "@shared/api";
import { TZ, addDays, localInputToIso } from "@/lib/format";

/** Mexico City wall clock of an instant: local date + minutes after midnight. */
export function wallClock(iso: string): { date: string; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return { date: `${get("year")}-${get("month")}-${get("day")}`, minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

/** Local date + "HH:MM" (CDMX) → ISO. */
export const wallToIso = (date: string, time = "00:00") => localInputToIso(`${date}T${time}`);

export const minutesToTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
export const timeToMinutes = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return h * 60 + (m || 0);
};

/** Monday of the week containing `date`. */
export function startOfWeek(date: string): string {
  const wd = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return addDays(date, -wd);
}

export type CalendarView = "month" | "week" | "day" | "agenda";
export const AGENDA_DAYS = 30;

/** Local dates [first, last] a view shows for an anchor date. */
export function viewDays(view: CalendarView, anchor: string): string[] {
  if (view === "day") return [anchor];
  if (view === "week") return Array.from({ length: 7 }, (_, i) => addDays(startOfWeek(anchor), i));
  if (view === "agenda") return Array.from({ length: AGENDA_DAYS }, (_, i) => addDays(anchor, i));
  const first = startOfWeek(`${anchor.slice(0, 7)}-01`);
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

/** The API window (ISO) for a list of local dates. */
export function rangeOf(days: string[]): { from: string; to: string } {
  return { from: wallToIso(days[0]), to: wallToIso(addDays(days[days.length - 1], 1)) };
}

/** Move the anchor one view-length back/forward. */
export function shift(view: CalendarView, anchor: string, dir: -1 | 1): string {
  if (view === "day") return addDays(anchor, dir);
  if (view === "week") return addDays(anchor, 7 * dir);
  if (view === "agenda") return addDays(anchor, AGENDA_DAYS * dir);
  const [y, m] = anchor.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + dir, 1)).toISOString().slice(0, 10);
}

/** Does the event touch local day `date`? (end is exclusive) */
export function touchesDay(e: Pick<CalendarEvent, "starts_at" | "ends_at">, date: string): boolean {
  const start = Date.parse(wallToIso(date));
  const end = Date.parse(wallToIso(addDays(date, 1)));
  const s = Date.parse(e.starts_at);
  const en = Math.max(Date.parse(e.ends_at), s + 1);
  return s < end && en > start;
}

/** Weekday (0 = Sunday) of a local date. */
export const weekdayOfDate = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();

export const rulesFor = (rules: AvailabilityRule[], date: string) => rules.filter((r) => r.weekday === weekdayOfDate(date));

/**
 * Side-by-side lanes for overlapping timed events in one day (greedy, stable).
 * Returns lane index + how many lanes its overlap cluster needs.
 */
export function layoutLanes<T extends { starts_at: string; ends_at: string }>(events: T[]): Array<{ event: T; lane: number; lanes: number }> {
  const sorted = [...events].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || Date.parse(b.ends_at) - Date.parse(a.ends_at));
  const out: Array<{ event: T; lane: number; lanes: number }> = [];
  let cluster: Array<{ event: T; lane: number; lanes: number }> = [];
  let laneEnds: number[] = [];
  let clusterEnd = -Infinity;
  const flush = () => {
    for (const c of cluster) c.lanes = laneEnds.length;
    out.push(...cluster);
    cluster = [];
    laneEnds = [];
  };
  for (const event of sorted) {
    const s = Date.parse(event.starts_at);
    const e = Math.max(Date.parse(event.ends_at), s + 15 * 60000);
    if (s >= clusterEnd && cluster.length) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) lane = laneEnds.push(e) - 1;
    else laneEnds[lane] = e;
    cluster.push({ event, lane, lanes: 1 });
    clusterEnd = Math.max(clusterEnd === -Infinity ? e : clusterEnd, e);
  }
  if (cluster.length) flush();
  return out;
}

// ── Colours (Tailwind classes; one source for pills, chips and legends) ──

export const BLOCK_STYLE: Record<BlockKind, { chip: string; band: string; dot: string }> = {
  vacation: { chip: "bg-sky-100 text-sky-900 ring-sky-300", band: "bg-sky-100/80 border-sky-300", dot: "bg-sky-500" },
  personal: { chip: "bg-violet-100 text-violet-900 ring-violet-300", band: "bg-violet-100/80 border-violet-300", dot: "bg-violet-500" },
  event: { chip: "bg-amber-100 text-amber-900 ring-amber-300", band: "bg-amber-100/80 border-amber-300", dot: "bg-amber-500" },
  training: { chip: "bg-emerald-100 text-emerald-900 ring-emerald-300", band: "bg-emerald-100/80 border-emerald-300", dot: "bg-emerald-500" },
  health: { chip: "bg-rose-100 text-rose-900 ring-rose-300", band: "bg-rose-100/80 border-rose-300", dot: "bg-rose-500" },
  other: { chip: "bg-slate-200 text-slate-800 ring-slate-300", band: "bg-slate-200/80 border-slate-300", dot: "bg-slate-500" },
};

export const TYPE_STYLE: Record<CalendarEventType, { pill: string; dot: string }> = {
  booking: { pill: "bg-navy text-white", dot: "bg-navy" },
  hold: { pill: "bg-white text-navy ring-1 ring-dashed ring-navy/50 border border-dashed border-navy/40", dot: "bg-navy/40" },
  order: { pill: "bg-pink/25 text-pink-ink", dot: "bg-pink" },
  post: { pill: "bg-teal-100 text-teal-900", dot: "bg-teal-500" },
  block: { pill: "", dot: "" },
};

export function eventStyle(e: CalendarEvent): { pill: string; dot: string } {
  if (e.type === "block") {
    const s = BLOCK_STYLE[e.status as BlockKind] ?? BLOCK_STYLE.other;
    return { pill: `${s.chip} ring-1`, dot: s.dot };
  }
  if (e.type === "booking" && (e.status === "cancelled" || e.status === "no_show")) return { pill: "bg-slate-100 text-slate-500 line-through", dot: "bg-slate-300" };
  if (e.type === "booking" && e.status === "completed") return { pill: "bg-navy/70 text-white", dot: "bg-navy/70" };
  if (e.type === "order" && (e.status === "refunded" || e.status === "cancelled")) return { pill: "bg-slate-100 text-slate-500 line-through", dot: "bg-slate-300" };
  return TYPE_STYLE[e.type];
}
