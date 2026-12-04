import { useEffect } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, Plus } from "lucide-react";
import { PortalPage } from "@/components/portal/PortalShell";
import { btnSmall } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchAdminPosts } from "@/store/slices/adminSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

export default function AdminBlog() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const posts = useAppSelector((s) => s.admin.posts);
  const loaded = useAppSelector((s) => s.admin.loaded);
  useEffect(() => {
    void dispatch(fetchAdminPosts());
  }, [dispatch]);
  return (
    <PortalPage
      title={t("admin.nav.blog")}
      actions={
        <Link to="/admin/blog/nuevo" className={btnSmall}>
          <Plus className="h-4 w-4" /> {t("admin.blog.new")}
        </Link>
      }
    >
      {!loaded["admin/posts"] ? (
        <ListSkeleton rows={4} />
      ) : !posts.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("admin.blog.empty")}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-3xl bg-white ring-1 ring-border">
          {posts.map((p) => (
            <li key={p.id}>
              <Link to={`/admin/blog/${p.id}`} className="flex min-w-0 items-center gap-3 p-4 hover:bg-secondary">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-navy-950">{p.title}</p>
                  <p className="text-sm text-slate-500">
                    <span className={cn("font-semibold", p.status === "published" ? "text-emerald-700" : "text-pink-ink")}>{t(`admin.blog.statuses.${p.status}`)}</span> · {t(`blog.categories.${p.category}`)} · {formatShortDate(p.published_at || p.updated_at)}
                  </p>
                </div>
                <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
