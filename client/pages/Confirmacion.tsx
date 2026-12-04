import { CheckCircle2, MailX, XCircle } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { btnPrimary } from "@/components/site/primitives";

/** Landing for the lead confirm / unsubscribe links (the API redirects here with ?estado=). */
export default function Confirmacion() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const estado = (["ok", "baja", "invalido"].includes(params.get("estado") || "") ? params.get("estado") : "invalido") as "ok" | "baja" | "invalido";
  const Icon = estado === "ok" ? CheckCircle2 : estado === "baja" ? MailX : XCircle;
  const cta = estado === "ok" ? { to: "/libro", label: t("confirmation.ok.cta") } : estado === "invalido" ? { to: "/capitulo-gratis", label: t("confirmation.invalido.cta") } : { to: "/", label: t("common.goHome") };
  return (
    <section className="px-4 py-20 sm:px-6">
      <PageMeta title={t("meta.confirmation.title")} description={t("meta.confirmation.description")} noIndex />
      <div className="mx-auto max-w-xl rounded-3xl bg-white p-8 text-center shadow-xl ring-1 ring-border sm:p-12">
        <Icon className="mx-auto h-14 w-14 text-pink" />
        <h1 className="mt-4 font-display text-3xl font-semibold text-navy-950">{t(`confirmation.${estado}.title`)}</h1>
        <p className="mt-3 text-slate-600">{t(`confirmation.${estado}.text`)}</p>
        <Link to={cta.to} className={`${btnPrimary} mt-8`}>
          {cta.label}
        </Link>
      </div>
    </section>
  );
}
