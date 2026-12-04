import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { AdminSettings, SettingKey } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchSettings, saveSettings } from "@/store/slices/adminSlice";
import { FormSkeleton } from "@/components/ui/Skeleton";

const GROUPS: Array<{ key: string; fields: SettingKey[]; hint?: string }> = [
  { key: "contact", fields: ["whatsapp_number", "contact_email"] },
  { key: "booking", fields: ["meeting_url", "booking_min_notice_hours", "booking_max_days_ahead"] },
  { key: "files", fields: ["free_chapter_url", "asset_pdf_url", "asset_epub_url", "asset_mobi_url"], hint: "admin.settings.filesHint" },
  { key: "social", fields: ["social_instagram", "social_facebook", "social_linkedin", "social_youtube", "social_tiktok"] },
  { key: "notify", fields: ["admin_notify_email"] },
];

export default function Ajustes() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { settings, saving, error, savedAt } = useAppSelector((s) => s.admin);
  const [v, setV] = useState<Partial<AdminSettings>>({});
  const [justSaved, setJustSaved] = useState(false);
  useEffect(() => {
    void dispatch(fetchSettings());
  }, [dispatch]);
  useEffect(() => {
    if (settings) setV(settings);
  }, [settings]);
  useEffect(() => {
    if (!savedAt) return;
    setJustSaved(true);
    const id = window.setTimeout(() => setJustSaved(false), 2500);
    return () => window.clearTimeout(id);
  }, [savedAt]);

  // Never show an editable, empty form before the real values arrive (a quick Save would blank them).
  if (!settings)
    return (
      <PortalPage title={t("admin.nav.settings")}>
        <FormError error={error} />
        <div className="space-y-5">
          <FormSkeleton fields={4} />
          <FormSkeleton fields={2} />
        </div>
      </PortalPage>
    );

  return (
    <PortalPage title={t("admin.nav.settings")}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void dispatch(saveSettings(v));
        }}
        className="space-y-5"
      >
        {GROUPS.map((g) => (
          <fieldset key={g.key} className="rounded-3xl bg-white p-5 ring-1 ring-border sm:p-6">
            <legend className="px-1 font-display text-lg font-semibold text-navy-950">{t(`admin.settings.groups.${g.key}`)}</legend>
            {g.hint ? <p className="mb-3 text-sm text-slate-600">{t(g.hint)}</p> : null}
            <div className="grid gap-4 sm:grid-cols-2">
              {g.fields.map((k) => (
                <Field key={k} label={t(`admin.settings.${k}`)}>
                  <input value={v[k] ?? ""} onChange={(e) => setV((x) => ({ ...x, [k]: e.target.value }))} className={inputClass} inputMode={k.startsWith("booking_") ? "numeric" : undefined} />
                </Field>
              ))}
            </div>
          </fieldset>
        ))}
        <FormError error={error} />
        <div className="wizard-actions flex items-center gap-3">
          <button type="submit" className={btnPrimary} disabled={saving}>
            {saving ? <Spinner /> : null} {t("common.save")}
          </button>
          {justSaved ? (
            <span role="status" className="text-sm font-medium text-emerald-700">
              {t("common.saved")}
            </span>
          ) : null}
        </div>
      </form>
    </PortalPage>
  );
}
