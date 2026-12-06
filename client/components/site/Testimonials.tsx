import { Quote } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useAppSelector } from "@/store/hooks";
import { Eyebrow, Reveal } from "./primitives";

const NONE: never[] = [];

/** Real testimonials only (published + permission confirmed in the admin). Renders nothing when there are none. */
export function Testimonials() {
  const { t } = useTranslation();
  // Select the stored array itself (a `?? []` inside the selector makes a new array every render).
  const items = useAppSelector((s) => s.site.data?.testimonials) ?? NONE;
  if (!items.length) return null;
  return (
    <section className="px-4 py-20 sm:px-6">
      <div className="mx-auto max-w-6xl">
        <Reveal className="mx-auto mb-12 max-w-2xl text-center">
          <Eyebrow>{t("home.testimonials.eyebrow")}</Eyebrow>
          <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("home.testimonials.title")}</h2>
        </Reveal>
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {items.map((x, i) => (
            <Reveal key={x.id} delay={i * 0.06} className="flex min-w-0 flex-col rounded-3xl bg-white p-7 shadow-lg shadow-navy/5 ring-1 ring-border">
              <Quote className="h-8 w-8 text-pink" />
              <blockquote className="mt-4 flex-1 text-slate-700">{x.quote}</blockquote>
              <figcaption className="mt-6 flex items-center gap-3">
                {x.photo_url ? <img src={x.photo_url} alt="" className="h-11 w-11 rounded-full object-cover" loading="lazy" /> : <span className="grid h-11 w-11 place-items-center rounded-full bg-secondary font-display font-bold text-navy">{x.first_name[0]}</span>}
                <span className="min-w-0">
                  <span className="block font-semibold text-navy-950">{x.first_name}</span>
                  {x.city ? <span className="block text-sm text-slate-500">{x.city}</span> : null}
                </span>
              </figcaption>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
