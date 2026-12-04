import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { ServiceCards } from "@/components/site/ServiceCards";
import { Eyebrow, PageHero, Reveal, btnPrimary } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";

export default function Servicios() {
  const { t } = useTranslation();
  const steps = useList<{ title: string; text: string }>("services.steps");

  return (
    <>
      <PageMeta path="/servicios" />
      <PageHero eyebrow={t("services.eyebrow")} title={t("services.title")} subtitle={t("services.subtitle")} />
      <section className="px-4 pb-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <ServiceCards />
          <p className="mx-auto mt-10 max-w-2xl text-center text-xs leading-relaxed text-slate-500">{t("services.disclaimer")}</p>
        </div>
      </section>
      <section className="bg-secondary px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-5xl">
          <Reveal className="mb-12 text-center">
            <Eyebrow>{t("services.how.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("services.how.title")}</h2>
          </Reveal>
          <ol className="grid gap-6 md:grid-cols-3">
            {steps.map((s, i) => (
              <Reveal as="li" key={s.title} delay={i * 0.08} className="min-w-0 rounded-3xl bg-white p-7 shadow-lg shadow-navy/5">
                <span className="font-display text-4xl font-bold text-pink">{i + 1}</span>
                <h3 className="mt-3 font-display text-xl font-semibold text-navy-950">{s.title}</h3>
                <p className="mt-2 text-sm text-slate-600">{s.text}</p>
              </Reveal>
            ))}
          </ol>
          <div className="mt-12 text-center">
            <Link to="/agendar" className={btnPrimary}>
              {t("services.cta")}
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}
