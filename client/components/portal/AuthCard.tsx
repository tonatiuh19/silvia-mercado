import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useFormik } from "formik";
import * as yup from "yup";
import { ArrowLeft, Mail } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Actor, AuthUser } from "@shared/api";
import { emailField } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { requestOtp, resetOtp, verifyOtp } from "@/store/slices/authSlice";
import { Field, FormError, Honeypot, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import OtpCodeInput from "./OtpCodeInput";

const RESEND_SECONDS = 45;

/**
 * Passwordless sign-in: email → 6-digit code → session cookie.
 * Used by /entrar, /admin/entrar and inline in the checkout wizard ("Tus datos").
 */
export default function AuthCard({ actor, onSignedIn, prefill, extra, submitLabel }: { actor: Actor; onSignedIn?: (u: AuthUser) => void; prefill?: { first_name?: string; last_name?: string; phone?: string }; extra?: ReactNode; submitLabel?: string }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const st = useAppSelector((s) => s.auth[actor]);
  const [code, setCode] = useState("");
  const [website, setWebsite] = useState("");
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const f = useFormik({
    initialValues: { email: "" },
    validationSchema: yup.object({ email: emailField }),
    onSubmit: async (v) => {
      const r = await dispatch(requestOtp({ email: v.email.trim(), actor, website, ...prefill }));
      if (requestOtp.fulfilled.match(r)) {
        setCode("");
        setCooldown(RESEND_SECONDS);
      }
    },
  });

  const verify = useCallback(
    async (value: string) => {
      if (!st.pendingEmail) return;
      const r = await dispatch(verifyOtp({ email: st.pendingEmail, code: value, actor }));
      if (verifyOtp.fulfilled.match(r)) onSignedIn?.(r.payload);
      else setCode("");
    },
    [actor, dispatch, onSignedIn, st.pendingEmail],
  );

  const resend = async () => {
    if (!st.pendingEmail || cooldown > 0) return;
    const r = await dispatch(requestOtp({ email: st.pendingEmail, actor, ...prefill }));
    if (requestOtp.fulfilled.match(r)) setCooldown(RESEND_SECONDS);
  };

  if (st.pendingEmail) {
    return (
      <div className="space-y-5">
        <p className="flex items-start gap-2 rounded-2xl bg-secondary p-4 text-sm text-navy-950">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-navy" />
          <span className="min-w-0 break-words">{t("auth.codeSent", { email: st.pendingEmail })}</span>
        </p>
        <OtpCodeInput value={code} onChange={setCode} onComplete={verify} verifying={st.verifying} label={t("auth.codeLabel")} />
        <FormError error={st.error} />
        <button type="button" className={`${btnPrimary} w-full`} disabled={code.length !== 6 || st.verifying} onClick={() => void verify(code)}>
          {st.verifying ? <Spinner /> : null} {t("auth.verify")}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <button type="button" className="inline-flex items-center gap-1 font-medium text-navy hover:text-pink-ink" onClick={() => dispatch(resetOtp(actor))}>
            <ArrowLeft className="h-4 w-4" /> {t("auth.changeEmail")}
          </button>
          <button type="button" className="font-medium text-navy hover:text-pink-ink disabled:text-slate-400" disabled={cooldown > 0 || st.requesting} onClick={() => void resend()}>
            {cooldown > 0 ? t("auth.resendIn", { seconds: cooldown }) : t("auth.resend")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={f.handleSubmit} noValidate className="relative space-y-4">
      <Honeypot value={website} onChange={setWebsite} />
      {extra}
      <Field label={t("auth.emailLabel")} error={f.touched.email && f.errors.email}>
        <input name="email" type="email" inputMode="email" autoComplete="email" value={f.values.email} onChange={f.handleChange} onBlur={f.handleBlur} aria-invalid={Boolean(f.touched.email && f.errors.email)} className={inputClass} placeholder="tu@correo.com" />
      </Field>
      <FormError error={st.error} />
      <button type="submit" className={`${btnPrimary} w-full`} disabled={st.requesting}>
        {st.requesting ? <Spinner /> : null} {submitLabel ?? t("auth.sendCode")}
      </button>
      {actor === "admin" ? <p className="text-center text-xs text-slate-500">{t("auth.adminNote")}</p> : null}
    </form>
  );
}
