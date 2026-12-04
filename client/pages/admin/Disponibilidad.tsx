import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import type { AvailabilityRule } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";
import { formatWhen, localInputToIso } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { addBlock, deleteBlock, fetchAvailabilityAdmin, saveRules } from "@/store/slices/adminSlice";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";

const ORDER = [1, 2, 3, 4, 5, 6, 0];

export default function Disponibilidad() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const weekdays = useList("admin.weekdays");
  const { rules, blocks, saving, error, savedAt, loaded } = useAppSelector((s) => s.admin);
  const [draft, setDraft] = useState<AvailabilityRule[]>([]);
  const [block, setBlock] = useState({ from: "", to: "", reason: "" });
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
        <h2 className="font-display text-xl font-semibold text-navy-950">{t("admin.availability.blocksTitle")}</h2>
        <p className="text-sm text-slate-600">{t("admin.availability.blocksText")}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <Field label={t("admin.availability.blockFrom")}>
            <input type="datetime-local" value={block.from} onChange={(e) => setBlock({ ...block, from: e.target.value })} className={inputClass} />
          </Field>
          <Field label={t("admin.availability.blockTo")}>
            <input type="datetime-local" value={block.to} onChange={(e) => setBlock({ ...block, to: e.target.value })} className={inputClass} />
          </Field>
          <Field label={t("admin.availability.blockReason")} optional>
            <input value={block.reason} onChange={(e) => setBlock({ ...block, reason: e.target.value })} className={inputClass} />
          </Field>
        </div>
        <button
          type="button"
          className={`${btnSmall} mt-3`}
          disabled={!block.from || !block.to || saving}
          onClick={async () => {
            const r = await dispatch(addBlock({ starts_at: localInputToIso(block.from), ends_at: localInputToIso(block.to), reason: block.reason }));
            if (addBlock.fulfilled.match(r)) setBlock({ from: "", to: "", reason: "" });
          }}
        >
          {t("admin.availability.addBlock")}
        </button>
        <ul className="mt-5 space-y-2">
          {!blocks.length ? <li className="text-sm text-slate-400">{t("admin.availability.noBlocks")}</li> : null}
          {blocks.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm">
              <span className="min-w-0">
                {formatWhen(b.starts_at)} → {formatWhen(b.ends_at)} {b.reason ? `· ${b.reason}` : ""}
              </span>
              <button type="button" className={btnSmall} onClick={() => dispatch(deleteBlock(b.id))} aria-label={t("common.delete")}>
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </PortalPage>
  );
}
