import { Briefcase, Heart, ShieldCheck, Users, Wallet } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { ClientLogos } from "@/components/site/ClientLogos";
import { Eyebrow, PageHero, Reveal, SilviaPhoto, btnGhost, btnPrimary } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";

const VALUE_ICONS = [Heart, ShieldCheck, Briefcase, Wallet, Users];

export default function SobreMi() {
  const { t } = useTranslation();
  const facts = useList("about.facts");
  const timeline = useList<{ year: string; text: string }>("about.timeline");
  const specialties = useList("about.specialtyList");
  const values = useList<{ title: string; text: string }>("about.values");
  return (
    <>
      <PageMeta path="/sobre-mi" />
      <PageHero eyebrow={t("about.eyebrow")} title={t("about.title")} subtitle={t("about.subtitle")}>
        <Link to="/servicios" className={btnPrimary}>
          {t("about.ctaWork")}
        </Link>
        <Link to="/sobre-mi#historia" className={btnGhost}>
          {t("about.ctaStory")}
        </Link>
      </PageHero>

      <section className="px-4 pb-16 sm:px-6">
        <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-3 md:grid-cols-3">
          {facts.map((f, i) => (
            <Reveal as="li" key={f} delay={i * 0.05} className="min-w-0 rounded-2xl bg-white p-4 text-center text-sm font-semibold text-navy-950 shadow-md shadow-navy/5 ring-1 ring-border sm:p-5">
              {f}
            </Reveal>
          ))}
        </ul>
      </section>

      <section id="historia" className="scroll-mt-24 px-4 py-16 sm:px-6">
        <div className="mx-auto grid max-w-6xl items-start gap-12 lg:grid-cols-[1fr_1.2fr]">
          <Reveal className="relative mx-auto w-full max-w-sm lg:sticky lg:top-28">
            <div aria-hidden className="absolute inset-x-4 bottom-0 top-12 rounded-[2.5rem] bg-gradient-to-br from-secondary to-pink-tint" />
            <SilviaPhoto name="silvia-blanco" alt={t("about.photoAlt")} className="relative mx-auto aspect-[2/3] w-full object-contain object-bottom" />
          </Reveal>
          <div className="min-w-0">
            <Eyebrow>{t("about.story.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("about.story.title")}</h2>
            <ol className="relative mt-10 space-y-8 border-l-2 border-pink/40 pl-8">
              {timeline.map((x, i) => (
                <Reveal as="li" key={x.year} delay={i * 0.06} className="relative">
                  <span className="absolute -left-[41px] top-1 h-4 w-4 rounded-full bg-pink ring-4 ring-white" />
                  <p className="font-display text-xl font-bold text-navy">{x.year}</p>
                  <p className="mt-1 text-slate-700">{x.text}</p>
                </Reveal>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <section className="bg-navy-950 px-4 py-20 text-white sm:px-6">
        <Reveal className="mx-auto max-w-3xl text-center">
          <blockquote className="font-display text-2xl leading-relaxed sm:text-3xl">{t("about.mission")}</blockquote>
        </Reveal>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-10 max-w-2xl">
            <Eyebrow>{t("about.specialties.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("about.specialties.title")}</h2>
          </Reveal>
          <ul className="mb-14 flex flex-wrap gap-2.5">
            {specialties.map((s) => (
              <li key={s} className="rounded-full bg-secondary px-4 py-2 text-sm font-medium text-navy">
                {s}
              </li>
            ))}
          </ul>
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {values.map((v, i) => {
              const Icon = VALUE_ICONS[i % VALUE_ICONS.length];
              return (
                <Reveal key={v.title} delay={i * 0.06} className="min-w-0 rounded-3xl bg-white p-7 shadow-lg shadow-navy/5 ring-1 ring-border">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-pink-tint text-pink-ink">
                    <Icon />
                  </span>
                  <h3 className="mt-4 font-display text-xl font-semibold text-navy-950">{v.title}</h3>
                  <p className="mt-2 text-sm text-slate-600">{v.text}</p>
                </Reveal>
              );
            })}
          </div>
        </div>
      </section>

      <section className="bg-secondary px-4 sm:px-6">
        <ClientLogos />
      </section>

      <section className="px-4 py-20 sm:px-6">
        <Reveal className="mx-auto max-w-4xl rounded-[2rem] bg-gradient-to-br from-navy to-navy-950 px-6 py-14 text-center text-white shadow-2xl sm:px-12">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">{t("about.final.title")}</h2>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/agendar" className={btnPrimary}>
              {t("about.final.ctaBooking")}
            </Link>
            <Link to="/libro" className={btnGhost}>
              {t("about.final.ctaBook")}
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}
