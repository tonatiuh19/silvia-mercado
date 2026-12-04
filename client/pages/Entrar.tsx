import { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { Actor } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import AuthCard from "@/components/portal/AuthCard";
import { Logo } from "@/components/site/SiteLayout";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMe } from "@/store/slices/authSlice";

/** /entrar (customer) and /admin/entrar (admin): passwordless sign-in. */
export default function Entrar({ actor }: { actor: Actor }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { user, bootstrapped } = useAppSelector((s) => s.auth[actor]);
  const home = actor === "admin" ? "/admin" : "/cuenta";
  const next = params.get("next");
  const target = next && next.startsWith(home) ? next : home;

  useEffect(() => {
    if (!bootstrapped) void dispatch(fetchMe(actor));
  }, [actor, bootstrapped, dispatch]);

  useEffect(() => {
    if (user) navigate(target, { replace: true });
  }, [navigate, target, user]);

  return (
    <div className="grid min-h-[100dvh] place-items-center bg-gradient-to-b from-secondary to-white px-4 py-10">
      <PageMeta title={actor === "admin" ? t("meta.admin.title") : t("meta.signIn.title")} description={t("meta.signIn.description")} noIndex />
      <div className="w-full max-w-md">
        <div className="mb-8 flex justify-center">
          <Logo />
        </div>
        <div className="rounded-3xl bg-white p-6 shadow-xl ring-1 ring-border sm:p-8">
          <h1 className="font-display text-2xl font-semibold text-navy-950">{t(actor === "admin" ? "auth.adminTitle" : "auth.customerTitle")}</h1>
          <p className="mb-6 mt-1 text-sm text-slate-600">{t(actor === "admin" ? "auth.adminSubtitle" : "auth.customerSubtitle")}</p>
          <AuthCard actor={actor} onSignedIn={() => navigate(target, { replace: true })} />
        </div>
      </div>
    </div>
  );
}
