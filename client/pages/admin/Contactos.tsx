import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Download } from "lucide-react";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { btnSmall } from "@/components/site/primitives";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchLeads } from "@/store/slices/adminSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

export default function Contactos() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const leads = useAppSelector((s) => s.admin.leads);
  const loaded = useAppSelector((s) => s.admin.loaded);
  useEffect(() => {
    void dispatch(fetchLeads());
  }, [dispatch]);
  return (
    <PortalPage
      title={t("admin.nav.leads")}
      actions={
        <a href="/api/admin/leads.csv" className={btnSmall}>
          <Download className="h-4 w-4" /> {t("admin.leads.export")}
        </a>
      }
    >
      {!loaded["admin/leads"] ? (
        <ListSkeleton rows={5} />
      ) : !leads.length ? (
        <p className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("admin.leads.empty")}</p>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-3xl bg-white ring-1 ring-border">
          {leads.map((l) => (
            <li key={l.id} className="flex min-w-0 flex-wrap items-center justify-between gap-2 p-4">
              <div className="min-w-0">
                <p className="break-all font-semibold text-navy-950">{l.email}</p>
                <p className="text-sm text-slate-500">
                  {l.first_name ? `${l.first_name} · ` : ""}
                  {t(`admin.leads.sources.${l.source}`)} · {formatShortDate(l.created_at)} · {t("admin.leads.step")}: {l.nurture_step}
                </p>
              </div>
              <StatusBadge group="lead" status={l.status} />
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
