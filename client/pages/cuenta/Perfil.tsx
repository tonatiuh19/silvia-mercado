import { useState } from "react";
import { useFormik } from "formik";
import { useTranslation } from "react-i18next";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import { contactSchema } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { updateProfile } from "@/store/slices/authSlice";

export default function Perfil() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.customer.user);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const f = useFormik({
    enableReinitialize: true,
    initialValues: { first_name: user?.first_name ?? "", last_name: user?.last_name ?? "", phone: user?.phone?.replace(/^\+52/, "") ?? "" },
    validationSchema: contactSchema,
    onSubmit: async (v) => {
      setSaved(false);
      const r = await dispatch(updateProfile(v));
      if (updateProfile.fulfilled.match(r)) setSaved(true);
      else setError(r.payload as string);
    },
  });
  const err = (k: keyof typeof f.values) => (f.touched[k] && f.errors[k] ? (f.errors[k] as string) : undefined);
  return (
    <PortalPage title={t("account.profileTitle")}>
      <form onSubmit={f.handleSubmit} noValidate className="max-w-xl space-y-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:p-8">
        <Field label={t("common.email")}>
          <input value={user?.email ?? ""} disabled className={`${inputClass} bg-secondary`} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("checkout.firstName")} error={err("first_name")}>
            <input name="first_name" value={f.values.first_name} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
          </Field>
          <Field label={t("checkout.lastName")} error={err("last_name")}>
            <input name="last_name" value={f.values.last_name} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
          </Field>
        </div>
        <Field label={t("checkout.phone")} error={err("phone")}>
          <input name="phone" type="tel" inputMode="tel" value={f.values.phone} onChange={f.handleChange} onBlur={f.handleBlur} className={inputClass} />
        </Field>
        <FormError error={error} />
        {saved ? (
          <p role="status" className="text-sm font-medium text-emerald-700">
            {t("common.saved")}
          </p>
        ) : null}
        <button type="submit" className={btnPrimary} disabled={f.isSubmitting}>
          {f.isSubmitting ? <Spinner /> : null} {t("common.save")}
        </button>
      </form>
    </PortalPage>
  );
}
