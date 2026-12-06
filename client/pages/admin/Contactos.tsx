import { useTranslation } from "react-i18next";
import type { Lead } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { GridTable, GridToolbar, useAdminGrid, type GridColumn } from "@/components/admin/AdminGrid";
import { formatShortDate } from "@/lib/format";

const SOURCES = ["free_chapter", "newsletter", "checkout", "contact"] as const;
const STATUSES = ["pending", "confirmed", "unsubscribed"] as const;

export default function Contactos() {
  const { t } = useTranslation();
  const g = useAdminGrid("leads", "/admin/leads", { filters: ["source", "status"] });
  const columns: GridColumn<Lead>[] = [
    { key: "email", label: t("admin.leads.colEmail"), sort: "email", primary: true, render: (l) => <span className="break-all">{l.email}</span> },
    { key: "name", label: t("admin.leads.colName"), render: (l) => l.first_name || "—" },
    { key: "source", label: t("admin.leads.source"), render: (l) => t(`admin.leads.sources.${l.source}`) },
    { key: "step", label: t("admin.leads.step"), sort: "step", className: "md:text-center", render: (l) => l.nurture_step },
    { key: "date", label: t("admin.leads.colDate"), sort: "created_at", render: (l) => formatShortDate(l.created_at) },
    { key: "status", label: t("common.status"), render: (l) => <StatusBadge group="lead" status={l.status} /> },
  ];
  return (
    <PortalPage title={t("admin.nav.leads")}>
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.leads.search")}
        filters={[
          { key: "source", label: t("admin.leads.source"), options: SOURCES.map((s) => ({ value: s, label: t(`admin.leads.sources.${s}`) })) },
          { key: "status", label: t("common.status"), options: STATUSES.map((s) => ({ value: s, label: t(`status.lead.${s}`) })) },
        ]}
      />
      <GridTable api={g} columns={columns} empty={t("admin.leads.empty")} />
    </PortalPage>
  );
}
