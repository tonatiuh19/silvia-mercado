import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { LeadForm } from "@/components/site/LeadForm";
import { Eyebrow, Reveal, SilviaPhoto } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";

export default function CapituloGratis() {
  const { t } = useTranslation();
  const benefits = useList("freeChapter.benefits");
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-secondary to-white px-4 py-12 sm:px-6 md:py-20">
      <PageMeta path="/capitulo-gratis" />
      <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
        <Reveal className="relative order-2 mx-auto w-full max-w-xs lg:order-1 lg:max-w-sm">
          <div aria-hidden className="absolute inset-x-4 bottom-0 top-12 rounded-[2.5rem] bg-gradient-to-br from-pink to-navy" />
          <SilviaPhoto name="silvia-rosa" alt={t("freeChapter.photoAlt")} className="relative mx-auto aspect-[2/3] w-full object-contain object-bottom" />
        </Reveal>
        <Reveal className="order-1 min-w-0 lg:order-2">
          <Eyebrow>{t("freeChapter.eyebrow")}</Eyebrow>
          <h1 className="font-display text-[2rem] font-semibold leading-[1.1] text-navy-950 sm:text-5xl">{t("freeChapter.title")}</h1>
          <p className="mt-5 text-lg text-slate-600">{t("freeChapter.text")}</p>
          <ul className="mt-6 space-y-2.5">
            {benefits.map((b) => (
              <li key={b} className="flex items-center gap-3 font-medium text-navy-950">
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-tint text-pink-ink">
                  <Check className="h-4 w-4" />
                </span>
                {b}
              </li>
            ))}
          </ul>
          <div className="mt-8 max-w-md rounded-3xl bg-white p-5 shadow-xl shadow-navy/5 ring-1 ring-border sm:p-6">
            <LeadForm withName />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
