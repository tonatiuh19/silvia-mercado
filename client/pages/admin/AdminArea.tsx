import type { ReactNode } from "react";
import { Link, Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import { adminHome, canAccess, type AdminArea as Area } from "@shared/adminAccess";
import { useAppSelector } from "@/store/hooks";

/**
 * Route guard for one admin area (roles: shared/adminAccess.ts). The API enforces the same rules;
 * this only turns a wall of 403s into a friendly page. Content editors opening /admin go to the blog.
 */
export default function AdminArea({ area, children }: { area: Area; children: ReactNode }) {
  const { t } = useTranslation();
  const role = useAppSelector((s) => s.auth.admin.user?.role);
  if (!role || canAccess(role, area)) return <>{children}</>;
  if (area === "dashboard") return <Navigate to={adminHome(role)} replace />;
  return (
    <div className="mx-auto max-w-md rounded-3xl bg-white p-8 text-center ring-1 ring-border">
      <Lock className="mx-auto h-8 w-8 text-pink-ink" aria-hidden />
      <h1 className="mt-3 font-display text-2xl font-semibold text-navy-950">{t("admin.noAccess.title")}</h1>
      <p className="mt-2 text-sm text-slate-600">{t("admin.noAccess.text")}</p>
      <Link to={adminHome(role)} className="mt-5 inline-flex rounded-full bg-navy px-5 py-2.5 text-sm font-semibold text-white">
        {t("admin.noAccess.cta")}
      </Link>
    </div>
  );
}
