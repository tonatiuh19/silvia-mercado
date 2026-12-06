import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowRight, ChevronLeft, ChevronRight, Clock, Search, X } from "lucide-react";
import type { BlogCategory, BlogPostSummary } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { LeadForm } from "@/components/site/LeadForm";
import { PageHero, Reveal } from "@/components/site/primitives";
import { BlogImage } from "@/components/site/BlogImage";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { BLOG_PAGE_SIZE, fetchPosts } from "@/store/slices/siteSlice";
import { PostCardsSkeleton } from "@/components/ui/Skeleton";

export const BLOG_CATEGORIES: BlogCategory[] = ["ahorro", "inversion", "deudas", "retiro", "habitos"];

function PostCard({ p, featured = false, index }: { p: BlogPostSummary; featured?: boolean; index: number }) {
  const { t } = useTranslation();
  return (
    <Reveal delay={index * 0.04} className={cn("group min-w-0 overflow-hidden rounded-3xl bg-white shadow-lg shadow-navy/5 ring-1 ring-border transition hover:shadow-xl hover:shadow-navy/10", featured && "md:col-span-2")}>
      <Link to={`/blog/${p.slug}`} className={cn("flex h-full flex-col", featured && "md:grid md:grid-cols-[1.15fr_1fr]")}>
        <div className="overflow-hidden">
          {p.cover || p.cover_url ? (
            <BlogImage image={p.cover} fallbackSrc={p.cover_url} alt={p.cover?.alt ?? p.cover_alt ?? ""} sizes={featured ? "(min-width: 768px) 560px, 100vw" : "(min-width: 768px) 480px, 100vw"} className={cn("aspect-[16/9] w-full object-cover transition duration-500 group-hover:scale-[1.03]", featured && "md:h-full md:aspect-auto")} priority={featured} />
          ) : (
            <div aria-hidden className={cn("aspect-[16/9] w-full bg-gradient-to-br from-navy to-pink", featured && "md:h-full md:aspect-auto")} />
          )}
        </div>
        <div className={cn("flex flex-1 flex-col p-6", featured && "md:p-8")}>
          <p className="text-xs font-semibold uppercase tracking-widest text-pink-ink">{t(`blog.categories.${p.category}`)}</p>
          <h2 className={cn("mt-2 font-display font-semibold text-navy-950", featured ? "text-2xl sm:text-3xl" : "text-xl")}>{p.title}</h2>
          <p className="mt-2 flex-1 text-sm text-slate-600">{p.excerpt}</p>
          <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
            {p.published_at ? <span>{formatShortDate(p.published_at)}</span> : null}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" aria-hidden /> {t("blog.readingTime", { count: p.reading_minutes })}
            </span>
          </p>
          <span className="mt-4 inline-flex items-center gap-1 text-sm font-semibold text-navy">
            {t("blog.readMore")} <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
          </span>
        </div>
      </Link>
    </Reveal>
  );
}

export default function Blog() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { tag = "" } = useParams();
  const [params, setParams] = useSearchParams();
  const raw = params.get("categoria") as BlogCategory | null;
  const category = raw && BLOG_CATEGORIES.includes(raw) ? raw : "";
  const q = params.get("q") ?? "";
  const page = Math.max(1, Number(params.get("pagina")) || 1);
  const { posts, postsTotal, postsTags, postsLoading, postsQuery } = useAppSelector((s) => s.site);
  const [text, setText] = useState(q);

  useEffect(() => {
    void dispatch(fetchPosts({ category, tag, q, page }));
  }, [category, tag, q, page, dispatch]);

  // Debounced search into the URL (shareable, back button works).
  useEffect(() => {
    if (text.trim() === q) return;
    const id = window.setTimeout(() => {
      const next = new URLSearchParams(params);
      if (text.trim()) next.set("q", text.trim());
      else next.delete("q");
      next.delete("pagina");
      setParams(next, { replace: true });
    }, 350);
    return () => window.clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "pagina") next.delete("pagina");
    setParams(next);
  };
  const pages = Math.max(1, Math.ceil(postsTotal / BLOG_PAGE_SIZE));
  const tagName = tag ? postsTags.find((x) => x.slug === tag)?.name ?? tag.replace(/-/g, " ") : "";
  const firstLoad = postsLoading && (!postsQuery || !posts.length);
  const filtered = Boolean(q || category || tag);

  return (
    <>
      {tag ? <PageMeta title={t("blog.tagTitle", { tag: tagName })} description={t("blog.tagDescription", { tag: tagName })} canonical={`/blog/tema/${tag}`} /> : <PageMeta path="/blog" />}
      <PageHero eyebrow={tag ? t("blog.tagEyebrow") : t("blog.eyebrow")} title={tag ? tagName : t("blog.title")} subtitle={tag ? t("blog.tagSubtitle") : t("blog.subtitle")} />
      <section className="px-4 pb-24 sm:px-6">
        <div className="mx-auto max-w-5xl space-y-8">
          <div className="space-y-4">
            <label className="relative block max-w-md">
              <span className="sr-only">{t("blog.search")}</span>
              <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" aria-hidden />
              <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={t("blog.search")} className="w-full rounded-full border border-border bg-white py-3 pl-12 pr-10 text-base text-navy-950 outline-none transition focus:border-pink focus:ring-2 focus:ring-pink/30" />
              {text ? (
                <button type="button" onClick={() => setText("")} aria-label={t("blog.clearSearch")} className="absolute right-3 top-1/2 grid h-7 w-7 -translate-y-1/2 place-items-center rounded-full text-slate-400 hover:bg-secondary">
                  <X className="h-4 w-4" />
                </button>
              ) : null}
            </label>
            <ul className="flex flex-wrap gap-2" aria-label={t("blog.categoriesLabel")}>
              {(["", ...BLOG_CATEGORIES] as const).map((c) => (
                <li key={c || "all"}>
                  <button type="button" aria-pressed={category === c} onClick={() => set("categoria", c)} className={cn("rounded-full px-4 py-2 text-sm font-medium transition", category === c ? "bg-navy text-white" : "bg-secondary text-navy hover:bg-pink-tint")}>
                    {c ? t(`blog.categories.${c}`) : t("blog.all")}
                  </button>
                </li>
              ))}
            </ul>
            {postsTags.length && !tag ? (
              <p className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-slate-500">{t("blog.popularTags")}</span>
                {postsTags.slice(0, 10).map((x) => (
                  <Link key={x.slug} to={`/blog/tema/${x.slug}`} className="rounded-full bg-white px-3 py-1 text-navy ring-1 ring-border transition hover:ring-pink">
                    #{x.name}
                  </Link>
                ))}
              </p>
            ) : tag ? (
              <Link to="/blog" className="inline-flex items-center gap-1 text-sm font-semibold text-navy hover:text-pink-ink">
                <ChevronLeft className="h-4 w-4" /> {t("blog.allPosts")}
              </Link>
            ) : null}
          </div>

          {firstLoad ? (
            <PostCardsSkeleton />
          ) : posts.length ? (
            <div className={cn("space-y-6 transition-opacity", postsLoading && "opacity-50")} aria-busy={postsLoading}>
              {filtered ? <p className="text-sm text-slate-500" aria-live="polite">{t("blog.results", { count: postsTotal })}</p> : null}
              <div className="grid gap-6 md:grid-cols-2">
                {posts.map((p, i) => (
                  <PostCard key={p.id} p={p} index={i} featured={i === 0 && page === 1 && !filtered} />
                ))}
              </div>
              {pages > 1 ? (
                <nav className="flex items-center justify-center gap-3 pt-2" aria-label={t("blog.pages")}>
                  <button type="button" disabled={page <= 1} onClick={() => set("pagina", String(page - 1))} className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-sm font-semibold text-navy ring-1 ring-border disabled:opacity-40">
                    <ChevronLeft className="h-4 w-4" /> {t("blog.newer")}
                  </button>
                  <span className="text-sm text-slate-500">{t("blog.pageOf", { page, pages })}</span>
                  <button type="button" disabled={page >= pages} onClick={() => set("pagina", String(page + 1))} className="inline-flex items-center gap-1 rounded-full bg-white px-4 py-2 text-sm font-semibold text-navy ring-1 ring-border disabled:opacity-40">
                    {t("blog.older")} <ChevronRight className="h-4 w-4" />
                  </button>
                </nav>
              ) : null}
            </div>
          ) : filtered ? (
            <div className="rounded-3xl bg-white p-8 text-center ring-1 ring-border">
              <p className="text-slate-600">{t("blog.noResults")}</p>
              <Link to="/blog" onClick={() => setText("")} className="mt-3 inline-block text-sm font-semibold text-navy underline">
                {t("blog.allPosts")}
              </Link>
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
