import { motion, type Variants } from "framer-motion";
import { ArrowRight, BookOpen, CalendarCheck, Check, Download, Gift, Heart, ShieldCheck, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { ClientLogos } from "@/components/site/ClientLogos";
import { LeadForm } from "@/components/site/LeadForm";
import { ServiceCards } from "@/components/site/ServiceCards";
import { Testimonials } from "@/components/site/Testimonials";
import { Eyebrow, Reveal, SilviaPhoto, btnGhost, btnPink, btnPrimary } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";
import { useIsStaticRender } from "@/lib/staticRender";

const heroContainer: Variants = { hidden: {}, show: { transition: { staggerChildren: 0.12, delayChildren: 0.1 } } };
const heroItem: Variants = { hidden: { opacity: 0, y: 24 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease: [0.22, 1, 0.36, 1] } } };

export default function Index() {
  const { t } = useTranslation();
  const isStatic = useIsStaticRender();
  const stats = useList<{ value: string; label: string }>("home.stats");
  const bullets = useList("home.book.bullets");
  const dani = useList("home.compare.daniItems");
  const carolina = useList("home.compare.carolinaItems");

  return (
    <>
      <PageMeta path="/" />
      <section className="relative overflow-hidden bg-gradient-to-b from-secondary via-white to-white">
        <motion.div aria-hidden animate={{ y: [0, -24, 0] }} transition={{ duration: 9, repeat: Infinity, ease: "easeInOut" }} className="pointer-events-none absolute -top-32 right-0 h-64 w-64 sm:-right-32 sm:h-96 sm:w-96 rounded-full bg-pink/20 blur-3xl" />
        <motion.div aria-hidden animate={{ y: [0, 18, 0] }} transition={{ duration: 11, repeat: Infinity, ease: "easeInOut" }} className="pointer-events-none absolute left-0 top-72 h-56 w-56 sm:-left-40 sm:h-80 sm:w-80 rounded-full bg-navy/10 blur-3xl" />

        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-6 md:pt-16 lg:grid-cols-[1.1fr_1fr] lg:pb-20">
          <motion.div variants={heroContainer} initial={isStatic ? false : "hidden"} animate="show" className="min-w-0">
            <motion.h1 variants={heroItem} className="font-display text-[2.25rem] font-semibold leading-[1.08] text-navy-950 sm:text-5xl lg:text-6xl">
              {t("home.hero.titleBefore")} <span className="bg-gradient-to-r from-navy to-pink bg-clip-text text-transparent">{t("home.hero.titleEm")}</span>
            </motion.h1>
            <motion.p variants={heroItem} className="mt-6 max-w-xl text-lg text-slate-600">
              {t("home.hero.subtitleBefore")} <strong className="text-navy">{t("home.hero.subtitleEm")}</strong>
            </motion.p>
            <motion.div variants={heroItem} className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/agendar" className={btnPrimary}>
                <CalendarCheck className="h-5 w-5" /> {t("home.hero.ctaPrimary")}
              </Link>
              <Link to="/libro" className={btnGhost}>
                <BookOpen className="h-5 w-5" /> {t("home.hero.ctaSecondary")}
              </Link>
            </motion.div>
          </motion.div>

          <motion.div initial={isStatic ? false : { opacity: 0, scale: 0.94 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.9, delay: 0.2, ease: "easeOut" }} className="relative mx-auto w-full max-w-[22rem] sm:max-w-sm">
            <div aria-hidden className="absolute inset-x-4 bottom-0 top-10 rounded-[2.5rem] bg-gradient-to-br from-navy via-navy-800 to-pink" />
            <SilviaPhoto name="silvia-hero" alt={t("home.hero.photoAlt")} priority className="relative z-10 mx-auto aspect-[2/3] w-full object-contain object-bottom drop-shadow-2xl" sizes="(min-width: 1024px) 384px, 80vw" />
            <motion.div animate={{ y: [0, -8, 0] }} transition={{ duration: 5, repeat: Infinity, ease: "easeInOut" }} className="absolute -left-2 bottom-8 z-20 flex items-center gap-3 rounded-2xl bg-white p-3 pr-5 text-navy-950 shadow-xl sm:-left-6">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-pink-tint text-pink-ink">
                <ShieldCheck />
              </span>
              <span className="text-sm font-semibold leading-tight">
                {t("home.hero.badgeTitle")}
                <br />
                <span className="font-normal text-slate-500">{t("home.hero.badgeText")}</span>
              </span>
            </motion.div>
          </motion.div>
        </div>
      </section>

      <section aria-label={t("home.statsAria")} className="px-4 sm:px-6">
        <dl className="mx-auto -mt-2 grid max-w-6xl grid-cols-2 gap-px overflow-hidden rounded-3xl bg-border shadow-lg lg:grid-cols-4">
          {stats.map((s, i) => (
            <Reveal key={s.label} delay={i * 0.08} className="flex min-w-0 flex-col-reverse bg-white px-3 py-6 text-center">
              <dt className="mt-1 text-sm text-slate-600">{s.label}</dt>
              <dd className="font-display text-3xl font-bold text-navy sm:text-4xl">{s.value}</dd>
            </Reveal>
          ))}
        </dl>
      </section>

      <ClientLogos />

      <section className="bg-secondary px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mx-auto mb-12 max-w-2xl text-center">
            <Eyebrow>{t("home.services.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("home.services.title")}</h2>
          </Reveal>
          <ServiceCards />
        </div>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-2">
          <Reveal className="relative mx-auto w-full max-w-sm">
            <div aria-hidden className="absolute inset-x-6 bottom-0 top-16 rounded-[2.5rem] bg-pink-tint" />
            <SilviaPhoto name="silvia-libro" alt={t("home.book.photoAlt")} className="relative mx-auto aspect-[2/3] w-full object-contain object-bottom" />
          </Reveal>
          <Reveal className="min-w-0">
            <Eyebrow>{t("home.book.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("home.book.title")}</h2>
            <p className="mt-2 text-sm font-medium text-pink-ink">{t("home.book.acronym")}</p>
            <p className="mt-4 text-slate-600">{t("home.book.body")}</p>
            <ul className="mt-5 space-y-2.5">
              {bullets.map((b) => (
                <li key={b} className="flex items-center gap-3 font-medium text-navy-950">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-tint text-pink-ink">
                    <Check className="h-4 w-4" />
                  </span>
                  {b}
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/libro" className={btnPrimary}>
                {t("home.book.buy")} <ArrowRight className="h-5 w-5" />
              </Link>
              <Link to="/capitulo-gratis" className={btnGhost}>
                <Download className="h-5 w-5" /> {t("home.book.free")}
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="bg-navy-950 px-4 py-20 text-white sm:px-6">
        <div className="mx-auto max-w-5xl">
          <Reveal className="mb-12 text-center">
            <Eyebrow light>{t("home.compare.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold sm:text-4xl">{t("home.compare.title")}</h2>
          </Reveal>
          <div className="grid gap-6 md:grid-cols-2">
            <Reveal className="min-w-0 rounded-3xl bg-white/[0.06] p-6 ring-1 ring-pink/50 sm:p-7">
              <h3 className="flex items-center gap-2 font-display text-2xl font-semibold">
                <Heart className="text-pink" /> {t("home.compare.dani")}
              </h3>
              <ul className="mt-5 space-y-3">
                {dani.map((x) => (
                  <li key={x} className="flex gap-3">
                    <Check className="mt-0.5 h-5 w-5 shrink-0 text-pink" />
                    {x}
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={0.1} className="min-w-0 rounded-3xl bg-white/[0.03] p-6 ring-1 ring-white/10 sm:p-7">
              <h3 className="font-display text-2xl font-semibold text-white/80">{t("home.compare.carolina")}</h3>
              <ul className="mt-5 space-y-3 text-white/70">
                {carolina.map((x) => (
                  <li key={x} className="flex gap-3">
                    <X className="mt-0.5 h-5 w-5 shrink-0 text-white/40" />
                    {x}
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
          <Reveal className="mt-12 text-center">
            <p className="font-display text-xl text-white/90 sm:text-2xl">{t("home.compare.close")}</p>
            <Link to="/libro" className={`${btnPink} mt-7`}>
              {t("home.compare.cta")} <ArrowRight className="h-5 w-5" />
            </Link>
          </Reveal>
        </div>
      </section>

      <Testimonials />

      <section className="px-4 py-20 sm:px-6">
        <Reveal className="mx-auto grid max-w-5xl items-center gap-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-pink-tint to-secondary p-6 shadow-xl sm:p-8 md:grid-cols-2 md:p-12">
          <div className="min-w-0">
            <Eyebrow>{t("home.lead.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("home.lead.title")}</h2>
            <p className="mt-3 text-slate-600">{t("home.lead.text")}</p>
          </div>
          <LeadForm />
        </Reveal>
      </section>

      <section className="px-4 pb-20 sm:px-6">
        <Reveal className="mx-auto max-w-5xl rounded-[2rem] bg-gradient-to-br from-navy via-navy-800 to-navy-950 px-6 py-14 text-center text-white shadow-2xl sm:px-12">
          <Gift className="mx-auto mb-4 h-9 w-9 text-pink" />
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">{t("home.final.title")}</h2>
          <p className="mx-auto mt-3 max-w-xl text-white/75">{t("home.final.text")}</p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/agendar" className={btnPink}>
              <CalendarCheck className="h-5 w-5" /> {t("home.final.ctaBooking")}
            </Link>
            <Link to="/libro" className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-white/30 px-7 py-3 font-semibold text-white transition hover:bg-white/10">
              <BookOpen className="h-5 w-5" /> {t("home.final.ctaBook")}
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}
