import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, CalendarCheck, CheckCircle2, Clock, Download, Truck } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import AuthCard from "@/components/portal/AuthCard";
import { FormError, btnGhost, btnPrimary } from "@/components/site/primitives";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMe } from "@/store/slices/authSlice";
import { confirmCheckout } from "@/store/slices/checkoutSlice";
import { StatusCardSkeleton } from "@/components/ui/Skeleton";

/** After the card form / OXXO slip. Confirms with the API (which asks Stripe directly), so it works before the webhook. */
export default function GraciasCompra() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [params] = useSearchParams();
  const orderNumber = (params.get("orden") || "").toUpperCase();
  const auth = useAppSelector((s) => s.auth.customer);
  const { confirming, confirmed: order, confirmError, paymentStatus } = useAppSelector((s) => s.checkout);

  useEffect(() => {
    if (!auth.bootstrapped) void dispatch(fetchMe("customer"));
  }, [auth.bootstrapped, dispatch]);

  useEffect(() => {
    if (auth.user && orderNumber) void dispatch(confirmCheckout(orderNumber));
  }, [auth.user, dispatch, orderNumber]);

  // Card payments can take a few seconds to settle at the bank: re-check briefly before showing "pending".
  useEffect(() => {
    if (!order || order.status !== "pending" || paymentStatus === "processing") return;
    const id = window.setTimeout(() => void dispatch(confirmCheckout(order.order_number)), 2500);
    return () => window.clearTimeout(id);
  }, [dispatch, order, paymentStatus]);

  const paid = order && ["paid", "fulfilled", "shipped"].includes(order.status);
  return (
    <section className="px-4 py-14 sm:px-6 sm:py-20">
      <PageMeta title={t("meta.thanks.title")} description={t("meta.thanks.description")} noIndex />
      <div className="mx-auto max-w-2xl rounded-3xl bg-white p-6 shadow-xl ring-1 ring-border sm:p-10">
        {!auth.bootstrapped || (confirming && !order) || (auth.user && orderNumber && !order && !confirmError) ? (
          <StatusCardSkeleton label={t("thanks.confirming")} />
        ) : !auth.user ? (
          <AuthCard actor="customer" />
        ) : !order || !orderNumber ? (
          <div className="text-center">
            <FormError error={confirmError} />
            <p className="mt-4 text-slate-600">{t("thanks.missing")}</p>
            <Link to="/cuenta/pedidos" className={`${btnPrimary} mt-6`}>
              {t("thanks.toAccount")}
            </Link>
          </div>
        ) : (
          <div>
            <div className="text-center">
              {paid ? <CheckCircle2 className="mx-auto h-14 w-14 text-pink" /> : <Clock className="mx-auto h-14 w-14 text-pink" />}
              <h1 className="mt-4 font-display text-3xl font-semibold text-navy-950">{paid ? t("thanks.paidTitle") : t("thanks.pendingTitle")}</h1>
              <p className="mt-2 text-slate-600">{paid ? t("thanks.paidText", { email: order.contact_email }) : paymentStatus === "processing" ? t("thanks.pendingText") : t("thanks.checkingText")}</p>
              <p className="mt-1 text-sm font-semibold text-navy">{t("thanks.order", { number: order.order_number })}</p>
            </div>
            {paid && order.ebooks?.length ? (
              <div className="mt-8 rounded-2xl bg-secondary p-5 text-center">
                <p className="font-semibold text-navy-950">{t("thanks.ebooksReady")}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  {order.ebooks.map((b) => (
                    <Link key={b.slug} to={`/cuenta/libros/${b.slug}`} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-navy px-5 font-semibold text-white">
                      <BookOpen className="h-4 w-4" /> {t("account.books.readNamed", { title: b.title })}
                    </Link>
                  ))}
                </div>
                <p className="mt-2 text-xs text-slate-500">{t("thanks.ebooksHint")}</p>
              </div>
            ) : null}
            {paid && order.downloads.length ? (
              <div className="mt-8 rounded-2xl bg-secondary p-5">
                <p className="flex items-center gap-2 font-semibold text-navy-950">
                  <Download className="h-5 w-5" /> {t("thanks.downloads")}
                </p>
                {order.downloads.some((d) => d.available) ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {order.downloads
                      .filter((d) => d.available)
                      .map((d) => (
                        <a key={d.format} href={`/api/me/orders/${order.id}/download/${d.format}`} className={btnGhost}>
                          {d.format.toUpperCase()}
                        </a>
                      ))}
                  </div>
                ) : (
                  <p className="mt-2 text-sm text-slate-600">{t("thanks.downloadsPending")}</p>
                )}
              </div>
            ) : null}
            {order.booking ? (
              <div className="mt-4 rounded-2xl bg-pink-tint p-5">
                <p className="flex items-center gap-2 font-semibold text-navy-950">
                  <CalendarCheck className="h-5 w-5" /> {t("thanks.session")}
                </p>
                <p className="mt-1 text-navy-950">{formatWhen(order.booking.starts_at)}</p>
                <p className="mt-1 text-sm text-slate-600">{t("thanks.sessionNote")}</p>
              </div>
            ) : null}
            {order.shipping ? (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-secondary p-5 text-sm text-navy-950">
                <Truck className="mt-0.5 h-5 w-5 shrink-0" /> {t("thanks.shipping")}
              </p>
            ) : null}
            <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
              <Link to="/cuenta" className={btnPrimary}>
                {t("thanks.toAccount")}
              </Link>
              <Link to="/" className={btnGhost}>
                {t("thanks.home")}
              </Link>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
