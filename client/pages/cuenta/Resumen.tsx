import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, BookOpen, CalendarCheck, CalendarPlus, Package } from "lucide-react";
import { PortalPage } from "@/components/portal/PortalShell";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMyBookings, fetchMyOrders } from "@/store/slices/accountSlice";
import { OverviewSkeleton } from "@/components/ui/Skeleton";

export default function Resumen() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.customer.user);
  const { orders, bookings, loadedOrders, loadedBookings } = useAppSelector((s) => s.account);

  useEffect(() => {
    void dispatch(fetchMyOrders());
    void dispatch(fetchMyBookings());
  }, [dispatch]);

  const next = bookings.filter((b) => b.status === "confirmed" && new Date(b.starts_at) > new Date()).sort((a, b) => a.starts_at.localeCompare(b.starts_at))[0];
  const hasBook = orders.some((o) => o.kind === "book");
  const card = "flex min-w-0 items-center justify-between gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border transition hover:ring-pink";
  return (
    <PortalPage title={user?.first_name ? t("account.hello", { name: user.first_name }) : t("account.helloFallback")} lead={t("account.overviewText")}>
      {!loadedOrders || !loadedBookings ? (
        <OverviewSkeleton />
      ) : (
        <>
      {next ? (
        <div className="mb-5 rounded-3xl bg-gradient-to-br from-navy to-navy-950 p-6 text-white">
          <p className="text-xs font-semibold uppercase tracking-widest text-pink">{next.product_name}</p>
          <p className="mt-2 font-display text-2xl font-semibold">{formatWhen(next.starts_at)}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            {next.meeting_url ? (
              <a href={next.meeting_url} target="_blank" rel="noopener noreferrer" className="rounded-full bg-pink px-4 py-2 text-sm font-semibold text-navy-950">
                {t("account.join")}
              </a>
            ) : null}
            {next.manage_url ? (
              <Link to={next.manage_url} className="rounded-full bg-white/10 px-4 py-2 text-sm font-semibold">
                {t("account.manage")}
              </Link>
            ) : null}
          </div>
        </div>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Link to="/cuenta/pedidos" className={card}>
          <span className="flex min-w-0 items-center gap-3 font-semibold text-navy-950">
            <Package className="h-6 w-6 shrink-0 text-navy" /> {t("account.cardOrders")} ({orders.length})
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" />
        </Link>
        <Link to="/cuenta/sesiones" className={card}>
          <span className="flex min-w-0 items-center gap-3 font-semibold text-navy-950">
            <CalendarCheck className="h-6 w-6 shrink-0 text-navy" /> {t("account.cardBookings")} ({bookings.length})
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" />
        </Link>
        {!hasBook ? (
          <Link to="/libro" className={card}>
            <span className="flex min-w-0 items-center gap-3 font-semibold text-navy-950">
              <BookOpen className="h-6 w-6 shrink-0 text-pink-ink" /> {t("account.cardBook")}
            </span>
            <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" />
          </Link>
        ) : null}
        <Link to="/agendar" className={card}>
          <span className="flex min-w-0 items-center gap-3 font-semibold text-navy-950">
            <CalendarPlus className="h-6 w-6 shrink-0 text-pink-ink" /> {t("account.cardBooking")}
          </span>
          <ArrowRight className="h-5 w-5 shrink-0 text-slate-400" />
        </Link>
      </div>
        </>
      )}
    </PortalPage>
  );
}
