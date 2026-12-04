import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { btnSmall } from "@/components/site/primitives";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMyBookings } from "@/store/slices/accountSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

export default function Sesiones() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { bookings, loadingBookings, loadedBookings } = useAppSelector((s) => s.account);
  useEffect(() => {
    void dispatch(fetchMyBookings());
  }, [dispatch]);
  return (
    <PortalPage title={t("account.nav.bookings")} actions={<Link to="/agendar" className={btnSmall}>{t("account.cardBooking")}</Link>}>
      {loadingBookings && !loadedBookings ? (
        <ListSkeleton rows={3} actions={2} />
      ) : !bookings.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("account.bookingsEmpty")}</p>
      ) : (
        <ul className="space-y-4">
          {bookings.map((b) => (
            <li key={b.id} className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-lg font-semibold text-navy-950">{b.product_name}</p>
                  <p className="text-sm text-slate-600">{formatWhen(b.starts_at)}</p>
                </div>
                <StatusBadge group="booking" status={b.status} />
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                {b.status === "confirmed" && b.meeting_url ? (
                  <a href={b.meeting_url} target="_blank" rel="noopener noreferrer" className={btnSmall}>
                    {t("account.join")}
                  </a>
                ) : null}
                {b.manage_url ? (
                  <Link to={b.manage_url} className={btnSmall}>
                    {t("account.manage")}
                  </Link>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
