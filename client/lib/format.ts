/** Same rules as formatMXN / formatWhenEs in api/index.ts (the API can't import client code). */
export const TZ = "America/Mexico_City";

export function formatMXN(cents: number): string {
  const hasCents = Math.round(cents) % 100 !== 0;
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: hasCents ? 2 : 0, maximumFractionDigits: 2 })} MXN`;
}

export function formatDateLong(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

export function formatWhen(iso: string): string {
  return `${formatDateLong(iso)}, ${formatTime(iso)}`;
}

export function formatShortDate(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

/** Day chip parts for a local YYYY-MM-DD. */
export function dayParts(date: string): { weekday: string; day: string; month: string } {
  const d = new Date(`${date}T12:00:00Z`);
  const f = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", ...o }).format(d);
  return { weekday: f({ weekday: "short" }).replace(".", ""), day: f({ day: "numeric" }), month: f({ month: "short" }).replace(".", "") };
}

export function todayLocal(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Local datetime-local input value ("2027-03-10T10:00") ⇄ ISO in Mexico City (UTC-6, no DST since 2022). */
export function localInputToIso(value: string): string {
  return new Date(`${value}:00-06:00`).toISOString();
}

export function whatsappUrl(number: string, text?: string): string {
  return `https://wa.me/${number.replace(/\D/g, "")}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}

// ── Slot picker helpers (dates are Mexico City local YYYY-MM-DD) ──

/** "2026-12" for a YYYY-MM-DD. */
export const monthOf = (date: string): string => date.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** "diciembre 2026". */
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: "UTC", month: "long", year: "numeric" }).format(new Date(`${month}-15T12:00:00Z`));
}

/** 0 = Monday … 6 = Sunday (Mexican calendars start on Monday). */
export function weekdayMon0(date: string): number {
  return (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
}

/** The fetch window for a month: from today (if it's this month) to the month's last day. */
export function monthRange(month: string, today: string): { from: string; days: number } {
  const from = month === monthOf(today) ? today : `${month}-01`;
  return { from, days: daysInMonth(month) - Number(from.slice(8)) + 1 };
}

/** Morning (< 12:00), afternoon (< 18:00) or evening, in Mexico City time. */
export function dayPeriod(iso: string): "morning" | "afternoon" | "evening" {
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(iso)));
  return h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
}

/** The visitor's own time for a slot, only when it differs from Mexico City (else null). */
export function visitorTime(iso: string, visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone): { time: string; zone: string } | null {
  if (!visitorTz || visitorTz === TZ) return null;
  const d = new Date(iso);
  const mx = new Intl.DateTimeFormat("es-MX", { timeZone: TZ, hour: "numeric", minute: "2-digit", day: "numeric" }).format(d);
  const fmt = new Intl.DateTimeFormat("es-MX", { timeZone: visitorTz, hour: "numeric", minute: "2-digit", day: "numeric" });
  if (fmt.format(d) === mx) return null;
  const time = new Intl.DateTimeFormat("es-MX", { timeZone: visitorTz, hour: "numeric", minute: "2-digit" }).format(d);
  const zone = new Intl.DateTimeFormat("es-MX", { timeZone: visitorTz, timeZoneName: "short" }).formatToParts(d).find((p) => p.type === "timeZoneName")?.value ?? visitorTz;
  return { time, zone };
}

/** Short day label for the chosen slot: "lun 7 dic". */
export function shortDay(iso: string): string {
  return new Intl.DateTimeFormat("es-MX", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" }).format(new Date(iso)).replace(/\./g, "").replace(/ de /g, " ");
}

/** Capitalize only the first letter ("diciembre de 2026" → "Diciembre de 2026"). */
export const capFirst = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** ISO → "2027-03-10T10:00" in Mexico City, for <input type="datetime-local">. */
export function isoToLocalInput(iso: string): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
