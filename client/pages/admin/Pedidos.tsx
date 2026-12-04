import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, FileText, Truck } from "lucide-react";
import type { OrderStatus } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { inputClass } from "@/components/site/primitives";
import { formatMXN, formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchOrders } from "@/store/slices/adminSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

const STATUSES: OrderStatus[] = ["paid", "fulfilled", "shipped", "refunded", "cancelled", "pending", "expired"];

export default function AdminPedidos() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [params, setParams] = useSearchParams();
  const status = params.get("estado") || "";
  const { orders, loading } = useAppSelector((s) => s.admin);
  useEffect(() => {
    void dispatch(fetchOrders(status));
  }, [dispatch, status]);
  return (
    <PortalPage
      title={t("admin.nav.orders")}
      actions={
        <label className="flex min-w-0 items-center gap-2 text-sm">
          <span className="sr-only">{t("admin.orders.filter")}</span>
          <select value={status} onChange={(e) => setParams(e.target.value ? { estado: e.target.value } : {})} className={`${inputClass} py-2`}>
            <option value="">{t("common.all")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.order.${s}`)}
              </option>
            ))}
          </select>
        </label>
      }
    >
      {loading["admin/orders"] && !orders.length ? (
        <ListSkeleton rows={5} />
      ) : !orders.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("admin.orders.empty")}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-3xl bg-white ring-1 ring-border">
          {orders.map((o) => (
            <li key={o.id}>
              <Link to={`/admin/pedidos/${o.id}`} className="flex min-w-0 items-center gap-3 p-4 transition hover:bg-secondary">
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-2 font-semibold text-navy-950">
                    <span>{o.order_number}</span>
                    <StatusBadge group="order" status={o.status} />
                    {o.status === "paid" && o.shipping ? <Truck className="h-4 w-4 text-pink-ink" aria-label={t("admin.stats.toShip")} /> : null}
                    {o.needs_invoice && !o.invoice_sent_at ? <FileText className="h-4 w-4 text-pink-ink" aria-label={t("admin.stats.invoices")} /> : null}
                  </p>
                  <p className="truncate text-sm text-slate-600">
                    {o.contact_name} · {o.items.map((i) => i.name).join(", ")}
                  </p>
                  <p className="text-xs text-slate-500">
                    {formatShortDate(o.created_at)} · {formatMXN(o.total_cents)}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
