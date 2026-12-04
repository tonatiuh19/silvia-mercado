import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { btnPrimary } from "@/components/site/primitives";
import { logger } from "@/utils/logger";

export default function NotFound() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  useEffect(() => logger.warn("router", "404", pathname), [pathname]);
  return (
    <section className="px-4 py-28 text-center">
      <PageMeta title={t("meta.notFound.title")} description={t("meta.notFound.description")} noIndex />
      <p className="font-display text-7xl font-bold text-pink">404</p>
      <h1 className="mt-4 font-display text-3xl font-semibold text-navy-950">{t("notFound.title")}</h1>
      <p className="mx-auto mt-2 max-w-md text-slate-600">{t("notFound.text")}</p>
      <Link to="/" className={`${btnPrimary} mt-8`}>
        {t("common.goHome")}
      </Link>
    </section>
  );
}
