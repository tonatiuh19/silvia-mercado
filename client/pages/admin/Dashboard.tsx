import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PortalPage } from "@/components/portal/PortalShell";
import { formatMXN } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStats } from "@/store/slices/adminSlice";
import { StatGridSkeleton } from "@/components/ui/Skeleton";

export default function Dashboard() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const stats = useAppSelector((s) => s.admin.stats);
  useEffect(() => {
    void dispatch(fetchStats());
  }, [dispatch]);
  const tiles: Array<[string, string, string]> = stats
    ? [
        ["admin.stats.revenue", formatMXN(stats.revenue_month_cents), "/admin/pedidos"],
        ["admin.stats.orders", String(stats.orders_paid_month), "/admin/pedidos"],
        ["admin.stats.toShip", String(stats.orders_to_ship), "/admin/pedidos?status=to_ship"],
        ["admin.stats.invoices", String(stats.invoices_pending), "/admin/pedidos?status=invoice_pending"],
        ["admin.stats.upcoming", String(stats.upcoming_bookings), "/admin/citas"],
        ["admin.stats.messages", String(stats.messages_new), "/admin/mensajes?status=new"],
        ["admin.stats.leads", String(stats.leads_confirmed), "/admin/contactos?status=confirmed"],
        ["admin.stats.leadsMonth", String(stats.leads_month), "/admin/contactos"],
      ]
    : [];
  return (
    <PortalPage title={t("admin.nav.dashboard")}>
      {!stats ? (
        <StatGridSkeleton />
      ) : (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map(([k, v, to]) => (
              <Link key={k} to={to} className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border transition hover:ring-pink">
                <p className="text-xs font-medium text-slate-500">{t(k)}</p>
                <p className="mt-2 truncate font-display text-2xl font-bold text-navy sm:text-3xl">{v}</p>
              </Link>
            ))}
      </div>
      )}
    </PortalPage>
  );
}
