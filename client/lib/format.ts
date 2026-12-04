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
