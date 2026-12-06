import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Booking } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { FormError, Spinner, btnSmall, inputClass } from "@/components/site/primitives";
import { GridCards, GridToolbar, useAdminGrid } from "@/components/admin/AdminGrid";
import { cn } from "@/lib/cn";
import { formatWhen } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { patchBooking } from "@/store/slices/adminSlice";

const SCOPES = ["upcoming", "past", "all"] as const;

export default function Citas() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const scope = (SCOPES as readonly string[]).includes(params.get("scope") ?? "") ? (params.get("scope") as (typeof SCOPES)[number]) : "upcoming";
  const g = useAdminGrid("bookings", "/admin/bookings", { filters: ["scope", "status"], tabs: ["scope"] });
  const error = useAppSelector((s) => s.admin.error);
  return (
    <PortalPage
      title={t("admin.nav.bookings")}
      actions={
        <div className="flex rounded-full bg-white p-1 ring-1 ring-border" role="tablist">
          {SCOPES.map((s) => (
            <button key={s} type="button" role="tab" aria-selected={scope === s} onClick={() => setParams(s === "upcoming" ? {} : { scope: s })} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold", scope === s ? "bg-navy text-white" : "text-navy")}>
              {t(`admin.bookings.${s}`)}
            </button>
          ))}
        </div>
      }
    >
      <FormError error={error} />
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.bookings.search")}
        filters={scope === "upcoming" ? [] : [{ key: "status", label: t("common.status"), options: (["confirmed", "completed", "cancelled", "no_show"] as const).map((s) => ({ value: s, label: t(`status.booking.${s}`) })) }]}
        sortOptions={[
          { value: "starts_at:asc", label: t("admin.bookings.sortSoonest") },
          { value: "starts_at:desc", label: t("admin.bookings.sortLatest") },
          { value: "customer:asc", label: t("admin.bookings.sortCustomer") },
        ]}
      />
      <GridCards<Booking> api={g} empty={t("admin.bookings.empty")} render={(b) => <BookingCard b={b} onChanged={() => void g.reload()} />} />
    </PortalPage>
  );
}

function BookingCard({ b, onChanged }: { b: Booking; onChanged: () => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [busy, setBusy] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const act = async (status: "completed" | "no_show" | "cancelled", why?: string) => {
    setBusy(status);
    const r = await dispatch(patchBooking({ id: b.id, status, reason: why }));
    setBusy(null);
    if (patchBooking.fulfilled.match(r)) {
      setCancelling(false);
      onChanged();
    }
  };
  return (
    <>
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
        cancelling ? (
          <form
            className="mt-4 space-y-2 rounded-2xl bg-pink-tint p-4"
            onSubmit={(e) => {
              e.preventDefault();
              void act("cancelled", reason.trim());
            }}
          >
            <label className="block text-sm font-semibold text-navy-950" htmlFor={`reason-${b.id}`}>
              {t("admin.bookings.cancelReason")}
            </label>
            <input id={`reason-${b.id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} autoFocus placeholder={t("admin.bookings.cancelPlaceholder")} className={inputClass} />
            <p className="text-xs text-slate-600">{t("admin.bookings.cancelNote")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className={cn(btnSmall, "bg-navy text-white")} disabled={Boolean(busy)}>
                {busy === "cancelled" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.confirmCancel")}
              </button>
              <button type="button" className={btnSmall} onClick={() => setCancelling(false)}>
                {t("common.back")}
              </button>
            </div>
          </form>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2">
            <button type="button" className={btnSmall} disabled={Boolean(busy)} onClick={() => void act("completed")}>
              {busy === "completed" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.complete")}
            </button>
            <button type="button" className={btnSmall} disabled={Boolean(busy)} onClick={() => void act("no_show")}>
              {busy === "no_show" ? <Spinner className="h-4 w-4" /> : null} {t("admin.bookings.noShow")}
            </button>
            <button type="button" className={btnSmall} disabled={Boolean(busy)} onClick={() => setCancelling(true)}>
              {t("admin.bookings.cancel")}
            </button>
          </div>
        )
      ) : null}
    </>
  );
}
