import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { Product } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import { formatMXN } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchProducts, patchProduct } from "@/store/slices/adminSlice";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";

function ProductEditor({ p }: { p: Product }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const saving = useAppSelector((s) => s.admin.saving);
  const [price, setPrice] = useState(String(p.price_cents / 100));
  const [compare, setCompare] = useState(p.compare_at_cents ? String(p.compare_at_cents / 100) : "");
  const [features, setFeatures] = useState(p.features.join("\n"));
  const [active, setActive] = useState(p.active);
  const [popular, setPopular] = useState(p.popular);
  return (
    <li className="min-w-0 rounded-3xl bg-white p-5 ring-1 ring-border">
      <p className="font-display text-lg font-semibold text-navy-950">{p.name}</p>
      <p className="text-sm text-slate-500">
        {p.sku} · {formatMXN(p.price_cents)}
        {p.billing === "monthly" ? ` ${t("common.perMonth")}` : ""}
      </p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Field label={t("admin.products.price")}>
          <input type="number" min={10} step={1} inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t("admin.products.compareAt")} optional>
          <input type="number" min={0} step={1} inputMode="numeric" value={compare} onChange={(e) => setCompare(e.target.value)} className={inputClass} />
        </Field>
        <Field label={t("admin.products.features")} className="sm:col-span-2">
          <textarea rows={4} value={features} onChange={(e) => setFeatures(e.target.value)} className={inputClass} />
        </Field>
        <label className="flex items-center gap-3 text-sm font-medium text-navy-950">
          <input type="checkbox" className="h-5 w-5" checked={active} onChange={(e) => setActive(e.target.checked)} /> {t("admin.products.active")}
        </label>
        <label className="flex items-center gap-3 text-sm font-medium text-navy-950">
          <input type="checkbox" className="h-5 w-5" checked={popular} onChange={(e) => setPopular(e.target.checked)} /> {t("admin.products.popular")}
        </label>
      </div>
      <button
        type="button"
        className={`${btnPrimary} mt-4`}
        disabled={saving}
        onClick={() =>
          dispatch(
            patchProduct({
              sku: p.sku,
              patch: { price_cents: Math.round(Number(price) * 100), compare_at_cents: compare ? Math.round(Number(compare) * 100) : null, features: features.split("\n").map((x) => x.trim()).filter(Boolean), active, popular },
            }),
          )
        }
      >
        {saving ? <Spinner /> : null} {t("common.save")}
      </button>
    </li>
  );
}

export default function Precios() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { products, error, loaded } = useAppSelector((s) => s.admin);
  useEffect(() => {
    void dispatch(fetchProducts());
  }, [dispatch]);
  return (
    <PortalPage title={t("admin.nav.products")} lead={t("admin.products.intro")}>
      <FormError error={error} />
      {!loaded["admin/products"] ? (
        <SkeletonRegion as="ul" className="mt-3 grid gap-4 lg:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <li key={i} className="rounded-3xl bg-white p-5 ring-1 ring-border">
              <Sk className="h-5 w-2/3" />
              <Sk className="mt-2 h-3.5 w-1/3" />
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <Sk className="h-12 rounded-2xl" />
                <Sk className="h-12 rounded-2xl" />
              </div>
              <Sk className="mt-4 h-10 w-28 rounded-full" />
            </li>
          ))}
        </SkeletonRegion>
      ) : (
        <ul className="mt-3 grid gap-4 lg:grid-cols-2">
          {products.map((p) => (
            <ProductEditor key={`${p.sku}-${p.price_cents}-${p.active}`} p={p} />
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
