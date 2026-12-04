import { useEffect, useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import PageMeta, { blogPostMeta } from "@/components/PageMeta";
import { LeadForm } from "@/components/site/LeadForm";
import { Eyebrow, btnPink } from "@/components/site/primitives";
import { formatDateLong } from "@/lib/format";
import { renderMarkdown } from "@/lib/markdown";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchPost } from "@/store/slices/siteSlice";

const CTA_PATH = { libro: "/libro", consulta: "/agendar", capitulo: "/capitulo-gratis" } as const;

export default function BlogPost() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const dispatch = useAppDispatch();
  const { post, postLoading, postError } = useAppSelector((s) => s.site);

  useEffect(() => {
    void dispatch(fetchPost(slug));
  }, [dispatch, slug]);

  const html = useMemo(() => (post ? renderMarkdown(post.body_md) : ""), [post]);

  if (postLoading || (!post && !postError)) return <div className="mx-auto my-20 h-96 max-w-3xl animate-pulse rounded-3xl bg-secondary px-4" aria-busy />;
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
  return (
    <article className="px-4 pb-24 pt-10 sm:px-6">
      <PageMeta {...blogPostMeta(post, t(`blog.categories.${post.category}`))} />
      <div className="mx-auto max-w-3xl">
        <Link to="/blog" className="inline-flex items-center gap-1 text-sm font-semibold text-navy hover:text-pink-ink">
          <ArrowLeft className="h-4 w-4" /> {t("blog.back")}
        </Link>
        <Eyebrow>{t(`blog.categories.${post.category}`)}</Eyebrow>
        <h1 className="mt-2 font-display text-[2rem] font-semibold leading-tight text-navy-950 sm:text-5xl">{post.title}</h1>
        {post.published_at ? <p className="mt-3 text-sm text-slate-500">{t("blog.published", { date: formatDateLong(post.published_at) })}</p> : null}
        {post.cover_url ? <img src={post.cover_url} alt="" className="mt-8 aspect-[16/9] w-full rounded-3xl object-cover" /> : null}
        <div className="prose-sm prose-article mt-8" dangerouslySetInnerHTML={{ __html: html }} />

        <aside className="mt-14 rounded-[2rem] bg-gradient-to-br from-navy to-navy-950 p-6 text-white shadow-2xl sm:p-10">
          <h2 className="font-display text-2xl font-semibold">{t(`blog.ctas.${post.cta}.title`)}</h2>
          <p className="mt-2 text-white/75">{t(`blog.ctas.${post.cta}.text`)}</p>
          <Link to={CTA_PATH[post.cta]} className={`${btnPink} mt-6`}>
            {t(`blog.ctas.${post.cta}.button`)}
          </Link>
        </aside>
        <div className="mt-10 rounded-3xl bg-secondary p-6 sm:p-8">
          <p className="mb-4 font-display text-xl font-semibold text-navy-950">{t("blog.newsletterTitle")}</p>
          <LeadForm source="newsletter" />
        </div>
      </div>
    </article>
  );
}
