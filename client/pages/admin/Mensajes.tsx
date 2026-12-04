import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Mail } from "lucide-react";
import type { ContactMessage, CorporateLead } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { btnSmall, inputClass } from "@/components/site/primitives";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMessages, patchContact, patchCorporate } from "@/store/slices/adminSlice";
import { ListSkeleton } from "@/components/ui/Skeleton";

const CONTACT_STATUSES: ContactMessage["status"][] = ["new", "replied", "archived"];
const CORP_STATUSES: CorporateLead["status"][] = ["new", "quoted", "won", "lost", "archived"];

export default function Mensajes() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { contact, corporate, loaded } = useAppSelector((s) => s.admin);
  const [tab, setTab] = useState<"contact" | "corporate">("contact");
  useEffect(() => {
    void dispatch(fetchMessages());
  }, [dispatch]);
  return (
    <PortalPage
      title={t("admin.nav.messages")}
      actions={
        <div className="flex rounded-full bg-white p-1 ring-1 ring-border">
          {(["contact", "corporate"] as const).map((k) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)} className={cn("rounded-full px-4 py-1.5 text-sm font-semibold", tab === k ? "bg-navy text-white" : "text-navy")}>
              {t(`admin.messages.${k}`)} ({(k === "contact" ? contact : corporate).filter((m) => m.status === "new").length})
            </button>
          ))}
        </div>
      }
    >
      {!loaded["admin/messages"] ? (
        <ListSkeleton rows={4} actions={1} />
      ) : (
      <ul className="space-y-3">
        {(tab === "contact" ? contact : corporate).length === 0 ? <li className="rounded-3xl bg-white p-6 text-slate-600 ring-1 ring-border">{t("admin.messages.empty")}</li> : null}
        {tab === "contact"
          ? contact.map((m) => (
              <li key={m.id} className="min-w-0 rounded-3xl bg-white p-5 ring-1 ring-border">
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
                  <select aria-label={t("common.status")} value={m.status} onChange={(e) => dispatch(patchContact({ id: m.id, status: e.target.value as ContactMessage["status"] }))} className={`${inputClass} w-auto py-2 text-sm`}>
                    {CONTACT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`status.contact.${s}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            ))
          : corporate.map((m) => (
              <li key={m.id} className="min-w-0 rounded-3xl bg-white p-5 ring-1 ring-border">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-navy-950">{m.company}</p>
                    <p className="break-all text-sm text-slate-500">
                      {m.contact_name} · {m.email} {m.phone ? `· ${m.phone}` : ""}
                    </p>
                    <p className="text-sm text-slate-500">
                      {t(`corporate.wizard.employeeOptions.${m.employees_range}`)} · {t(`corporate.formatItems.${m.format}.title`)} · {m.city}
                      {m.tentative_date ? ` · ${m.tentative_date}` : ""}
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
                  <select aria-label={t("common.status")} value={m.status} onChange={(e) => dispatch(patchCorporate({ id: m.id, status: e.target.value as CorporateLead["status"] }))} className={`${inputClass} w-auto py-2 text-sm`}>
                    {CORP_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`status.corporate.${s}`)}
                      </option>
                    ))}
                  </select>
                </div>
              </li>
            ))}
      </ul>
      )}
    </PortalPage>
  );
}
