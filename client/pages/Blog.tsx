import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight } from "lucide-react";
import type { BlogCategory } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { LeadForm } from "@/components/site/LeadForm";
import { PageHero, Reveal } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPosts } from "@/store/slices/siteSlice";

export const BLOG_CATEGORIES: BlogCategory[] = ["ahorro", "inversion", "deudas", "retiro", "habitos"];

export default function Blog() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [params, setParams] = useSearchParams();
  const raw = params.get("categoria") as BlogCategory | null;
  const category = raw && BLOG_CATEGORIES.includes(raw) ? raw : "";
  const { posts, postsLoading } = useAppSelector((s) => s.site);

  useEffect(() => {
    void dispatch(fetchPosts(category));
  }, [category, dispatch]);

  return (
    <>
      <PageMeta path="/blog" />
      <PageHero eyebrow={t("blog.eyebrow")} title={t("blog.title")} subtitle={t("blog.subtitle")} />
      <section className="px-4 pb-24 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-10">
          <div>
            <ul className="flex flex-wrap gap-2">
              {(["", ...BLOG_CATEGORIES] as const).map((c) => (
                <li key={c || "all"}>
                  <button
                    type="button"
                    aria-pressed={category === c}
                    onClick={() => setParams(c ? { categoria: c } : {}, { replace: true })}
                    className={cn("rounded-full px-4 py-2 text-sm font-medium transition", category === c ? "bg-navy text-white" : "bg-secondary text-navy hover:bg-pink-tint")}
                  >
                    {c ? t(`blog.categories.${c}`) : t("blog.all")}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          {postsLoading && !posts.length ? (
            <div className="grid gap-6 md:grid-cols-2">{[0, 1].map((i) => <div key={i} className="h-72 animate-pulse rounded-3xl bg-secondary" />)}</div>
          ) : posts.length ? (
            <div className="grid gap-6 md:grid-cols-2">
              {posts.map((p, i) => (
                <Reveal key={p.id} delay={i * 0.05} className="group min-w-0 overflow-hidden rounded-3xl bg-white shadow-lg shadow-navy/5 ring-1 ring-border">
                  <Link to={`/blog/${p.slug}`} className="flex h-full flex-col">
                    {p.cover_url ? <img src={p.cover_url} alt="" loading="lazy" className="aspect-[16/9] w-full object-cover transition duration-500 group-hover:scale-[1.03]" /> : <div aria-hidden className="aspect-[16/9] w-full bg-gradient-to-br from-navy to-pink" />}
                    <div className="flex flex-1 flex-col p-6">
                      <p className="text-xs font-semibold uppercase tracking-widest text-pink-ink">
                        {t(`blog.categories.${p.category}`)}
                        {p.published_at ? ` · ${formatShortDate(p.published_at)}` : ""}
                      </p>
                      <h2 className="mt-2 font-display text-xl font-semibold text-navy-950">{p.title}</h2>
                      <p className="mt-2 flex-1 text-sm text-slate-600">{p.excerpt}</p>
                      <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-navy">
                        {t("blog.readMore")} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                      </span>
                    </div>
                  </Link>
                </Reveal>
              ))}
            </div>
          ) : (
            <Reveal className="rounded-[2rem] bg-gradient-to-br from-navy to-navy-950 p-6 text-white shadow-2xl sm:p-12">
              <h2 className="font-display text-3xl font-semibold">{t("blog.emptyTitle")}</h2>
              <p className="mt-3 max-w-xl text-white/75">{t("blog.emptyText")}</p>
              <div className="mt-8 max-w-md">
                <LeadForm source="newsletter" tone="dark" />
              </div>
            </Reveal>
          )}
        </div>
      </section>
    </>
  );
}
