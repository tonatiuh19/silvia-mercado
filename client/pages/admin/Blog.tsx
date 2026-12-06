import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import type { BlogCategory, BlogPostSummary } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { btnSmall } from "@/components/site/primitives";
import { GridTable, GridToolbar, useAdminGrid, type GridColumn } from "@/components/admin/AdminGrid";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";

const CATEGORIES: BlogCategory[] = ["ahorro", "inversion", "deudas", "retiro", "habitos"];

export default function AdminBlog() {
  const { t } = useTranslation();
  const g = useAdminGrid("posts", "/admin/blog", { filters: ["status", "category"] });
  const columns: GridColumn<BlogPostSummary>[] = [
    { key: "title", label: t("admin.blog.colTitle"), sort: "title", primary: true, render: (p) => p.title },
    { key: "category", label: t("admin.blog.colCategory"), render: (p) => t(`blog.categories.${p.category}`) },
    { key: "status", label: t("common.status"), render: (p) => <span className={cn("font-semibold", p.status === "published" ? "text-emerald-700" : "text-pink-ink")}>{t(`admin.blog.statuses.${p.status}`)}</span> },
    { key: "published", label: t("admin.blog.colPublished"), sort: "published_at", render: (p) => (p.published_at ? formatShortDate(p.published_at) : "—") },
    { key: "updated", label: t("admin.blog.colUpdated"), sort: "updated_at", render: (p) => formatShortDate(p.updated_at) },
  ];
  return (
    <PortalPage
      title={t("admin.nav.blog")}
      actions={
        <Link to="/admin/blog/nuevo" className={btnSmall}>
          <Plus className="h-4 w-4" /> {t("admin.blog.new")}
        </Link>
      }
    >
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.blog.search")}
        filters={[
          { key: "status", label: t("common.status"), options: (["draft", "scheduled", "published"] as const).map((s) => ({ value: s, label: t(`admin.blog.statuses.${s}`) })) },
          { key: "category", label: t("admin.blog.colCategory"), options: CATEGORIES.map((c) => ({ value: c, label: t(`blog.categories.${c}`) })) },
        ]}
      />
      <GridTable api={g} columns={columns} empty={t("admin.blog.empty")} rowHref={(p) => `/admin/blog/${p.id}`} />
    </PortalPage>
  );
}
