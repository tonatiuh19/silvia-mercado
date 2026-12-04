import { useState } from "react";
import { useFormik } from "formik";
import { Check, Download, Mail, MailCheck } from "lucide-react";
import { useTranslation } from "react-i18next";
import { leadSchema } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { submitLead } from "@/store/slices/formsSlice";
import { cn } from "@/lib/cn";
import { FormError, Honeypot, Spinner, btnPrimary } from "./primitives";

/** Free chapter / newsletter capture (double opt-in: the API emails a confirmation link). */
export function LeadForm({ source = "free_chapter", tone = "light", withName = false }: { source?: "free_chapter" | "newsletter"; tone?: "light" | "dark"; withName?: boolean }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.forms[source === "newsletter" ? "newsletter" : "lead"]);
  const [website, setWebsite] = useState("");
  const f = useFormik({
    initialValues: { email: "", first_name: "" },
    validationSchema: leadSchema,
    onSubmit: (v) => void dispatch(submitLead({ email: v.email.trim(), first_name: v.first_name.trim() || undefined, source, website })),
  });

  if (state.done) {
    const confirmed = state.result === "confirmed";
    return (
      <div className={cn("rounded-2xl p-6 text-center", tone === "dark" ? "bg-white/10 text-white" : "bg-white text-navy-950 shadow-md")} role="status">
        {confirmed ? <Check className="mx-auto mb-2 h-8 w-8 text-pink" /> : <MailCheck className="mx-auto mb-2 h-8 w-8 text-pink" />}
        <p className="font-semibold">{confirmed ? t("lead.confirmedTitle") : t("lead.pendingTitle")}</p>
        <p className={cn("mt-1 text-sm", tone === "dark" ? "text-white/75" : "text-slate-600")}>
          {confirmed ? t("lead.confirmedText") : t("lead.pendingText", { what: t(source === "newsletter" ? "lead.pendingWhatNewsletter" : "lead.pendingWhatChapter") })}
        </p>
        {!confirmed ? <p className={cn("mt-2 text-xs", tone === "dark" ? "text-white/60" : "text-slate-500")}>{t("lead.spamHint")}</p> : null}
      </div>
    );
  }

  const fieldErr = (k: "email" | "first_name") => (f.touched[k] && f.errors[k] ? t(f.errors[k] as string) : "");
  return (
    <form onSubmit={f.handleSubmit} noValidate className="relative space-y-3">
      <Honeypot value={website} onChange={setWebsite} />
      {withName ? (
        <label className="block">
          <span className="sr-only">{t("lead.nameLabel")}</span>
          <input name="first_name" value={f.values.first_name} onChange={f.handleChange} onBlur={f.handleBlur} placeholder={t("lead.namePlaceholder")} autoComplete="given-name" className="w-full rounded-full border border-border bg-white px-5 py-3.5 text-base text-navy-950 outline-none focus:border-pink focus:ring-2 focus:ring-pink/30" />
        </label>
      ) : null}
      <label className="relative block">
        <span className="sr-only">{t("lead.emailLabel")}</span>
        <Mail className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400" />
        <input
          type="email"
          name="email"
          inputMode="email"
          autoComplete="email"
          value={f.values.email}
          onChange={f.handleChange}
          onBlur={f.handleBlur}
          aria-invalid={Boolean(fieldErr("email"))}
          placeholder={t("lead.emailPlaceholder")}
          className="w-full rounded-full border border-border bg-white py-3.5 pl-12 pr-4 text-base text-navy-950 outline-none transition focus:border-pink focus:ring-2 focus:ring-pink/30"
        />
      </label>
      {fieldErr("email") ? (
        <p role="alert" className={cn("px-2 text-xs font-medium", tone === "dark" ? "text-pink" : "text-destructive")}>
          {fieldErr("email")}
        </p>
      ) : null}
      <FormError error={state.error} />
      <button type="submit" disabled={state.submitting} className={`${btnPrimary} w-full`}>
        {state.submitting ? <Spinner /> : <Download className="h-5 w-5" />} {t(source === "newsletter" ? "lead.submitNewsletter" : "lead.submitChapter")}
      </button>
      <p className={cn("text-center text-xs", tone === "dark" ? "text-white/60" : "text-slate-500")}>{t("lead.noSpam")}</p>
    </form>
  );
}
