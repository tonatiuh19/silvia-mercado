import { Check, Download } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { useProducts } from "@/components/site/ServiceCards";
import { ProductCardsSkeleton } from "@/components/ui/Skeleton";
import { Eyebrow, Reveal, SilviaPhoto, btnGhost, btnPrimary } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";
import { cn } from "@/lib/cn";
import { formatMXN } from "@/lib/format";

export default function Libro() {
  const { t } = useTranslation();
  const { products, loading } = useProducts("book");
  const pillars = useList<{ letter: string; name: string; text: string }>("book.pillars.items");
  const errors = useList<{ title: string; text: string }>("book.errors.items");
  const objections = useList<{ q: string; a: string }>("book.objections");
  const bonuses = useList<{ name: string; text: string }>("book.bonuses.items");
  const faq = useList<{ q: string; a: string }>("book.faq.items");

  return (
    <>
      <PageMeta path="/libro" />
      <section className="relative overflow-hidden bg-gradient-to-b from-secondary to-white px-4 pb-16 pt-10 sm:px-6 md:pt-16">
        <div className="mx-auto grid max-w-6xl items-center gap-10 lg:grid-cols-2">
          <Reveal className="relative order-2 mx-auto w-full max-w-sm lg:order-1">
            <div aria-hidden className="absolute inset-x-4 bottom-0 top-12 rounded-[2.5rem] bg-gradient-to-br from-navy to-pink" />
            <SilviaPhoto name="silvia-libro" alt={t("book.photoAlt")} priority className="relative mx-auto aspect-[2/3] w-full object-contain object-bottom drop-shadow-2xl" />
          </Reveal>
          <Reveal className="order-1 min-w-0 lg:order-2">
            <Eyebrow>{t("book.eyebrow")}</Eyebrow>
            <h1 className="font-display text-[2rem] font-semibold leading-[1.1] text-navy-950 sm:text-5xl">{t("book.title")}</h1>
            <p className="mt-5 text-lg text-slate-600">{t("book.subtitle")}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link to="/libro#formatos" className={btnPrimary}>
                {t("book.buy")}
              </Link>
              <Link to="/capitulo-gratis" className={btnGhost}>
                <Download className="h-5 w-5" /> {t("book.free")}
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="px-4 py-16 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-6 text-lg text-slate-700">
          <Reveal>
            <p>{t("book.myth.p1")}</p>
          </Reveal>
          <Reveal>
            <p>
              {t("book.myth.p2Before")} <strong className="text-navy-950">{t("book.myth.p2Em")}</strong>
              {t("book.myth.p2After")}
            </p>
          </Reveal>
          <Reveal>
            <p className="font-display text-3xl font-semibold text-navy-950">{t("book.myth.close")}</p>
          </Reveal>
        </div>
      </section>

      <section className="bg-navy-950 px-4 py-20 text-white sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-12 max-w-2xl">
            <Eyebrow light>{t("book.pillars.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold sm:text-4xl">{t("book.pillars.title")}</h2>
          </Reveal>
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            {pillars.map((p, i) => (
              <Reveal as="li" key={p.name} delay={i * 0.06} className="min-w-0 rounded-3xl bg-white/[0.06] p-6 ring-1 ring-white/10">
                <span className="font-display text-5xl font-bold text-pink">{p.letter}</span>
                <h3 className="mt-3 font-display text-xl font-semibold">{p.name}</h3>
                <p className="mt-2 text-sm text-white/75">{p.text}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-12 max-w-2xl">
            <Eyebrow>{t("book.errors.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("book.errors.title")}</h2>
          </Reveal>
          <ol className="grid gap-5 md:grid-cols-2">
            {errors.map((e, i) => (
              <Reveal as="li" key={e.title} delay={i * 0.06} className="flex min-w-0 gap-5 rounded-3xl bg-white p-6 shadow-lg shadow-navy/5 ring-1 ring-border sm:p-7">
                <span className="font-display text-3xl font-bold text-pink">{i + 1}</span>
                <div className="min-w-0">
                  <h3 className="font-display text-lg font-semibold text-navy-950">{e.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600">{e.text}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </div>
      </section>

      <section className="bg-secondary px-4 py-20 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2">
          {objections.map((o, i) => (
            <Reveal key={o.q} delay={i * 0.1} className="min-w-0 rounded-3xl bg-white p-7 shadow-lg shadow-navy/5 sm:p-8">
              <p className="font-display text-xl font-semibold text-navy-950">{o.q}</p>
              <p className="mt-3 text-slate-600">{o.a}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <section id="formatos" className="scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-12 text-center">
            <Eyebrow>{t("book.formats.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("book.formats.title")}</h2>
          </Reveal>
          {loading ? (
            <ProductCardsSkeleton withIcon={false} />
          ) : (
            <div className="grid gap-6 lg:grid-cols-3">
              {products.map((p, i) => (
                <Reveal key={p.sku} delay={i * 0.08} className={cn("relative flex min-w-0 flex-col rounded-3xl bg-white p-6 shadow-lg shadow-navy/5 sm:p-7", p.popular && "ring-2 ring-pink")}>
                  {p.popular && <span className="absolute -top-3 left-7 rounded-full bg-pink px-3 py-1 text-xs font-bold text-navy-950">{t("common.popular")}</span>}
                  <h3 className="font-display text-xl font-semibold text-navy-950">{p.name}</h3>
                  {p.description ? <p className="mt-1 text-sm text-slate-500">{p.description}</p> : null}
                  <p className="mt-4 flex flex-wrap items-baseline gap-2">
                    <span className="font-display text-4xl font-bold text-navy">{formatMXN(p.price_cents)}</span>
                    {p.compare_at_cents && p.compare_at_cents > p.price_cents ? <span className="text-sm text-slate-400 line-through">{formatMXN(p.compare_at_cents)}</span> : null}
                  </p>
                  <ul className="my-6 flex-1 space-y-2.5 text-sm text-slate-700">
                    {p.features.map((item) => (
                      <li key={item} className="flex gap-2">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-pink-ink" />
                        {item}
                      </li>
                    ))}
                  </ul>
                  <Link to={`/libro/comprar?sku=${p.sku}`} className={cn(btnPrimary, "w-full")}>
                    {t("book.formats.buy")}
                  </Link>
                </Reveal>
              ))}
            </div>
          )}
          <p className="mt-6 text-center text-sm text-slate-500">{t("book.formats.note")}</p>
        </div>
      </section>

      <section className="px-4 pb-20 sm:px-6">
        <div className="mx-auto max-w-6xl">
          <Reveal className="mb-10 max-w-2xl">
            <Eyebrow>{t("book.bonuses.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("book.bonuses.title")}</h2>
          </Reveal>
          <ul className="grid gap-4 md:grid-cols-2">
            {bonuses.map((b, i) => (
              <Reveal as="li" key={b.name} delay={i * 0.05} className="min-w-0 rounded-2xl bg-white p-6 shadow-sm ring-1 ring-border">
                <h3 className="font-display text-lg font-semibold text-navy-950">{b.name}</h3>
                <p className="mt-1 text-sm text-slate-600">{b.text}</p>
              </Reveal>
            ))}
          </ul>
        </div>
      </section>

      <section className="bg-secondary px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <Reveal className="mb-10 text-center">
            <Eyebrow>{t("book.faq.eyebrow")}</Eyebrow>
            <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("book.faq.title")}</h2>
          </Reveal>
          <div className="space-y-3">
            {faq.map((f) => (
              <details key={f.q} className="group rounded-2xl bg-white p-5 shadow-sm ring-1 ring-border open:shadow-md">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 font-semibold text-navy-950 marker:hidden">
                  {f.q}
                  <span aria-hidden className="text-xl text-pink-ink transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-3 text-sm text-slate-600">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      <section className="px-4 py-20 sm:px-6">
        <Reveal className="mx-auto max-w-4xl rounded-[2rem] bg-gradient-to-br from-navy to-navy-950 px-6 py-14 text-center text-white shadow-2xl sm:px-12">
          <h2 className="font-display text-3xl font-semibold sm:text-4xl">{t("book.final.title")}</h2>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link to="/agendar" className={btnPrimary}>
              {t("book.final.cta")}
            </Link>
          </div>
        </Reveal>
      </section>
    </>
  );
}
