import { BadgeCheck, Check, Clock, Crown, TrendingUp, type LucideIcon } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Product } from "@shared/api";
import { cn } from "@/lib/cn";
import { formatMXN } from "@/lib/format";
import { useAppSelector } from "@/store/hooks";
import { Reveal, btnPrimary } from "./primitives";

const ICONS: Record<string, LucideIcon> = { "svc-audit": BadgeCheck, "svc-wealth-plan": TrendingUp, "svc-vip": Crown };

export function useProducts(kind: Product["kind"]): { products: Product[]; loading: boolean } {
  const { data, loading } = useAppSelector((s) => s.site);
  return { products: (data?.products ?? []).filter((p) => p.kind === kind).sort((a, b) => a.sort_order - b.sort_order), loading: loading && !data };
}

export function PriceTag({ product, className }: { product: Product; className?: string }) {
  const { t } = useTranslation();
  return (
    <p className={className}>
      <span className="font-display text-3xl font-bold text-navy">{formatMXN(product.price_cents)}</span>{" "}
      <span className="text-sm text-slate-500">{product.billing === "monthly" ? t("common.perMonth") : t("common.oneTime")}</span>
    </p>
  );
}

export function CardSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-6 lg:grid-cols-3" aria-busy>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="h-96 animate-pulse rounded-3xl bg-white/70 shadow-sm" />
      ))}
    </div>
  );
}

export function ServiceCards() {
  const { t } = useTranslation();
  const { products, loading } = useProducts("service");
  if (loading) return <CardSkeleton />;
  return (
    <div className="grid gap-6 lg:grid-cols-3">
      {products.map((s, i) => {
        const Icon = ICONS[s.sku] ?? BadgeCheck;
        return (
          <Reveal key={s.sku} delay={i * 0.08} className={cn("relative flex min-w-0 flex-col rounded-3xl bg-white p-6 shadow-lg shadow-navy/5 transition-shadow duration-300 hover:shadow-2xl hover:shadow-navy/15 sm:p-7", s.popular && "ring-2 ring-pink")}>
            {s.popular && <span className="absolute -top-3 left-7 rounded-full bg-pink px-3 py-1 text-xs font-bold text-navy-950">{t("common.popular")}</span>}
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-secondary text-navy">
              <Icon />
            </span>
            <h3 className="mt-4 font-display text-xl font-semibold text-navy-950">{s.name}</h3>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
              <Clock className="h-4 w-4" /> {s.billing === "monthly" ? t("serviceCard.monthly") : t("serviceCard.duration", { count: s.duration_min ?? 0 })}
            </p>
            <PriceTag product={s} className="mt-4" />
            <ul className="my-6 flex-1 space-y-2.5 text-sm text-slate-700">
              {s.features.map((item) => (
                <li key={item} className="flex gap-2">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-pink-ink" />
                  {item}
                </li>
              ))}
            </ul>
            <Link to={`/agendar?sku=${s.sku}`} className={btnPrimary}>
              {t("serviceCard.reserve")}
            </Link>
          </Reveal>
        );
      })}
    </div>
  );
}
