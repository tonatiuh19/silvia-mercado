import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CalendarRange, Plus, Repeat, Trash2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { AvailabilityBlock, AvailabilityRule } from "@shared/api";
import { BlockDialog, emptyBlock, type BlockDraft } from "@/components/admin/BlockDialog";
import { BLOCK_STYLE, minutesToTime, wallClock } from "@/lib/calendar";
import { cn } from "@/lib/cn";
import { PortalPage } from "@/components/portal/PortalShell";
import { FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";
import { addDays, formatShortDate, formatTime } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteBlock, fetchAvailabilityAdmin, saveRules } from "@/store/slices/adminSlice";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";

const ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Block → the form's wall-time fields (all-day blocks end at the next midnight: show the last day). */
export function toDraft(b: AvailabilityBlock): BlockDraft {
  const s = wallClock(b.starts_at);
  const e = wallClock(b.ends_at);
  return { id: b.id, series_id: b.series_id, kind: b.kind, all_day: b.all_day, start_date: s.date, end_date: b.all_day ? addDays(e.date, -1) : e.date, start_time: minutesToTime(s.minutes), end_time: minutesToTime(e.minutes), reason: b.reason ?? "" };
}

/** "20 dic 2026 – 6 ene 2027 · todo el día" / "4 mar 2027, 1:00 p.m. – 3:00 p.m." */
export function blockWhen(b: AvailabilityBlock, allDay: string): string {
  if (b.all_day) {
    const last = new Date(Date.parse(b.ends_at) - 3600_000).toISOString();
    const same = wallClock(b.starts_at).date === wallClock(last).date;
    return `${formatShortDate(b.starts_at)}${same ? "" : ` – ${formatShortDate(last)}`} · ${allDay}`;
  }
  const sameDay = wallClock(b.starts_at).date === wallClock(b.ends_at).date;
  return `${formatShortDate(b.starts_at)}, ${formatTime(b.starts_at)} – ${sameDay ? "" : `${formatShortDate(b.ends_at)}, `}${formatTime(b.ends_at)}`;
}

export default function Disponibilidad() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const weekdays = useList("admin.weekdays");
  const { rules, blocks, saving, error, savedAt, loaded } = useAppSelector((s) => s.admin);
  const [draft, setDraft] = useState<AvailabilityRule[]>([]);
  const [editing, setEditing] = useState<BlockDraft | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    void dispatch(fetchAvailabilityAdmin());
  }, [dispatch]);
  useEffect(() => setDraft(rules.map(({ weekday, start_time, end_time }) => ({ weekday, start_time, end_time }))), [rules]);

  const update = (i: number, patch: Partial<AvailabilityRule>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  // Saving the weekly hours before they load would wipe them: skeleton until the API answers.
  if (!loaded["admin/availability"])
    return (
      <PortalPage title={t("admin.nav.availability")}>
        <SkeletonRegion className="space-y-5">
          <div className="rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
            <Sk className="h-6 w-48" />
            <Sk className="mt-2 h-4 w-72 max-w-full" />
            <div className="mt-5 space-y-4">
              {Array.from({ length: 7 }, (_, i) => (
                <div key={i} className="grid gap-2 border-b border-border pb-4 last:border-0 sm:grid-cols-[120px_minmax(0,1fr)]">
                  <Sk className="h-5 w-20" />
                  <div className="flex gap-2">
                    <Sk className="h-11 w-28 rounded-2xl" />
                    <Sk className="h-11 w-28 rounded-2xl" />
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
            <Sk className="h-6 w-40" />
            <Sk className="mt-4 h-11 w-full rounded-2xl" />
          </div>
        </SkeletonRegion>
      </PortalPage>
    );
  return (
    <PortalPage title={t("admin.nav.availability")}>
      <FormError error={error} />
      <section className="rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
        <h2 className="font-display text-xl font-semibold text-navy-950">{t("admin.availability.weeklyTitle")}</h2>
        <p className="text-sm text-slate-600">{t("admin.availability.weeklyText")}</p>
        <div className="mt-5 space-y-4">
          {ORDER.map((wd) => {
            const rows = draft.map((r, i) => ({ r, i })).filter(({ r }) => r.weekday === wd);
            return (
              <div key={wd} className="grid gap-2 border-b border-border pb-4 last:border-0 sm:grid-cols-[120px_minmax(0,1fr)]">
                <p className="pt-2 font-semibold text-navy-950">{weekdays[wd]}</p>
                <div className="min-w-0 space-y-2">
                  {!rows.length ? <p className="pt-2 text-sm text-slate-400">{t("admin.availability.closed")}</p> : null}
                  {rows.map(({ r, i }) => (
                    <div key={i} className="flex flex-wrap items-end gap-2">
                      <label className="text-xs text-slate-500">
                        {t("admin.availability.from")}
                        <input type="time" step={1800} value={r.start_time} onChange={(e) => update(i, { start_time: e.target.value })} className={`${inputClass} mt-1 w-32 py-2`} />
                      </label>
                      <label className="text-xs text-slate-500">
                        {t("admin.availability.to")}
                        <input type="time" step={1800} value={r.end_time} onChange={(e) => update(i, { end_time: e.target.value })} className={`${inputClass} mt-1 w-32 py-2`} />
                      </label>
                      <button type="button" className={btnSmall} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))} aria-label={t("admin.availability.removeWindow")}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                  <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-navy hover:text-pink-ink" onClick={() => setDraft((d) => [...d, { weekday: wd, start_time: "10:00", end_time: "14:00" }])}>
                    <Plus className="h-4 w-4" /> {t("admin.availability.addWindow")}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
        <button type="button" className={`${btnPrimary} mt-5`} disabled={saving} onClick={() => dispatch(saveRules(draft))}>
          {saving ? <Spinner /> : null} {t("admin.availability.saveRules")}
        </button>
        {savedAt ? <span className="ml-3 text-sm text-emerald-700">{t("common.saved")}</span> : null}
      </section>

      <section className="mt-6 rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-navy-950">{t("admin.availability.blocksTitle")}</h2>
            <p className="text-sm text-slate-600">{t("admin.availability.blocksText")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/admin/calendario" className={btnSmall}>
              <CalendarRange className="h-4 w-4" /> {t("admin.availability.seeCalendar")}
            </Link>
            <button type="button" className={btnSmall} onClick={() => setEditing(emptyBlock())}>
              <Plus className="h-4 w-4" /> {t("admin.blocks.newTitle")}
            </button>
          </div>
        </div>
        {notice ? (
          <p role="status" className="mt-3 rounded-2xl bg-emerald-50 px-4 py-2 text-sm text-emerald-800">
            {notice}
          </p>
        ) : null}
        <ul className="mt-5 space-y-2">
          {!blocks.length ? <li className="text-sm text-slate-400">{t("admin.availability.noBlocks")}</li> : null}
          {blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm">
              <span className="flex min-w-0 items-start gap-3">
                <span className={cn("mt-1 h-2.5 w-2.5 shrink-0 rounded-full", BLOCK_STYLE[b.kind]?.dot ?? BLOCK_STYLE.other.dot)} aria-hidden />
                <span className="min-w-0">
                  <span className="block font-semibold text-navy-950">
                    {t(`admin.blocks.kinds.${b.kind}`)}
                    {b.series_id ? <Repeat className="ml-1.5 inline h-3.5 w-3.5 text-slate-500" aria-label={t("admin.blocks.repeats")} /> : null}
                  </span>
                  <span className="block capitalize text-slate-600">{blockWhen(b, t("admin.blocks.allDayShort"))}</span>
                  {b.reason ? <span className="block text-slate-500">{b.reason}</span> : null}
                </span>
              </span>
              <span className="flex gap-2">
                <button type="button" className={btnSmall} onClick={() => setEditing(toDraft(b))}>
                  {t("common.edit")}
                </button>
                <button type="button" className={btnSmall} onClick={() => dispatch(deleteBlock({ id: b.id }))} aria-label={t("common.delete")}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </span>
            </li>
          ))}
        </ul>
      </section>
      <BlockDialog
        open={Boolean(editing)}
        initial={editing}
        onClose={() => setEditing(null)}
        onSaved={(r) => setNotice(r.deleted ? t("admin.blocks.deleted") : r.cancelled ? t("admin.blocks.savedCancelled", { count: r.cancelled }) : t("admin.blocks.saved"))}
      />
    </PortalPage>
  );
}
