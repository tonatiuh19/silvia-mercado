import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Download, FileText, Truck } from "lucide-react";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { btnSmall } from "@/components/site/primitives";
import { formatMXN, formatShortDate, formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMyOrders } from "@/store/slices/accountSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

export default function Pedidos() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [params] = useSearchParams();
  const { orders, loadingOrders, loadedOrders } = useAppSelector((s) => s.account);
  const notice = params.get("descarga");

  useEffect(() => {
    void dispatch(fetchMyOrders());
  }, [dispatch]);

  return (
    <PortalPage title={t("account.nav.orders")}>
      {notice ? <p className="mb-4 rounded-2xl bg-pink-tint p-4 text-sm text-navy-950">{t(notice === "pendiente" ? "account.downloadPendingNotice" : "account.downloadExpired")}</p> : null}
      {loadingOrders && !loadedOrders ? (
        <ListSkeleton rows={3} actions={2} />
      ) : !orders.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("account.ordersEmpty")}</p>
      ) : (
        <ul className="space-y-4">
          {orders.map((o) => (
            <li key={o.id} className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-display text-lg font-semibold text-navy-950">{o.items.map((i) => i.name).join(", ")}</p>
                  <p className="text-sm text-slate-500">
                    {o.order_number} · {formatShortDate(o.created_at)} · {o.total_cents === 0 ? t("checkout.free") : formatMXN(o.total_cents)}
                  </p>
                  {o.coupon_code ? <p className="text-xs text-pink-ink">{t("account.coupon", { code: o.coupon_code, amount: formatMXN(o.discount_cents) })}</p> : null}
                </div>
                <StatusBadge group="order" status={o.status} />
              </div>
{o.ebooks?.length ? (
                <div className="mt-4 flex flex-wrap gap-2">
                  {o.ebooks.map((b) => (
                    <Link key={b.slug} to={`/cuenta/libros/${b.slug}`} className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-navy px-4 text-sm font-semibold text-white">
                      <BookOpen className="h-4 w-4" /> {t("account.books.readNamed", { title: b.title })}
                    </Link>
                  ))}
                </div>
              ) : null}
              {o.downloads.length ? (
                <div className="mt-4">
                  <p className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-navy-950">
                    <Download className="h-4 w-4" /> {t("account.downloads")}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {o.downloads.map((d) =>
                      d.available ? (
                        <a key={d.format} href={`/api/me/orders/${o.id}/download/${d.format}`} className={btnSmall}>
                          {d.format.toUpperCase()}
                        </a>
                      ) : (
                        <span key={d.format} className="inline-flex items-center rounded-full bg-secondary px-3 py-1.5 text-xs text-slate-500">
                          {d.format.toUpperCase()} · {t("account.downloadPending")}
                        </span>
                      ),
                    )}
                  </div>
                </div>
              ) : null}
              {o.tracking_number ? (
                <p className="mt-3 flex items-center gap-1.5 text-sm text-navy-950">
                  <Truck className="h-4 w-4 shrink-0" /> <span className="break-all">{t("account.tracking", { carrier: o.carrier, tracking: o.tracking_number })}</span>
                </p>
              ) : null}
              {o.booking ? <p className="mt-3 text-sm text-navy-950">{formatWhen(o.booking.starts_at)}</p> : null}
              {o.needs_invoice ? (
                <p className="mt-3 flex items-center gap-1.5 text-sm text-slate-600">
                  <FileText className="h-4 w-4" /> {o.invoice_sent_at ? t("account.invoiceSent") : t("account.invoiceRequested")}
                </p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
