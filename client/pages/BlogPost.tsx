import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Check, Clock, Facebook, Link2, Linkedin, ListOrdered, MessageCircle, Share2 } from "lucide-react";
import type { BlogPost as Post, BlogPostSummary, Product, TocItem } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { LeadForm } from "@/components/site/LeadForm";
import { Eyebrow, SilviaPhoto, btnPink } from "@/components/site/primitives";
import { BlogImage } from "@/components/site/BlogImage";
import { cn } from "@/lib/cn";
import { formatDateLong, formatMXN, formatShortDate } from "@/lib/format";
import { SITE_URL } from "@/seo/pages";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPost, fetchSite } from "@/store/slices/siteSlice";
import { ArticleSkeleton } from "@/components/ui/Skeleton";

const CTA_PATH = { libro: "/libro", consulta: "/agendar", capitulo: "/capitulo-gratis" } as const;

/** 0–1 of the article read (the bar at the top). */
function useReadingProgress(el: HTMLElement | null) {
  const [p, setP] = useState(0);
  useEffect(() => {
    if (!el) return;
    const on = () => {
      const r = el.getBoundingClientRect();
      const total = r.height - window.innerHeight;
      setP(total > 0 ? Math.min(1, Math.max(0, -r.top / total)) : 1);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => {
      window.removeEventListener("scroll", on);
      window.removeEventListener("resize", on);
    };
  }, [el]);
  return p;
}

/** Which section is on screen (highlights the table of contents). */
function useActiveHeading(toc: TocItem[]) {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    if (!toc.length || typeof IntersectionObserver === "undefined") return;
    const obs = new IntersectionObserver((entries) => {
      const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
      if (visible) setActive(visible.target.id);
    }, { rootMargin: "-90px 0px -65% 0px" });
    for (const t of toc) {
      const h = document.getElementById(t.id);
      if (h) obs.observe(h);
    }
    return () => obs.disconnect();
  }, [toc]);
  return active;
}

function Toc({ toc, active, onPick }: { toc: TocItem[]; active: string | null; onPick?: () => void }) {
  return (
    <ol className="space-y-1.5 text-sm">
      {toc.map((x) => (
        <li key={x.id} className={x.level === 3 ? "pl-4" : ""}>
          <a href={`#${x.id}`} onClick={onPick} className={cn("block rounded-lg border-l-2 py-1 pl-3 transition", active === x.id ? "border-pink font-semibold text-navy-950" : "border-transparent text-slate-600 hover:text-navy")}>
            {x.text}
          </a>
        </li>
      ))}
    </ol>
  );
}

function ShareBar({ post }: { post: Post }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const url = `${SITE_URL}/blog/${post.slug}`;
  const text = `${post.title} — Silvia Mercado`;
  const enc = encodeURIComponent;
  const links = [
    { label: "WhatsApp", icon: MessageCircle, href: `https://wa.me/?text=${enc(`${text} ${url}`)}` },
    { label: "Facebook", icon: Facebook, href: `https://www.facebook.com/sharer/sharer.php?u=${enc(url)}` },
    { label: "LinkedIn", icon: Linkedin, href: `https://www.linkedin.com/sharing/share-offsite/?url=${enc(url)}` },
    { label: "X", icon: Share2, href: `https://twitter.com/intent/tweet?text=${enc(text)}&url=${enc(url)}` },
  ];
  const canNative = typeof navigator !== "undefined" && typeof navigator.share === "function";
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={t("blog.share")}>
      <span className="mr-1 text-sm font-semibold text-navy-950">{t("blog.share")}</span>
      {canNative ? (
        <button type="button" onClick={() => void navigator.share({ title: post.title, text: post.excerpt, url }).catch(() => undefined)} className="inline-flex h-10 items-center gap-1.5 rounded-full bg-navy px-4 text-sm font-semibold text-white">
          <Share2 className="h-4 w-4" /> {t("blog.shareNative")}
        </button>
      ) : null}
      {links.map(({ label, icon: Icon, href }) => (
        <a key={label} href={href} target="_blank" rel="noopener noreferrer" aria-label={t("blog.shareOn", { network: label })} className="grid h-10 w-10 place-items-center rounded-full bg-white text-navy ring-1 ring-border transition hover:ring-pink">
          <Icon className="h-4 w-4" />
        </a>
      ))}
      <button
        type="button"
        onClick={() => {
          void navigator.clipboard?.writeText(url).then(() => {
            setCopied(true);
            window.setTimeout(() => setCopied(false), 2000);
          });
        }}
        className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-navy ring-1 ring-border transition hover:ring-pink"
      >
        {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Link2 className="h-4 w-4" />} {copied ? t("blog.copied") : t("blog.copyLink")}
      </button>
    </div>
  );
}

export default function BlogPost() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { post, related, seo, redirect, postLoading, postError } = useAppSelector((s) => s.site);

  useEffect(() => {
    void dispatch(fetchPost(slug));
  }, [dispatch, slug]);
  // Renamed post: replace the URL (no extra history entry).
  useEffect(() => {
    if (redirect && redirect !== slug) navigate(`/blog/${redirect}`, { replace: true });
  }, [redirect, slug, navigate]);

  if (postLoading || (!post && !postError && !redirect)) return <ArticleSkeleton />;
  if (!post) {
    return (
      <section className="px-4 py-28 text-center">
        <PageMeta title={t("meta.notFound.title")} description={t("meta.notFound.description")} noIndex />
        <h1 className="font-display text-3xl font-semibold text-navy-950">{t("blog.notFoundTitle")}</h1>
        <Link to="/blog" className="mt-6 inline-block font-semibold text-navy underline">
          {t("blog.back")}
        </Link>
      </section>
    );
  }
  return <ArticleView post={post} related={related} seo={seo} />;
}

type ArticleSeo = { title: string; description: string; image: string | null; image_alt: string; json_ld: object } | null;

/** Product / newsletter cards placed in the text (<aside class="product-card" data-sku>): live name, price and button. */
function ProductCards({ root, products }: { root: HTMLElement | null; products: Product[] }) {
  const { t } = useTranslation();
  const [slots, setSlots] = useState<HTMLElement[]>([]);
  useEffect(() => {
    setSlots(root ? [...root.querySelectorAll<HTMLElement>("aside.product-card[data-sku]")] : []);
  }, [root]);
  return (
    <>
      {slots.map((el, i) => {
        const sku = el.dataset.sku ?? "";
        if (sku === "newsletter")
          return createPortal(
            <div className="not-prose rounded-3xl bg-secondary p-6">
              <p className="mb-3 font-display text-xl font-semibold text-navy-950">{t("blog.newsletterTitle")}</p>
              <LeadForm source="newsletter" />
            </div>,
            el,
            `card-${i}`,
          );
        const p = products.find((x) => x.sku === sku && x.active);
        if (!p) return null;
        const href = p.kind === "book" ? `/libro/comprar?sku=${p.sku}` : "/agendar";
        return createPortal(
          <div className="flex flex-col gap-4 rounded-3xl bg-gradient-to-br from-navy to-navy-950 p-6 text-white shadow-xl sm:flex-row sm:items-center">
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-widest text-pink">{p.kind === "book" ? t("blog.cardBook") : t("blog.cardService")}</p>
              <p className="mt-1 font-display text-xl font-semibold">{p.name}</p>
              {p.description ? <p className="mt-1 text-sm text-white/75">{p.description}</p> : null}
            </div>
            <div className="shrink-0 text-left sm:text-right">
              <p className="font-display text-2xl font-semibold">{formatMXN(p.price_cents)}</p>
              <Link to={href} className={`${btnPink} mt-2 min-h-10 px-5 py-2 text-sm no-underline`}>
                {p.kind === "book" ? t("blog.cardBuy") : t("blog.cardBook2")}
              </Link>
            </div>
          </div>,
          el,
          `card-${i}`,
        );
      })}
    </>
  );
}

/** The article as readers see it (the live page and the private preview render this same component). */
export function ArticleView({ post, related, seo, preview }: { post: Post; related: BlogPostSummary[]; seo: ArticleSeo; preview?: boolean }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const products = useAppSelector((s) => s.site.data?.products ?? []);
  const [articleEl, setArticleEl] = useState<HTMLElement | null>(null);
  const [bodyEl, setBodyEl] = useState<HTMLElement | null>(null);
  const [tocOpen, setTocOpen] = useState(false);
  const progress = useReadingProgress(articleEl);
  const active = useActiveHeading(post.toc);
  const hasCards = /class="product-card"/.test(post.body_html);
  useEffect(() => {
    if (hasCards && !products.length) void dispatch(fetchSite());
  }, [hasCards, products.length, dispatch]);
  const showToc = post.toc.length >= 3;
  return (
    <article className="px-4 pb-24 pt-10 sm:px-6">
      {preview && seo ? <PageMeta title={seo.title} description={seo.description} noIndex /> : null}
      {seo && !preview ? <PageMeta title={seo.title} description={seo.description} canonical={`/blog/${post.slug}`} image={seo.image ?? undefined} imageAlt={seo.image_alt} ogType="article" publishedTime={post.published_at} modifiedTime={post.updated_at} jsonLd={seo.json_ld} /> : null}
      <div className="fixed inset-x-0 top-0 z-50 h-1 origin-left bg-pink transition-transform duration-150" style={{ transform: `scaleX(${progress})` }} role="progressbar" aria-label={t("blog.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)} />
      <div className={cn("mx-auto", showToc ? "max-w-6xl lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:gap-12" : "max-w-3xl")}>
        <div ref={setArticleEl} className="mx-auto w-full min-w-0 max-w-3xl">
          <Link to="/blog" className="inline-flex items-center gap-1 text-sm font-semibold text-navy hover:text-pink-ink">
            <ArrowLeft className="h-4 w-4" /> {t("blog.back")}
          </Link>
          <div className="mt-6">
            <Link to={`/blog?categoria=${post.category}`}>
              <Eyebrow>{t(`blog.categories.${post.category}`)}</Eyebrow>
            </Link>
          </div>
          <h1 className="mt-2 font-display text-[2rem] font-semibold leading-tight text-navy-950 sm:text-5xl">{post.title}</h1>
          <p className="mt-4 text-lg text-slate-600">{post.excerpt}</p>
          <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-500">
            <span className="font-semibold text-navy-950">Silvia Mercado</span>
            {post.published_at ? <span>{formatDateLong(post.published_at)}</span> : null}
            <span className="inline-flex items-center gap-1">
              <Clock className="h-4 w-4" aria-hidden /> {t("blog.readingTime", { count: post.reading_minutes })}
            </span>
          </p>
          {post.cover || post.cover_url ? (
            <figure className="mt-8">
              <BlogImage image={post.cover} fallbackSrc={post.cover_url} alt={post.cover?.alt ?? post.cover_alt ?? ""} sizes="(min-width: 768px) 768px, 100vw" priority className="aspect-[16/9] w-full rounded-3xl object-cover" />
            </figure>
          ) : null}

          {showToc ? (
            <div className="mt-8 rounded-2xl bg-secondary p-4 lg:hidden">
              <button type="button" aria-expanded={tocOpen} onClick={() => setTocOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 text-left font-semibold text-navy-950">
                <span className="inline-flex items-center gap-2">
                  <ListOrdered className="h-4 w-4" /> {t("blog.toc")}
                </span>
                <span className="text-xs text-slate-500">{t("blog.tocCount", { count: post.toc.length })}</span>
              </button>
              {tocOpen ? (
                <div className="mt-3">
                  <Toc toc={post.toc} active={active} onPick={() => setTocOpen(false)} />
                </div>
              ) : null}
            </div>
          ) : null}

          <div ref={setBodyEl} className="prose-article mt-8" dangerouslySetInnerHTML={{ __html: post.body_html }} />
          {hasCards ? <ProductCards key={post.body_html} root={bodyEl} products={products} /> : null}

          {post.tags.length ? (
            <p className="mt-10 flex flex-wrap gap-2">
              {post.tags.map((x) => (
                <Link key={x.slug} to={`/blog/tema/${x.slug}`} rel="tag" className="rounded-full bg-secondary px-3 py-1 text-sm text-navy transition hover:bg-pink-tint">
                  #{x.name}
                </Link>
              ))}
            </p>
          ) : null}

          <div className="mt-8 border-y border-border py-5">
            <ShareBar post={post} />
          </div>

          <aside className="mt-10 flex flex-col gap-5 rounded-3xl bg-white p-6 ring-1 ring-border sm:flex-row sm:items-center">
            <SilviaPhoto name="silvia-hero" alt="Silvia Mercado" className="h-20 w-20 shrink-0 rounded-full object-cover" sizes="80px" />
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-pink-ink">{t("blog.authorEyebrow")}</p>
              <p className="mt-1 font-display text-xl font-semibold text-navy-950">Silvia Mercado</p>
              <p className="mt-1 text-sm text-slate-600">{t("blog.authorBio")}</p>
              <Link to="/sobre-mi" rel="author" className="mt-2 inline-block text-sm font-semibold text-navy hover:text-pink-ink">
                {t("blog.authorMore")}
              </Link>
            </div>
          </aside>

          <aside className="mt-10 rounded-[2rem] bg-gradient-to-br from-navy to-navy-950 p-6 text-white shadow-2xl sm:p-10">
            <h2 className="font-display text-2xl font-semibold">{t(`blog.ctas.${post.cta}.title`)}</h2>
            <p className="mt-2 text-white/75">{t(`blog.ctas.${post.cta}.text`)}</p>
            <Link to={CTA_PATH[post.cta]} className={`${btnPink} mt-6`}>
              {t(`blog.ctas.${post.cta}.button`)}
            </Link>
          </aside>

          {related.length ? (
            <section className="mt-14">
              <h2 className="font-display text-2xl font-semibold text-navy-950">{t("blog.related")}</h2>
              <ul className="mt-5 grid gap-4 sm:grid-cols-3">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link to={`/blog/${r.slug}`} className="group block h-full overflow-hidden rounded-2xl bg-white ring-1 ring-border transition hover:ring-pink">
                      {r.cover || r.cover_url ? <BlogImage image={r.cover} fallbackSrc={r.cover_url} alt="" sizes="(min-width: 640px) 240px, 100vw" className="aspect-[16/9] w-full object-cover" /> : <div aria-hidden className="aspect-[16/9] bg-gradient-to-br from-navy to-pink" />}
                      <div className="p-4">
                        <p className="font-semibold text-navy-950 group-hover:text-pink-ink">{r.title}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          {r.published_at ? formatShortDate(r.published_at) : ""} · {t("blog.readingTime", { count: r.reading_minutes })}
                        </p>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <div className="mt-10 rounded-3xl bg-secondary p-6 sm:p-8">
            <p className="mb-4 font-display text-xl font-semibold text-navy-950">{t("blog.newsletterTitle")}</p>
            <LeadForm source="newsletter" />
          </div>
        </div>

        {showToc ? (
          <aside className="hidden lg:block">
            <div className="sticky top-28">
              <p className="mb-3 text-xs font-semibold uppercase tracking-widest text-slate-500">{t("blog.toc")}</p>
              <Toc toc={post.toc} active={active} />
            </div>
          </aside>
        ) : null}
      </div>
    </article>
  );
}
