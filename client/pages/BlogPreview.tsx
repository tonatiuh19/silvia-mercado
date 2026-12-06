import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Eye } from "lucide-react";
import type { BlogPreviewResponse } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { ArticleSkeleton } from "@/components/ui/Skeleton";
import { api, formatAxiosError } from "@/lib/api";
import { formatWhen } from "@/lib/format";
import { ArticleView } from "./BlogPost";

/**
 * Private preview of an unpublished version (signed link from the editor, 7 days). Renders the exact
 * article component readers get; never indexed (noindex meta + X-Robots-Tag + robots).
 */
export default function BlogPreview() {
  const { t } = useTranslation();
  const { token = "" } = useParams();
  const [data, setData] = useState<BlogPreviewResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(null);
    api
      .get<BlogPreviewResponse>(`/public/blog-preview/${encodeURIComponent(token)}`)
      .then((r) => live && setData(r.data))
      .catch((e) => live && setError(formatAxiosError(e)));
    return () => {
      live = false;
    };
  }, [token]);
  if (error)
    return (
      <section className="px-4 py-28 text-center">
        <PageMeta title={t("blog.previewMissingTitle")} description="" noIndex />
        <h1 className="font-display text-3xl font-semibold text-navy-950">{error === "errors.previewExpired" ? t("blog.previewExpired") : t("blog.previewMissingTitle")}</h1>
        <p className="mt-3 text-slate-600">{t("blog.previewMissingText")}</p>
      </section>
    );
  if (!data) return <ArticleSkeleton />;
  return (
    <>
      <div role="status" className="sticky top-0 z-40 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 bg-navy-950 px-4 py-2 text-center text-sm text-white">
        <Eye className="h-4 w-4 text-pink" aria-hidden />
        <strong>{t("blog.previewBanner")}</strong>
        <span className="text-white/70">{t("blog.previewExpires", { when: formatWhen(data.expires_at) })}</span>
      </div>
      <ArticleView post={data.post} related={data.related} seo={data.seo} preview />
    </>
  );
}
