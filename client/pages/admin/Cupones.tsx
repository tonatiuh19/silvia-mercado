import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import type { Coupon, CouponInput, CouponScope } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { formatMXN, formatShortDate, localInputToIso } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteCoupon, fetchProducts, saveCoupon } from "@/store/slices/adminSlice";
import { GridCards, GridToolbar, useAdminGrid } from "@/components/admin/AdminGrid";

/** Form state: pesos and local dates as the admin types them; converted on save. */
type Draft = {
  code: string;
  description: string;
  discount_type: "percent" | "fixed";
  value: string;
  applies_to: CouponScope;
  product_skus: string[];
  starts_on: string;
  expires_on: string;
  max_uses: string;
  once_per_customer: boolean;
  min_purchase: string;
  active: boolean;
};

const EMPTY: Draft = { code: "", description: "", discount_type: "percent", value: "", applies_to: "all", product_skus: [], starts_on: "", expires_on: "", max_uses: "", once_per_customer: false, min_purchase: "", active: true };

/** Mexico City day boundaries: valid from 00:00 of the start day until 23:59:59 of the expiry day. */
const dayStart = (d: string) => (d ? localInputToIso(`${d}T00:00`) : null);
const dayEnd = (d: string) => (d ? new Date(new Date(localInputToIso(`${d}T23:59`)).getTime() + 59_000).toISOString() : null);
const localDay = (iso: string | null) => (iso ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date(iso)) : "");

export function draftToInput(d: Draft): CouponInput {
  const num = (v: string) => (v.trim() === "" ? null : Number(v));
  return {
    code: d.code.trim().toUpperCase(),
    description: d.description.trim() || null,
    discount_type: d.discount_type,
    discount_value: d.discount_type === "percent" ? Number(d.value) : Math.round(Number(d.value) * 100),
    applies_to: d.applies_to,
    product_skus: d.applies_to === "products" ? d.product_skus : [],
    starts_at: dayStart(d.starts_on),
    expires_at: dayEnd(d.expires_on),
    max_uses: num(d.max_uses),
    once_per_customer: d.once_per_customer,
    min_purchase_cents: d.min_purchase.trim() === "" ? null : Math.round(Number(d.min_purchase) * 100),
    active: d.active,
  };
}

function couponToDraft(c: Coupon): Draft {
  return {
    code: c.code,
    description: c.description ?? "",
    discount_type: c.discount_type,
    value: c.discount_type === "percent" ? String(c.discount_value) : String(c.discount_value / 100),
    applies_to: c.applies_to,
    product_skus: c.product_skus,
    starts_on: localDay(c.starts_at),
    expires_on: localDay(c.expires_at),
    max_uses: c.max_uses == null ? "" : String(c.max_uses),
    once_per_customer: c.once_per_customer,
    min_purchase: c.min_purchase_cents == null ? "" : String(c.min_purchase_cents / 100),
    active: c.active,
  };
}

export default function Cupones() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { products, saving, error } = useAppSelector((s) => s.admin);
  const g = useAdminGrid("coupons", "/admin/coupons", { filters: ["state", "type"] });
  const [editing, setEditing] = useState<{ id: number | null; d: Draft } | null>(null);

  useEffect(() => {
    void dispatch(fetchProducts());
  }, [dispatch]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setEditing((e) => (e ? { ...e, d: { ...e.d, [k]: v } } : e));
  const status = (c: Coupon) =>
    !c.active ? t("admin.coupons.inactive") : c.expires_at && new Date(c.expires_at) < new Date() ? t("admin.coupons.expired") : c.max_uses != null && c.uses_count >= c.max_uses ? t("admin.coupons.usedUp") : null;

  return (
    <PortalPage
      title={t("admin.nav.coupons")}
      actions={
        <button type="button" className={btnSmall} onClick={() => setEditing({ id: null, d: EMPTY })}>
          <Plus className="h-4 w-4" /> {t("admin.coupons.new")}
        </button>
      }
    >
      {editing ? (
        <form
          className="mb-5 grid gap-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:grid-cols-2 sm:p-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await dispatch(saveCoupon({ id: editing.id, body: draftToInput(editing.d) }));
            if (saveCoupon.fulfilled.match(r)) {
              setEditing(null);
              void g.reload();
            }
          }}
        >
          <Field label={t("admin.coupons.code")} hint={t("admin.coupons.codeHint")}>
            <input value={editing.d.code} onChange={(e) => set("code", e.target.value.toUpperCase().replace(/\s+/g, ""))} maxLength={40} className={cn(inputClass, "uppercase tracking-wider")} />
          </Field>
          <Field label={t("admin.coupons.description")} optional>
            <input value={editing.d.description} onChange={(e) => set("description", e.target.value)} maxLength={255} className={inputClass} />
          </Field>
          <Field label={t("admin.coupons.type")}>
            <select value={editing.d.discount_type} onChange={(e) => set("discount_type", e.target.value as Draft["discount_type"])} className={inputClass}>
              {(["percent", "fixed"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`admin.coupons.types.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={editing.d.discount_type === "percent" ? t("admin.coupons.valuePercent") : t("admin.coupons.valueFixed")} hint={editing.d.discount_type === "percent" ? t("admin.coupons.free") : undefined}>
            <input type="number" inputMode="numeric" min={1} max={editing.d.discount_type === "percent" ? 100 : undefined} step={1} value={editing.d.value} onChange={(e) => set("value", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.coupons.scope")}>
            <select value={editing.d.applies_to} onChange={(e) => set("applies_to", e.target.value as CouponScope)} className={inputClass}>
              {(["all", "books", "services", "products"] as const).map((k) => (
                <option key={k} value={k}>
                  {t(`admin.coupons.scopes.${k}`)}
                </option>
              ))}
            </select>
          </Field>
          {editing.d.applies_to === "products" ? (
            <fieldset className="sm:col-span-2">
              <legend className="mb-2 text-sm font-medium text-navy-950">{t("admin.coupons.products")}</legend>
              <div className="flex flex-wrap gap-2">
                {products.map((p) => {
                  const on = editing.d.product_skus.includes(p.sku);
                  return (
                    <button key={p.sku} type="button" aria-pressed={on} onClick={() => set("product_skus", on ? editing.d.product_skus.filter((x) => x !== p.sku) : [...editing.d.product_skus, p.sku])} className={cn("rounded-full px-3 py-1.5 text-sm font-medium ring-1", on ? "bg-navy text-white ring-navy" : "bg-white text-navy ring-border")}>
                      {p.name}
                    </button>
                  );
                })}
              </div>
            </fieldset>
          ) : null}
          <Field label={t("admin.coupons.startsOn")}>
            <input type="date" value={editing.d.starts_on} onChange={(e) => set("starts_on", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.coupons.expiresOn")}>
            <input type="date" value={editing.d.expires_on} onChange={(e) => set("expires_on", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.coupons.maxUses")}>
            <input type="number" inputMode="numeric" min={1} step={1} value={editing.d.max_uses} onChange={(e) => set("max_uses", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.coupons.minPurchase")}>
            <input type="number" inputMode="numeric" min={0} step={1} value={editing.d.min_purchase} onChange={(e) => set("min_purchase", e.target.value)} className={inputClass} />
          </Field>
          <label className="flex items-center gap-3 text-sm font-medium text-navy-950">
            <input type="checkbox" className="h-5 w-5" checked={editing.d.once_per_customer} onChange={(e) => set("once_per_customer", e.target.checked)} /> {t("admin.coupons.oncePerCustomer")}
          </label>
          <label className="flex items-center gap-3 text-sm font-medium text-navy-950">
            <input type="checkbox" className="h-5 w-5" checked={editing.d.active} onChange={(e) => set("active", e.target.checked)} /> {t("admin.coupons.active")}
          </label>
          <div className="sm:col-span-2">
            <FormError error={error} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? <Spinner /> : null} {t("common.save")}
            </button>
            <button type="button" className={btnSmall} onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : (
        <FormError error={error} />
      )}

      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.coupons.search")}
        filters={[
          { key: "state", label: t("common.status"), options: [{ value: "live", label: t("admin.coupons.stateLive") }, { value: "expired", label: t("admin.coupons.expired") }, { value: "used_up", label: t("admin.coupons.usedUp") }, { value: "inactive", label: t("admin.coupons.inactive") }] },
          { key: "type", label: t("admin.coupons.type"), options: [{ value: "percent", label: t("admin.coupons.typePercent") }, { value: "fixed", label: t("admin.coupons.typeFixed") }] },
        ]}
        sortOptions={[
          { value: "created_at:desc", label: t("admin.grid.newest") },
          { value: "uses:desc", label: t("admin.coupons.byUses") },
          { value: "expires_at:asc", label: t("admin.coupons.byExpiry") },
          { value: "code:asc", label: t("admin.coupons.byCode") },
        ]}
      />
      <GridCards<Coupon>
        api={g}
        empty={t("admin.coupons.empty")}
        rows={3}
        render={(c) => {
            const badge = status(c);
            return (
              <div className={cn(badge && "opacity-70")}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <p className="break-all font-mono text-lg font-bold tracking-wider text-navy-950">{c.code}</p>
                  {badge ? <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{badge}</span> : null}
                </div>
                <p className="mt-1 font-semibold text-pink-ink">
                  {c.discount_type === "percent" ? t("admin.coupons.summaryPercent", { value: c.discount_value }) : t("admin.coupons.summaryFixed", { value: formatMXN(c.discount_value) })} · {t(`admin.coupons.scopes.${c.applies_to}`)}
                </p>
                {c.applies_to === "products" ? <p className="text-xs text-slate-500">{c.product_skus.map((sku) => products.find((p) => p.sku === sku)?.name ?? sku).join(", ")}</p> : null}
                {c.description ? <p className="mt-1 text-sm text-slate-600">{c.description}</p> : null}
                <p className="mt-2 text-xs text-slate-500">
                  {c.max_uses != null ? t("admin.coupons.usesOf", { count: c.uses_count, max: c.max_uses }) : t("admin.coupons.uses", { count: c.uses_count })} · {c.expires_at ? t("admin.coupons.expires", { date: formatShortDate(c.expires_at) }) : t("admin.coupons.noExpiry")}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={btnSmall} onClick={() => setEditing({ id: c.id, d: couponToDraft(c) })}>
                    {t("common.edit")}
                  </button>
                  <button type="button" className={btnSmall} onClick={async () => {
                      await dispatch(saveCoupon({ id: c.id, body: { ...draftToInput(couponToDraft(c)), starts_at: c.starts_at, expires_at: c.expires_at, active: !c.active } }));
                      void g.reload();
                    }}>
                    {c.active ? t("admin.coupons.deactivate") : t("admin.coupons.activate")}
                  </button>
                  {c.uses_count === 0 ? (
                    <button type="button" className={btnSmall} onClick={async () => {
                      if (!window.confirm(t("common.confirmDelete"))) return;
                      await dispatch(deleteCoupon(c.id));
                      void g.reload();
                    }}>
                      {t("common.delete")}
                    </button>
                  ) : null}
                </div>
              </div>
            );
        }}
      />
    </PortalPage>
  );
}
