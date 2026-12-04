import { useState } from "react";
import { useFormik } from "formik";
import { ArrowLeft, ArrowRight, Building2, Check, CheckCircle2, Monitor, Presentation, Users } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { CorporateFormat, EmployeesRange } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { ClientLogos } from "@/components/site/ClientLogos";
import { Eyebrow, Field, FormError, Honeypot, PageHero, Reveal, Spinner, btnGhost, btnPrimary, inputClass } from "@/components/site/primitives";
import { OptionCard, Stepper, WizardCard } from "@/components/wizard/Wizard";
import { useList } from "@/hooks/useList";
import { cn } from "@/lib/cn";
import { corporateCompanySchema, corporateContactSchema, corporateProgramSchema } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { submitCorporate } from "@/store/slices/formsSlice";
import { useStepScroll } from "@/lib/useStepScroll";

const FORMATS: Array<{ key: CorporateFormat; icon: typeof Building2 }> = [
  { key: "presencial", icon: Building2 },
  { key: "en_linea", icon: Monitor },
  { key: "platica", icon: Presentation },
  { key: "multisesion", icon: Users },
];
const RANGES: EmployeesRange[] = ["1-50", "51-200", "201-500", "500+"];

/** 3-step quote request: company → program → contact. */
function CorporateWizard() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const state = useAppSelector((s) => s.forms.corporate);
  const topics = useList("corporate.topicList");
  const [step, setStep] = useState(0);
  const [website, setWebsite] = useState("");
  // Next / back / jump and the final "thank you": gently back to the wizard's top.
  const wizardTop = useStepScroll<HTMLDivElement>(state.done ? "done" : step);

  const company = useFormik({ initialValues: { company: "", employees_range: "", city: "" }, validationSchema: corporateCompanySchema, onSubmit: () => setStep(1) });
  const program = useFormik({ initialValues: { format: "" as CorporateFormat | "", topics: [] as string[], tentative_date: "", message: "" }, validationSchema: corporateProgramSchema, onSubmit: () => setStep(2) });
  const contact = useFormik({
    initialValues: { contact_name: "", email: "", phone: "" },
    validationSchema: corporateContactSchema,
    onSubmit: (v) =>
      void dispatch(
        submitCorporate({
          company: company.values.company.trim(),
          employees_range: company.values.employees_range as EmployeesRange,
          city: company.values.city.trim(),
          format: program.values.format as CorporateFormat,
          topics: program.values.topics,
          tentative_date: program.values.tentative_date || undefined,
          message: program.values.message.trim() || undefined,
          contact_name: v.contact_name.trim(),
          email: v.email.trim(),
          phone: v.phone.trim() || undefined,
          website,
        }),
      ),
  });

  if (state.done) {
    return (
      <div ref={wizardTop} role="status" className="rounded-3xl bg-white p-8 text-center shadow-xl ring-1 ring-border">
        <CheckCircle2 className="mx-auto h-12 w-12 text-pink" />
        <p data-step-title className="mt-4 font-display text-2xl font-semibold text-navy-950 outline-none">{t("corporate.wizard.doneTitle")}</p>
        <p className="mt-2 text-slate-600">{t("corporate.wizard.doneText")}</p>
      </div>
    );
  }

  const steps = [
    { key: "company", label: t("corporate.wizard.steps.company") },
    { key: "program", label: t("corporate.wizard.steps.program") },
    { key: "contact", label: t("corporate.wizard.steps.contact") },
  ];
  const err = (f: { touched: Record<string, any>; errors: Record<string, any> }, k: string) => (f.touched[k] && f.errors[k] ? (f.errors[k] as string) : undefined);
  const backBtn = (
    <button type="button" className={`${btnGhost} shrink-0 px-4 sm:px-7`} onClick={() => setStep((s) => s - 1)} aria-label={t("common.back")}>
      <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{t("common.back")}</span>
    </button>
  );

  return (
    <div ref={wizardTop} className="min-w-0">
      <Stepper steps={steps} current={step} onJump={setStep} />
      {step === 0 && (
        <WizardCard title={t("corporate.wizard.title")} subtitle={t("corporate.wizard.subtitle")}>
          <form onSubmit={company.handleSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
            <Field label={t("corporate.wizard.company")} error={err(company, "company")} className="sm:col-span-2">
              <input name="company" autoComplete="organization" value={company.values.company} onChange={company.handleChange} onBlur={company.handleBlur} className={inputClass} />
            </Field>
            <Field label={t("corporate.wizard.employees")} error={err(company, "employees_range")}>
              <select name="employees_range" value={company.values.employees_range} onChange={company.handleChange} onBlur={company.handleBlur} className={inputClass}>
                <option value="">{t("corporate.wizard.employeesPlaceholder")}</option>
                {RANGES.map((r) => (
                  <option key={r} value={r}>
                    {t(`corporate.wizard.employeeOptions.${r}`)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={t("corporate.wizard.city")} error={err(company, "city")}>
              <input name="city" autoComplete="address-level2" value={company.values.city} onChange={company.handleChange} onBlur={company.handleBlur} className={inputClass} />
            </Field>
            <div className="wizard-actions mt-4 flex justify-end sm:col-span-2">
              <button type="submit" className={btnPrimary}>
                {t("common.next")} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        </WizardCard>
      )}
      {step === 1 && (
        <WizardCard title={t("corporate.wizard.steps.program")}>
          <form onSubmit={program.handleSubmit} noValidate className="space-y-6">
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-navy-950">{t("corporate.wizard.format")}</legend>
              <div className="grid gap-3 sm:grid-cols-2" role="radiogroup">
                {FORMATS.map((f) => (
                  <OptionCard key={f.key} selected={program.values.format === f.key} onSelect={() => program.setFieldValue("format", f.key)} className="items-start">
                    <span className="flex min-w-0 gap-3">
                      <f.icon className="mt-0.5 h-5 w-5 shrink-0 text-navy" />
                      <span className="min-w-0">
                        <span className="block font-semibold text-navy-950">{t(`corporate.formatItems.${f.key}.title`)}</span>
                        <span className="block text-sm text-slate-500">{t(`corporate.formatItems.${f.key}.text`)}</span>
                      </span>
                    </span>
                  </OptionCard>
                ))}
              </div>
              {program.submitCount > 0 && program.errors.format ? <p role="alert" className="mt-2 text-xs font-medium text-destructive">{t(program.errors.format)}</p> : null}
            </fieldset>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-navy-950">{t("corporate.wizard.topics")}</legend>
              <div className="flex flex-wrap gap-2">
                {topics.map((topic) => {
                  const on = program.values.topics.includes(topic);
                  return (
                    <button
                      key={topic}
                      type="button"
                      aria-pressed={on}
                      onClick={() => program.setFieldValue("topics", on ? program.values.topics.filter((x) => x !== topic) : [...program.values.topics, topic])}
                      className={cn("inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-medium ring-1 transition", on ? "bg-navy text-white ring-navy" : "bg-white text-navy ring-border hover:ring-pink")}
                    >
                      {on ? <Check className="h-4 w-4" /> : null}
                      {topic}
                    </button>
                  );
                })}
              </div>
              {program.submitCount > 0 && program.errors.topics ? <p role="alert" className="mt-2 text-xs font-medium text-destructive">{t(program.errors.topics as string)}</p> : null}
            </fieldset>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={t("corporate.wizard.date")} optional>
                <input type="date" name="tentative_date" min={new Date().toISOString().slice(0, 10)} value={program.values.tentative_date} onChange={program.handleChange} className={inputClass} />
              </Field>
              <Field label={t("corporate.wizard.message")} optional className="sm:col-span-2">
                <textarea name="message" rows={3} value={program.values.message} onChange={program.handleChange} className={inputClass} />
              </Field>
            </div>
            <div className="wizard-actions flex items-center justify-between gap-2 sm:gap-3 [&>button:last-child]:flex-1 sm:[&>button:last-child]:flex-none">
              {backBtn}
              <button type="submit" className={btnPrimary}>
                {t("common.next")} <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </form>
        </WizardCard>
      )}
      {step === 2 && (
        <WizardCard title={t("corporate.wizard.steps.contact")}>
          <form onSubmit={contact.handleSubmit} noValidate className="relative grid gap-4 sm:grid-cols-2">
            <Honeypot value={website} onChange={setWebsite} />
            <Field label={t("corporate.wizard.contactName")} error={err(contact, "contact_name")} className="sm:col-span-2">
              <input name="contact_name" autoComplete="name" value={contact.values.contact_name} onChange={contact.handleChange} onBlur={contact.handleBlur} className={inputClass} />
            </Field>
            <Field label={t("common.email")} error={err(contact, "email")}>
              <input name="email" type="email" inputMode="email" autoComplete="email" value={contact.values.email} onChange={contact.handleChange} onBlur={contact.handleBlur} className={inputClass} />
            </Field>
            <Field label={t("common.phone")} optional>
              <input name="phone" type="tel" inputMode="tel" autoComplete="tel" value={contact.values.phone} onChange={contact.handleChange} className={inputClass} />
            </Field>
            <div className="sm:col-span-2">
              <FormError error={state.error} />
            </div>
            <div className="wizard-actions flex items-center justify-between gap-2 sm:col-span-2 sm:gap-3 [&>button:last-child]:flex-1 sm:[&>button:last-child]:flex-none">
              {backBtn}
              <button type="submit" className={btnPrimary} disabled={state.submitting}>
                {state.submitting ? <Spinner /> : null} {t("corporate.wizard.submit")}
              </button>
            </div>
          </form>
        </WizardCard>
      )}
    </div>
  );
}

export default function Empresas() {
  const { t } = useTranslation();
  const topics = useList("corporate.topicList");
  return (
    <>
      <PageMeta path="/empresas" />
      <PageHero eyebrow={t("corporate.eyebrow")} title={t("corporate.title")} subtitle={t("corporate.subtitle")} />
      <section className="px-4 pb-6 sm:px-6">
        <div className="mx-auto max-w-5xl">
          <p className="mb-6 text-center text-sm font-medium uppercase tracking-widest text-slate-500">{t("corporate.clientsTitle")}</p>
          <ClientLogos variant="grid" />
        </div>
      </section>
      <section className="bg-secondary px-4 py-20 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-14 lg:grid-cols-2">
          <div className="min-w-0">
            <Reveal>
              <Eyebrow>{t("corporate.topics.eyebrow")}</Eyebrow>
              <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("corporate.topics.title")}</h2>
            </Reveal>
            <ul className="mt-8 space-y-3">
              {topics.map((topic, i) => (
                <Reveal as="li" key={topic} delay={i * 0.05} className="flex items-center gap-3 rounded-2xl bg-white p-4 font-medium text-navy-950 shadow-sm">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-tint text-pink-ink">
                    <Check className="h-4 w-4" />
                  </span>
                  {topic}
                </Reveal>
              ))}
            </ul>
          </div>
          <div className="min-w-0">
            <Reveal>
              <Eyebrow>{t("corporate.formats.eyebrow")}</Eyebrow>
              <h2 className="font-display text-3xl font-semibold text-navy-950 sm:text-4xl">{t("corporate.formats.title")}</h2>
            </Reveal>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {FORMATS.map((f, i) => (
                <Reveal key={f.key} delay={i * 0.05} className="min-w-0 rounded-2xl bg-white p-5 shadow-sm">
                  <f.icon className="h-6 w-6 text-navy" />
                  <h3 className="mt-3 font-display text-lg font-semibold text-navy-950">{t(`corporate.formatItems.${f.key}.title`)}</h3>
                  <p className="mt-1 text-sm text-slate-600">{t(`corporate.formatItems.${f.key}.text`)}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </div>
      </section>
      <section id="cotizacion" className="scroll-mt-24 px-4 py-20 sm:px-6">
        <div className="mx-auto max-w-3xl">
          <CorporateWizard />
        </div>
      </section>
    </>
  );
}
