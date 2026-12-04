import { useState } from "react";
import { useFormik } from "formik";
import { CheckCircle2, Mail, MessageCircle } from "lucide-react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ContactTopic } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { Field, FormError, Honeypot, PageHero, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import { whatsappUrl } from "@/lib/format";
import { contactFormSchema } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { submitContact } from "@/store/slices/formsSlice";

const TOPICS: ContactTopic[] = ["consulta", "libro", "empresas", "otro"];

export default function Contacto() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.forms.contact);
  const settings = useAppSelector((s) => s.site.data?.settings);
  const [website, setWebsite] = useState("");
  const f = useFormik({
    initialValues: { name: "", email: "", phone: "", topic: "" as ContactTopic | "", message: "" },
    validationSchema: contactFormSchema,
    onSubmit: (v) => void dispatch(submitContact({ name: v.name.trim(), email: v.email.trim(), phone: v.phone.trim() || undefined, topic: v.topic as ContactTopic, message: v.message.trim(), website })),
  });
  const err = (k: keyof typeof f.values) => (f.touched[k] && f.errors[k] ? (f.errors[k] as string) : undefined);

  return (
    <>
      <PageMeta path="/contacto" />
      <PageHero eyebrow={t("contact.eyebrow")} title={t("contact.title")} subtitle={t("contact.subtitle")} />
      <section className="px-4 pb-24 sm:px-6">
        <div className="mx-auto grid max-w-5xl gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 rounded-3xl bg-white p-5 shadow-xl shadow-navy/5 ring-1 ring-border sm:p-10">
            {state.done ? (
              <div role="status" className="text-center">
                <CheckCircle2 className="mx-auto mb-3 h-12 w-12 text-pink" />
                <p className="font-display text-2xl font-semibold text-navy-950">{t("contact.doneTitle")}</p>
                <p className="mt-2 text-slate-600">{t("contact.doneText")}</p>
                <Link to="/" className={`${btnPrimary} mt-6`}>
                  {t("common.goHome")}
                </Link>
              </div>
            ) : (
              <form onSubmit={f.handleSubmit} noValidate className="relative space-y-5">
                <Honeypot value={website} onChange={setWebsite} />
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label={t("contact.fields.name")} error={err("name")}>
                    <input name="name" autoComplete="name" value={f.values.name} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
                  </Field>
                  <Field label={t("contact.fields.email")} error={err("email")}>
                    <input name="email" type="email" inputMode="email" autoComplete="email" value={f.values.email} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
                  </Field>
                </div>
                <div className="grid gap-5 sm:grid-cols-2">
                  <Field label={t("contact.fields.phone")} optional>
                    <input name="phone" type="tel" inputMode="tel" autoComplete="tel" value={f.values.phone} onChange={f.handleChange} className={inputClass} />
                  </Field>
                  <Field label={t("contact.fields.topic")} error={err("topic")}>
                    <select name="topic" value={f.values.topic} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass}>
                      <option value="" disabled>
                        {t("contact.topicPlaceholder")}
                      </option>
                      {TOPICS.map((x) => (
                        <option key={x} value={x}>
                          {t(`contact.topics.${x}`)}
                        </option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label={t("contact.fields.message")} error={err("message")}>
                  <textarea name="message" rows={5} value={f.values.message} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
                </Field>
                <FormError error={state.error} />
                <button type="submit" className={`${btnPrimary} w-full`} disabled={state.submitting}>
                  {state.submitting ? <Spinner /> : null} {t("contact.submit")}
                </button>
              </form>
            )}
          </div>
          <aside className="min-w-0 space-y-4">
            {settings?.whatsapp_number ? (
              <a href={whatsappUrl(settings.whatsapp_number, t("whatsapp.message"))} target="_blank" rel="noopener noreferrer" className="block rounded-3xl bg-[#25D366] p-6 text-navy-950 shadow-lg transition hover:-translate-y-0.5">
                <MessageCircle className="h-8 w-8" />
                <p className="mt-3 font-display text-xl font-semibold">{t("contact.whatsappTitle")}</p>
                <p className="text-sm">{t("contact.whatsappText")}</p>
                <p className="mt-3 text-sm font-bold underline">{t("contact.whatsappCta")}</p>
              </a>
            ) : null}
            {settings?.contact_email ? (
              <a href={`mailto:${settings.contact_email}`} className="block rounded-3xl bg-secondary p-6 text-navy-950 transition hover:bg-pink-tint">
                <Mail className="h-7 w-7 text-navy" />
                <p className="mt-3 font-display text-xl font-semibold">{t("contact.emailTitle")}</p>
                <p className="break-all text-sm">{settings.contact_email}</p>
              </a>
            ) : null}
          </aside>
        </div>
      </section>
    </>
  );
}
