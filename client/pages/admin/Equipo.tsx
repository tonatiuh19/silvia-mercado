import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Plus, ShieldCheck, UserX, UserCheck } from "lucide-react";
import { ADMIN_ROLES, type AdminMember, type AdminRole } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchTeam, inviteMember, updateMember } from "@/store/slices/adminSlice";
import { translateApiError } from "@/lib/api";
import { formatShortDate } from "@/lib/format";
import { cn } from "@/lib/cn";
import { ListSkeleton } from "@/components/ui/Skeleton";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Owners manage who can enter the panel and with which role (table `admins`). */
export default function Equipo() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { team, saving, error, loaded } = useAppSelector((s) => s.admin);
  const me = useAppSelector((s) => s.auth.admin.user);
  const [form, setForm] = useState<{ email: string; first_name: string; role: AdminRole } | null>(null);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    void dispatch(fetchTeam());
  }, [dispatch]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    if (!EMAIL_RE.test(form.email.trim())) return setFormError(t("validation.email"));
    setFormError("");
    const r = await dispatch(inviteMember({ email: form.email.trim(), first_name: form.first_name.trim() || undefined, role: form.role }));
    if (inviteMember.fulfilled.match(r)) setForm(null);
  }

  const name = (m: AdminMember) => [m.first_name, m.last_name].filter(Boolean).join(" ") || m.email;

  return (
    <PortalPage
      title={t("admin.nav.team")}
      actions={
        <button type="button" className={btnSmall} onClick={() => setForm({ email: "", first_name: "", role: "admin" })}>
          <Plus className="h-4 w-4" /> {t("admin.team.add")}
        </button>
      }
    >
      <p className="mb-5 text-sm text-slate-600">{t("admin.team.intro")}</p>

      {form ? (
        <form onSubmit={invite} noValidate className="mb-5 grid gap-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:grid-cols-2 sm:p-6">
          <Field label={t("admin.team.email")} error={formError}>
            <input type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputClass} />
          </Field>
          <Field label={t("admin.team.firstName")} optional>
            <input value={form.first_name} onChange={(e) => setForm({ ...form, first_name: e.target.value })} className={inputClass} />
          </Field>
          <fieldset className="sm:col-span-2">
            <legend className="mb-2 text-sm font-semibold text-navy-950">{t("admin.team.role")}</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              {ADMIN_ROLES.map((r) => (
                <label key={r} className={cn("cursor-pointer rounded-2xl border p-3 text-sm transition", form.role === r ? "border-navy bg-navy-tint" : "border-border bg-white hover:border-navy/40")}>
                  <input type="radio" name="role" value={r} checked={form.role === r} onChange={() => setForm({ ...form, role: r })} className="sr-only" />
                  <span className="block font-semibold text-navy-950">{t(`admin.team.roles.${r}`)}</span>
                  <span className="mt-1 block text-xs text-slate-600">{t(`admin.team.roleHelp.${r}`)}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="sm:col-span-2">
            <FormError error={translateApiError(t, error)} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button type="submit" className={btnPrimary} disabled={saving}>
              {saving ? <Spinner /> : null} {t("admin.team.invite")}
            </button>
            <button type="button" className={btnSmall} onClick={() => setForm(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </form>
      ) : !form && error ? (
        <div className="mb-4">
          <FormError error={translateApiError(t, error)} />
        </div>
      ) : null}

      {!loaded["admin/team"] ? (
        <ListSkeleton rows={3} actions={2} badge={false} />
      ) : (
        <ul className="space-y-3">
          {team.map((m) => {
            const isMe = me?.email === m.email;
            return (
              <li key={m.id} className={cn("flex flex-col gap-3 rounded-3xl bg-white p-4 ring-1 ring-border sm:flex-row sm:items-center sm:justify-between sm:p-5", !m.active && "opacity-60")}>
                <div className="min-w-0">
                  <p className="flex items-center gap-2 font-semibold text-navy-950">
                    {m.role === "owner" ? <ShieldCheck className="h-4 w-4 shrink-0 text-pink-ink" aria-hidden /> : null}
                    <span className="truncate">{name(m)}</span>
                    {isMe ? <span className="rounded-full bg-navy-tint px-2 py-0.5 text-xs font-medium text-navy">{t("admin.team.you")}</span> : null}
                  </p>
                  <p className="truncate text-sm text-slate-600">{m.email}</p>
                  <p className="text-xs text-slate-500">
                    {m.active ? (m.last_login_at ? t("admin.team.lastLogin", { date: formatShortDate(m.last_login_at) }) : t("admin.team.neverLoggedIn")) : t("admin.team.inactive")}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="sr-only" htmlFor={`role-${m.id}`}>
                    {t("admin.team.role")}
                  </label>
                  <select id={`role-${m.id}`} value={m.role} disabled={saving || !m.active} onChange={(e) => void dispatch(updateMember({ id: m.id, patch: { role: e.target.value as AdminRole } }))} className={cn(inputClass, "w-auto py-2")}>
                    {ADMIN_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {t(`admin.team.roles.${r}`)}
                      </option>
                    ))}
                  </select>
                  <button type="button" className={btnSmall} disabled={saving} onClick={() => void dispatch(updateMember({ id: m.id, patch: { active: !m.active } }))}>
                    {m.active ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />} {t(m.active ? "admin.team.deactivate" : "admin.team.reactivate")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PortalPage>
  );
}
