import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { FormError, btnSmall } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchBookings, patchBooking } from "@/store/slices/adminSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

export default function Citas() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { bookings, bookingsScope, error } = useAppSelector((s) => s.admin);
  const loaded = useAppSelector((s) => s.admin.loaded);
  useEffect(() => {
    void dispatch(fetchBookings("upcoming"));
  }, [dispatch]);
  return (
    <PortalPage
      title={t("admin.nav.bookings")}
      actions={
        <div className="flex rounded-full bg-white p-1 ring-1 ring-border">
          {(["upcoming", "past"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={bookingsScope === s} onClick={() => dispatch(fetchBookings(s))} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold", bookingsScope === s ? "bg-navy text-white" : "text-navy")}>
              {t(`admin.bookings.${s}`)}
            </button>
          ))}
        </div>
      }
    >
      <FormError error={error} />
      {!loaded["admin/bookings"] ? (
        <ListSkeleton rows={4} actions={2} />
      ) : !bookings.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("admin.bookings.empty")}</p>
      ) : (
        <ul className="space-y-3">
          {bookings.map((b) => (
            <li key={b.id} className="min-w-0 rounded-3xl bg-white p-5 ring-1 ring-border">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-semibold text-navy-950">{formatWhen(b.starts_at)}</p>
                  <p className="text-sm text-slate-600">
                    {b.product_name} · {b.customer_name}
                  </p>
                  <p className="break-all text-sm text-slate-500">
                    {b.customer_email} {b.customer_phone ? `· ${b.customer_phone}` : ""}
                  </p>
                </div>
                <StatusBadge group="booking" status={b.status} />
              </div>
              {b.goal ? (
                <p className="mt-3 rounded-2xl bg-secondary p-3 text-sm text-navy-950">
                  <strong>{t("admin.bookings.goal")}:</strong> {b.goal}
                </p>
              ) : null}
              {b.status === "confirmed" ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  <button type="button" className={btnSmall} onClick={() => dispatch(patchBooking({ id: b.id, status: "completed" }))}>
                    {t("admin.bookings.complete")}
                  </button>
                  <button type="button" className={btnSmall} onClick={() => dispatch(patchBooking({ id: b.id, status: "no_show" }))}>
                    {t("admin.bookings.noShow")}
                  </button>
                  <button
                    type="button"
                    className={btnSmall}
                    onClick={() => {
                      const reason = window.prompt(t("admin.bookings.cancelReason"));
                      if (reason !== null) void dispatch(patchBooking({ id: b.id, status: "cancelled", reason }));
                    }}
                  >
                    {t("admin.bookings.cancel")}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
