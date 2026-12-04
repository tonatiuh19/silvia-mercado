import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ExternalLink } from "lucide-react";
import type { BlogCategory, BlogCta, BlogPost, BlogStatus } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { renderMarkdown } from "@/lib/markdown";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { clearPost, deletePost, fetchAdminPost, savePost } from "@/store/slices/adminSlice";
import { BLOG_CATEGORIES } from "@/pages/Blog";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";

type Draft = Pick<BlogPost, "title" | "slug" | "excerpt" | "body_md" | "category" | "cover_url" | "cta" | "status">;
const EMPTY: Draft = { title: "", slug: "", excerpt: "", body_md: "", category: "ahorro", cover_url: "", cta: "libro", status: "draft" };

export default function BlogEditor() {
  const { t } = useTranslation();
  const { id = "nuevo" } = useParams();
  const isNew = id === "nuevo";
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const { post, saving, error, loading, loaded } = useAppSelector((s) => s.admin);
  const [d, setD] = useState<Draft>(EMPTY);
  const [tab, setTab] = useState<"write" | "preview">("write");

  useEffect(() => {
    if (isNew) dispatch(clearPost());
    else void dispatch(fetchAdminPost(Number(id)));
  }, [dispatch, id, isNew]);
  useEffect(() => {
    if (!isNew && post?.id === Number(id)) setD({ title: post.title, slug: post.slug, excerpt: post.excerpt, body_md: post.body_md, category: post.category, cover_url: post.cover_url ?? "", cta: post.cta, status: post.status });
  }, [id, isNew, post]);

  const preview = useMemo(() => renderMarkdown(d.body_md), [d.body_md]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));

  const save = async () => {
    const r = await dispatch(savePost({ id: isNew ? null : Number(id), body: { ...d, cover_url: d.cover_url || null } }));
    if (savePost.fulfilled.match(r) && isNew) navigate(`/admin/blog/${r.payload.id}`, { replace: true });
  };

  if (!isNew && post?.id !== Number(id)) {
    const stillLoading = loading["admin/post"] || !loaded["admin/post"];
    return (
      <PortalPage title={t("admin.nav.blog")} actions={<Link to="/admin/blog" className={btnSmall}><ArrowLeft className="h-4 w-4" /> {t("admin.blog.back")}</Link>}>
        {stillLoading ? (
          <SkeletonRegion className="space-y-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
            <Sk className="h-12 w-full rounded-2xl" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Sk className="h-12 rounded-2xl" />
              <Sk className="h-12 rounded-2xl" />
            </div>
            <Sk className="h-24 w-full rounded-2xl" />
            <Sk className="h-72 w-full rounded-2xl" />
          </SkeletonRegion>
        ) : (
          <FormError error={error ?? "errors.notFound"} />
        )}
      </PortalPage>
    );
  }

  return (
    <PortalPage
      title={isNew ? t("admin.blog.new") : d.title || t("admin.nav.blog")}
      actions={
        <>
          <Link to="/admin/blog" className={btnSmall}>
            <ArrowLeft className="h-4 w-4" /> {t("admin.blog.back")}
          </Link>
          {!isNew && d.status === "published" ? (
            <a href={`/blog/${d.slug}`} target="_blank" rel="noopener noreferrer" className={btnSmall}>
              <ExternalLink className="h-4 w-4" /> {t("admin.blog.view")}
            </a>
          ) : null}
        </>
      }
    >
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
          <Field label={t("admin.blog.title")}>
            <input value={d.title} onChange={(e) => set("title", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.blog.excerpt")}>
            <textarea rows={2} maxLength={400} value={d.excerpt} onChange={(e) => set("excerpt", e.target.value)} className={inputClass} />
          </Field>
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-sm font-medium text-navy-950">{t("admin.blog.body")}</span>
              <div className="flex rounded-full bg-secondary p-1">
                {(["write", "preview"] as const).map((k) => (
                  <button key={k} type="button" onClick={() => setTab(k)} className={cn("rounded-full px-3 py-1 text-xs font-semibold", tab === k ? "bg-white text-navy shadow" : "text-slate-500")}>
                    {t(`admin.blog.${k}`)}
                  </button>
                ))}
              </div>
            </div>
            {tab === "write" ? (
              <textarea rows={18} value={d.body_md} onChange={(e) => set("body_md", e.target.value)} className={`${inputClass} font-mono text-sm`} />
            ) : (
              <div className="prose-article min-h-[24rem] rounded-2xl border border-border p-4" dangerouslySetInnerHTML={{ __html: preview }} />
            )}
            <p className="mt-1 text-xs text-slate-500">{t("admin.blog.bodyHint")}</p>
          </div>
        </div>
        <div className="min-w-0 space-y-4 rounded-3xl bg-white p-5 ring-1 ring-border">
          <Field label={t("admin.blog.status")}>
            <select value={d.status} onChange={(e) => set("status", e.target.value as BlogStatus)} className={inputClass}>
              {(["draft", "published"] as const).map((s) => (
                <option key={s} value={s}>
                  {t(`admin.blog.statuses.${s}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("admin.blog.category")}>
            <select value={d.category} onChange={(e) => set("category", e.target.value as BlogCategory)} className={inputClass}>
              {BLOG_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {t(`blog.categories.${c}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("admin.blog.cta")}>
            <select value={d.cta} onChange={(e) => set("cta", e.target.value as BlogCta)} className={inputClass}>
              {(["libro", "consulta", "capitulo"] as const).map((c) => (
                <option key={c} value={c}>
                  {t(`admin.blog.ctas.${c}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={t("admin.blog.slug")} hint={t("admin.blog.slugHint")}>
            <input value={d.slug} onChange={(e) => set("slug", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.blog.cover")} optional>
            <input value={d.cover_url ?? ""} onChange={(e) => set("cover_url", e.target.value)} className={inputClass} placeholder="https://" />
          </Field>
          <FormError error={error} />
          <button type="button" className={`${btnPrimary} w-full`} disabled={saving} onClick={() => void save()}>
            {saving ? <Spinner /> : null} {t("common.save")}
          </button>
          {!isNew ? (
            <button
              type="button"
              className="w-full text-sm font-semibold text-destructive"
              onClick={async () => {
                if (!window.confirm(t("common.confirmDelete"))) return;
                const r = await dispatch(deletePost(Number(id)));
                if (deletePost.fulfilled.match(r)) navigate("/admin/blog");
              }}
            >
              {t("common.delete")}
            </button>
          ) : null}
        </div>
      </div>
    </PortalPage>
  );
}
