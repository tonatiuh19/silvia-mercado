import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import type { OrderStatus } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnGhost, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { formatMXN, formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchOrder, patchOrder } from "@/store/slices/adminSlice";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";

export default function PedidoDetalle() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const dispatch = useAppDispatch();
  const { order, saving, error, loading, loaded } = useAppSelector((s) => s.admin);
  const [carrier, setCarrier] = useState("");
  const [tracking, setTracking] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    void dispatch(fetchOrder(Number(id)));
  }, [dispatch, id]);
  useEffect(() => {
    if (order?.id === Number(id)) {
      setCarrier(order.carrier ?? "");
      setTracking(order.tracking_number ?? "");
      setNotes(order.notes ?? "");
    }
  }, [id, order]);

  if (!order || order.id !== Number(id)) {
    const back = <Link to="/admin/pedidos" className={btnSmall}><ArrowLeft className="h-4 w-4" /> {t("admin.orders.back")}</Link>;
    // A missing order used to shimmer forever: once the API answers, say so.
    if (!loading["admin/order"] && loaded["admin/order"]) return <PortalPage title={t("admin.nav.orders")} actions={back}><FormError error={error ?? "errors.notFound"} /></PortalPage>;
    return (
      <PortalPage title={t("admin.nav.orders")} actions={back}>
        <SkeletonRegion className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="divide-y divide-border rounded-3xl bg-white px-5 ring-1 ring-border">
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="grid gap-2 py-4 sm:grid-cols-[180px_minmax(0,1fr)]">
                <Sk className="h-3 w-24" />
                <Sk className={i % 2 ? "h-4 w-1/2" : "h-4 w-3/4"} />
              </div>
            ))}
          </div>
          <div className="space-y-3 rounded-3xl bg-white p-5 ring-1 ring-border">
            <Sk className="h-5 w-1/2" />
            <Sk className="h-12 w-full rounded-2xl" />
            <Sk className="h-12 w-full rounded-2xl" />
            <Sk className="h-11 w-full rounded-full" />
          </div>
        </SkeletonRegion>
      </PortalPage>
    );
  }
  const setStatus = (status: OrderStatus) => void dispatch(patchOrder({ id: order.id, patch: { status } }));
  const row = (k: string, v: React.ReactNode) => (
    <div className="grid gap-1 py-3 sm:grid-cols-[180px_minmax(0,1fr)]">
      <dt className="text-xs uppercase tracking-wide text-slate-500">{k}</dt>
      <dd className="min-w-0 break-words text-navy-950">{v}</dd>
    </div>
  );
  return (
    <PortalPage title={t("admin.orders.detailTitle", { number: order.order_number })} actions={<Link to="/admin/pedidos" className={btnSmall}><ArrowLeft className="h-4 w-4" /> {t("admin.orders.back")}</Link>}>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <dl className="min-w-0 divide-y divide-border rounded-3xl bg-white px-5 ring-1 ring-border">
          {row(t("common.status"), <StatusBadge group="order" status={order.status} />)}
          {row(t("admin.orders.customer"), `${order.contact_name} · ${order.contact_email} · ${order.contact_phone ?? ""}`)}
          {row(t("admin.orders.items"), order.items.map((i) => `${i.name} (${formatMXN(i.unit_price_cents)})`).join(", "))}
          {order.coupon_code ? row(t("admin.orders.coupon"), `${order.coupon_code} · −${formatMXN(order.discount_cents)}`) : null}
          {row(t("common.total"), order.total_cents === 0 ? t("checkout.free") : formatMXN(order.total_cents))}
          {order.paid_at ? row(t("admin.orders.paidAt"), formatWhen(order.paid_at)) : null}
          {order.payment_method ? row(t("admin.orders.method"), order.payment_method) : null}
          {order.booking ? row(t("admin.orders.session"), `${formatWhen(order.booking.starts_at)} · ${t(`status.booking.${order.booking.status}`)}`) : null}
          {order.shipping ? row(t("checkout.shipTo"), `${order.shipping.street} ${order.shipping.ext_number}${order.shipping.int_number ? ` int. ${order.shipping.int_number}` : ""}, ${order.shipping.neighborhood}, ${order.shipping.city}, ${order.shipping.state}, CP ${order.shipping.postal_code}${order.shipping.references ? ` (${order.shipping.references})` : ""}`) : null}
          {order.invoice ? row(t("admin.orders.invoiceTitle"), `RFC ${order.invoice.rfc} · ${order.invoice.legal_name} · régimen ${order.invoice.tax_regime} · uso ${order.invoice.cfdi_use} · CP ${order.invoice.postal_code}`) : null}
        </dl>
        <div className="min-w-0 space-y-4">
          <FormError error={error} />
          {order.shipping && order.status === "paid" ? (
            <div className="rounded-3xl bg-white p-5 ring-1 ring-border">
              <h2 className="font-display text-lg font-semibold text-navy-950">{t("admin.orders.shipTitle")}</h2>
              <div className="mt-3 space-y-3">
                <Field label={t("admin.orders.carrier")}>
                  <input value={carrier} onChange={(e) => setCarrier(e.target.value)} className={inputClass} placeholder="Estafeta, DHL, FedEx…" />
                </Field>
                <Field label={t("admin.orders.tracking")}>
                  <input value={tracking} onChange={(e) => setTracking(e.target.value)} className={inputClass} />
                </Field>
                <button type="button" className={`${btnPrimary} w-full`} disabled={saving || !carrier.trim() || !tracking.trim()} onClick={() => void dispatch(patchOrder({ id: order.id, patch: { status: "shipped", carrier, tracking_number: tracking } }))}>
                  {saving ? <Spinner /> : null} {t("admin.orders.markShipped")}
                </button>
              </div>
            </div>
          ) : null}
          {order.needs_invoice ? (
            <div className="rounded-3xl bg-white p-5 ring-1 ring-border">
              <h2 className="font-display text-lg font-semibold text-navy-950">{t("admin.orders.invoiceTitle")}</h2>
              <label className="mt-3 flex items-center gap-3 text-sm font-medium text-navy-950">
                <input type="checkbox" className="h-5 w-5" checked={Boolean(order.invoice_sent_at)} onChange={(e) => void dispatch(patchOrder({ id: order.id, patch: { invoice_sent: e.target.checked } }))} />
                {t("admin.orders.invoiceSent")}
              </label>
            </div>
          ) : null}
          <div className="rounded-3xl bg-white p-5 ring-1 ring-border">
            <Field label={t("admin.orders.notes")}>
              <textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
            </Field>
            <button type="button" className={`${btnGhost} mt-3 w-full`} disabled={saving} onClick={() => void dispatch(patchOrder({ id: order.id, patch: { notes } }))}>
              {t("admin.orders.saveNotes")}
            </button>
          </div>
          {["paid", "fulfilled", "shipped"].includes(order.status) ? (
            <div className="rounded-3xl bg-white p-5 ring-1 ring-border">
              <h2 className="font-display text-lg font-semibold text-navy-950">{t("admin.orders.statusActions")}</h2>
              <div className="mt-3 flex flex-wrap gap-2">
                {order.status !== "fulfilled" ? <button type="button" className={btnSmall} onClick={() => setStatus("fulfilled")}>{t("admin.orders.toFulfilled")}</button> : null}
                <button type="button" className={btnSmall} onClick={() => window.confirm(t("common.confirmDelete")) && setStatus("refunded")}>{t("admin.orders.toRefunded")}</button>
                {order.status === "paid" ? <button type="button" className={btnSmall} onClick={() => window.confirm(t("common.confirmDelete")) && setStatus("cancelled")}>{t("admin.orders.toCancelled")}</button> : null}
              </div>
              <p className="mt-2 text-xs text-slate-500">{t("admin.orders.refundHint")}</p>
            </div>
          ) : null}
        </div>
      </div>
    </PortalPage>
  );
}
