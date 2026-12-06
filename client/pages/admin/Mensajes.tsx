import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Mail } from "lucide-react";
import type { ContactMessage, ContactTopic, CorporateFormat, CorporateLead, EmployeesRange } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { btnSmall, inputClass } from "@/components/site/primitives";
import { GridCards, GridToolbar, useAdminGrid } from "@/components/admin/AdminGrid";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { patchContact, patchCorporate } from "@/store/slices/adminSlice";

const CONTACT_STATUSES: ContactMessage["status"][] = ["new", "replied", "archived"];
const CORP_STATUSES: CorporateLead["status"][] = ["new", "quoted", "won", "lost", "archived"];
const TOPICS: ContactTopic[] = ["consulta", "libro", "empresas", "otro"];
const FORMATS: CorporateFormat[] = ["presencial", "en_linea", "platica", "multisesion"];
const SIZES: EmployeesRange[] = ["1-50", "51-200", "201-500", "500+"];

export default function Mensajes() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get("type") === "corporate" ? "corporate" : "contact";
  // The tab is part of the URL; switching it starts that list fresh (its own filters).
  const switchTab = (k: "contact" | "corporate") => setParams(k === "corporate" ? { type: "corporate" } : {});
  const newContact = useCounts();
  return (
    <PortalPage
      title={t("admin.nav.messages")}
      actions={
        <div className="flex rounded-full bg-white p-1 ring-1 ring-border" role="tablist">
          {(["contact", "corporate"] as const).map((k) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => switchTab(k)} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold", tab === k ? "bg-navy text-white" : "text-navy")}>
              {t(`admin.messages.${k}`)}
              {newContact[k] ? <span className={cn("ml-1.5 rounded-full px-1.5 text-xs", tab === k ? "bg-pink text-navy-950" : "bg-pink-tint text-pink-ink")}>{newContact[k]}</span> : null}
            </button>
          ))}
        </div>
      }
    >
      {tab === "contact" ? <ContactList key="contact" /> : <CorporateList key="corporate" />}
    </PortalPage>
  );
}

/** "New" counts for both tabs, straight from the server (not just what's on this page). */
function useCounts(): Record<"contact" | "corporate", number> {
  const contactMeta = useGridMeta("messages-contact");
  const corporateMeta = useGridMeta("messages-corporate");
  const meta = { ...corporateMeta, ...contactMeta };
  return { contact: Number(meta["x-new-contact"] ?? 0), corporate: Number(meta["x-new-corporate"] ?? 0) };
}

function useGridMeta(id: string) {
  return useAppSelector((s) => s.grid[id]?.meta) ?? {};
}

function ContactList() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const g = useAdminGrid("messages-contact", "/admin/messages", { filters: ["status", "topic"] });
  return (
    <>
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.messages.searchContact")}
        filters={[
          { key: "status", label: t("common.status"), options: CONTACT_STATUSES.map((s) => ({ value: s, label: t(`status.contact.${s}`) })) },
          { key: "topic", label: t("admin.messages.topic"), options: TOPICS.map((s) => ({ value: s, label: t(`contact.topics.${s}`) })) },
        ]}
        sortOptions={[
          { value: "created_at:desc", label: t("admin.grid.newest") },
          { value: "created_at:asc", label: t("admin.grid.oldest") },
          { value: "name:asc", label: t("admin.messages.byName") },
        ]}
      />
      <GridCards<ContactMessage>
        api={g}
        empty={t("admin.messages.empty")}
        render={(m) => (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy-950">{m.name}</p>
                <p className="break-all text-sm text-slate-500">
                  {m.email} {m.phone ? `· ${m.phone}` : ""} · {t(`contact.topics.${m.topic}`)} · {formatShortDate(m.created_at)}
                </p>
              </div>
              <StatusBadge group="contact" status={m.status} />
            </div>
            <p className="mt-3 whitespace-pre-wrap break-words text-sm text-navy-950">{m.message}</p>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a className={btnSmall} href={`mailto:${m.email}?subject=${encodeURIComponent("Re: tu mensaje")}`}>
                <Mail className="h-4 w-4" /> {t("admin.messages.reply")}
              </a>
              <select
                aria-label={t("common.status")}
                value={m.status}
                onChange={async (e) => {
                  await dispatch(patchContact({ id: m.id, status: e.target.value as ContactMessage["status"] }));
                  void g.reload();
                }}
                className={`${inputClass} w-auto py-2 text-sm`}
              >
                {CONTACT_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`status.contact.${s}`)}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      />
    </>
  );
}

function CorporateList() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const g = useAdminGrid("messages-corporate", "/admin/messages", { filters: ["status", "format", "size"], fixed: { type: "corporate" } });
  return (
    <>
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.messages.searchCorporate")}
        filters={[
          { key: "status", label: t("common.status"), options: CORP_STATUSES.map((s) => ({ value: s, label: t(`status.corporate.${s}`) })) },
          { key: "format", label: t("admin.messages.format"), options: FORMATS.map((s) => ({ value: s, label: t(`corporate.formatItems.${s}.title`) })) },
          { key: "size", label: t("admin.messages.size"), options: SIZES.map((s) => ({ value: s, label: t(`corporate.wizard.employeeOptions.${s}`) })) },
        ]}
        sortOptions={[
          { value: "created_at:desc", label: t("admin.grid.newest") },
          { value: "created_at:asc", label: t("admin.grid.oldest") },
          { value: "company:asc", label: t("admin.messages.byCompany") },
        ]}
      />
      <GridCards<CorporateLead>
        api={g}
        empty={t("admin.messages.empty")}
        render={(m) => (
          <>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold text-navy-950">{m.company}</p>
                <p className="break-all text-sm text-slate-500">
                  {m.contact_name} · {m.email} {m.phone ? `· ${m.phone}` : ""}
                </p>
                <p className="text-sm text-slate-500">
                  {t(`corporate.wizard.employeeOptions.${m.employees_range}`)} · {t(`corporate.formatItems.${m.format}.title`)} · {m.city}
                  {m.tentative_date ? ` · ${m.tentative_date}` : ""} · {formatShortDate(m.created_at)}
                </p>
              </div>
              <StatusBadge group="corporate" status={m.status} />
            </div>
            {m.topics.length ? <p className="mt-2 text-sm text-navy-950">{m.topics.join(" · ")}</p> : null}
            {m.message ? <p className="mt-2 whitespace-pre-wrap break-words text-sm text-navy-950">{m.message}</p> : null}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a className={btnSmall} href={`mailto:${m.email}?subject=${encodeURIComponent(`Propuesta para ${m.company}`)}`}>
                <Mail className="h-4 w-4" /> {t("admin.messages.reply")}
              </a>
              <select
                aria-label={t("common.status")}
                value={m.status}
                onChange={async (e) => {
                  await dispatch(patchCorporate({ id: m.id, status: e.target.value as CorporateLead["status"] }));
                  void g.reload();
                }}
                className={`${inputClass} w-auto py-2 text-sm`}
              >
                {CORP_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {t(`status.corporate.${s}`)}
                  </option>
                ))}
              </select>
            </div>
          </>
        )}
      />
    </>
  );
}
