import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarClock, CalendarX, CheckCircle2, Video } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { StatusBadge } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnGhost, btnPrimary, inputClass } from "@/components/site/primitives";
import { SlotPicker } from "@/components/wizard/SlotPicker";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { cancelManagedBooking, fetchManageAvailability, fetchManagedBooking, rescheduleManagedBooking } from "@/store/slices/manageSlice";
import { StatusCardSkeleton } from "@/components/ui/Skeleton";
import { useStepScroll } from "@/lib/useStepScroll";

/** Self-service link from the confirmation / reminder emails: reschedule or cancel (≥ 24 h before). */
export default function Reserva() {
  const { t } = useTranslation();
  const { token = "" } = useParams();
  const dispatch = useAppDispatch();
  const m = useAppSelector((s) => s.manage);
  const [mode, setMode] = useState<"view" | "reschedule" | "cancel">("view");
  const [slot, setSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  useEffect(() => {
    void dispatch(fetchManagedBooking(token));
  }, [dispatch, token]);

  const loadSlots = useCallback((from: string, days: number) => dispatch(fetchManageAvailability({ token, from, days })), [dispatch, token]);

  const b = m.data?.booking;
  // View → reschedule / cancel → back to view after a change: keep the card's top in sight.
  const cardTop = useStepScroll<HTMLDivElement>(b ? `${mode}|${b.starts_at}|${b.status}` : null);
  return (
    <section className="px-4 py-14 sm:px-6 sm:py-20">
      <PageMeta title={t("meta.manage.title")} description={t("meta.manage.description")} noIndex />
      <div ref={cardTop} className="mx-auto max-w-2xl rounded-3xl bg-white p-6 shadow-xl ring-1 ring-border sm:p-10">
        {m.loading ? (
          <StatusCardSkeleton label={t("manage.loading")} />
        ) : !b ? (
          <div className="text-center">
            <CalendarX className="mx-auto h-12 w-12 text-pink" />
            <h1 className="mt-4 font-display text-2xl font-semibold text-navy-950">{t("manage.notFoundTitle")}</h1>
            <p className="mt-2 text-slate-600">{t("manage.notFoundText")}</p>
            <Link to="/cuenta/sesiones" className={`${btnPrimary} mt-6`}>
              {t("nav.account")}
            </Link>
          </div>
        ) : (
          <>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-pink-ink">{t("manage.eyebrow")}</p>
            <h1 className="mt-2 font-display text-3xl font-semibold text-navy-950">{b.product_name}</h1>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <StatusBadge group="booking" status={b.status} />
              <span className="text-navy-950">{formatWhen(b.starts_at)}</span>
            </div>

            {m.lastAction ? (
              <p className="mt-6 flex items-start gap-2 rounded-2xl bg-pink-tint p-4 text-sm text-navy-950" role="status">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-pink-ink" /> {t(m.lastAction === "cancelled" ? "manage.cancelledDone" : "manage.rescheduledDone")}
              </p>
            ) : null}

            {b.status === "confirmed" && b.meeting_url ? (
              <a href={b.meeting_url} target="_blank" rel="noopener noreferrer" className={`${btnPrimary} mt-6 w-full sm:w-auto`}>
                <Video className="h-5 w-5" /> {t("manage.join")}
              </a>
            ) : null}

            {b.status === "confirmed" && !m.data?.can_change ? <p className="mt-6 rounded-2xl bg-secondary p-4 text-sm text-navy-950">{t("manage.tooLate", { hours: m.data?.min_notice_hours ?? 24 })}</p> : null}

            {m.data?.can_change && mode === "view" ? (
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <button type="button" className={btnPrimary} onClick={() => setMode("reschedule")}>
                  <CalendarClock className="h-5 w-5" /> {t("manage.reschedule")}
                </button>
                <button type="button" className={btnGhost} onClick={() => setMode("cancel")}>
                  {t("manage.cancel")}
                </button>
              </div>
            ) : null}

            {m.data?.can_change && mode === "reschedule" ? (
              <div className="mt-8">
                <h2 className="mb-4 font-display text-xl font-semibold text-navy-950">{t("manage.pickNew")}</h2>
                <SlotPicker availability={m.availability} loading={m.loadingSlots} value={slot} onChange={setSlot} onRangeChange={loadSlots} />
                <FormError error={m.actionError} />
                <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button type="button" className={btnGhost} onClick={() => setMode("view")}>
                    {t("common.back")}
                  </button>
                  <button
                    type="button"
                    className={btnPrimary}
                    disabled={!slot || slot === b.starts_at || m.acting}
                    onClick={async () => {
                      const r = await dispatch(rescheduleManagedBooking({ token, starts_at: slot! }));
                      if (rescheduleManagedBooking.fulfilled.match(r)) setMode("view");
                    }}
                  >
                    {m.acting ? <Spinner /> : null} {t("manage.confirmReschedule")}
                  </button>
                </div>
              </div>
            ) : null}

            {m.data?.can_change && mode === "cancel" ? (
              <div className="mt-8 rounded-2xl bg-secondary p-5">
                <h2 className="font-display text-xl font-semibold text-navy-950">{t("manage.cancelTitle")}</h2>
                <Field label={t("manage.cancelReason")} className="mt-4">
                  <input value={reason} maxLength={255} onChange={(e) => setReason(e.target.value)} className={inputClass} />
                </Field>
                <FormError error={m.actionError} />
                <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
                  <button type="button" className={btnGhost} onClick={() => setMode("view")}>
                    {t("manage.keep")}
                  </button>
                  <button
                    type="button"
                    className={`${btnPrimary} bg-none bg-destructive`}
                    disabled={m.acting}
                    onClick={async () => {
                      const r = await dispatch(cancelManagedBooking({ token, reason }));
                      if (cancelManagedBooking.fulfilled.match(r)) setMode("view");
                    }}
                  >
                    {m.acting ? <Spinner /> : null} {t("manage.confirmCancel")}
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  );
}
