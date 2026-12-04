import { useEffect, useId, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { LogOut, MoreHorizontal, X, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { Actor } from "@shared/api";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMe, logout } from "@/store/slices/authSlice";
import PageMeta from "@/components/PageMeta";

export type PortalNavItem = {
  to: string;
  end?: boolean;
  labelKey: string;
  icon: LucideIcon;
  /** i18n key of the group heading this item sits under. */
  section?: string;
  badge?: number;
};

type Props = {
  actor: Actor;
  loginPath: string;
  titleKey: string;
  nav: PortalNavItem[];
  /** Phones: paths shown in the bottom tab bar (max 4, in order); everything else lives under "Más". */
  tabs?: string[];
};

/**
 * Groundwork portal shell: desktop left rail; under 900px a mobile top bar, a bottom tab bar
 * (4 tabs + "Más") and the full menu as a bottom sheet. Main scrolls inside itself, never sideways.
 */
export default function PortalShell({ actor, loginPath, titleKey, nav, tabs }: Props) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const mainRef = useRef<HTMLElement>(null);
  const navId = useId();
  const [navOpen, setNavOpen] = useState(false);
  const { user, bootstrapped, loadingMe } = useAppSelector((s) => s.auth[actor]);

  useEffect(() => {
    if (location.hash) return;
    mainRef.current?.scrollTo?.({ top: 0, left: 0, behavior: "auto" });
  }, [location.pathname, location.hash]);

  useEffect(() => {
    if (!bootstrapped) void dispatch(fetchMe(actor));
  }, [actor, bootstrapped, dispatch]);

  useEffect(() => {
    if (bootstrapped && !user && !loadingMe) navigate(`${loginPath}?next=${encodeURIComponent(location.pathname + location.search)}`, { replace: true });
  }, [bootstrapped, user, loadingMe, navigate, loginPath, location.pathname, location.search]);

  useEffect(() => setNavOpen(false), [location.pathname]);

  useEffect(() => {
    if (!navOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setNavOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [navOpen]);

  if (!bootstrapped || loadingMe || !user) {
    return (
      <div className="portal-shell portal-shell--loading" aria-busy>
        <div className="portal-skeleton" />
      </div>
    );
  }

  const homePath = actor === "admin" ? "/admin" : "/cuenta";
  const closeNav = () => setNavOpen(false);
  const tabItems = [...(tabs ?? []).map((to) => nav.find((i) => i.to === to)).filter((i): i is PortalNavItem => Boolean(i)), ...nav.filter((i) => !(tabs ?? []).includes(i.to))].slice(0, 4);
  const activeNav = nav
    .filter((item) => (item.end ? location.pathname === item.to : location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)))
    .sort((a, b) => b.to.length - a.to.length)[0];
  const initials = `${user.first_name?.[0] || ""}${user.last_name?.[0] || ""}`.toUpperCase() || user.email[0].toUpperCase();

  return (
    <div className={`portal-shell portal-shell--${actor}${navOpen ? " is-nav-open" : ""}`}>
      <PageMeta title={`${t(activeNav?.labelKey ?? titleKey)} · ${t("brand.name")}`} description={t(titleKey)} noIndex />

      <header className="portal-mobile-bar">
        <Link to={homePath} className="portal-mobile-brand" onClick={closeNav}>
          <span className="portal-monogram">SM</span>
          <span className="portal-mobile-kicker">{t(titleKey)}</span>
        </Link>
        <span className="portal-avatar portal-avatar--sm" aria-hidden>
          {initials}
        </span>
      </header>

      <button type="button" className="portal-nav-overlay" aria-label={t("common.closeMenu")} tabIndex={navOpen ? 0 : -1} onClick={closeNav} />

      <aside className="portal-sidebar" id={navId} aria-label={t("common.menu")}>
        <div className="portal-sheet-head">
          <span className="portal-sheet-grip" aria-hidden />
          <strong>{t("common.menu")}</strong>
          <button type="button" className="portal-sheet-close" onClick={closeNav} aria-label={t("common.closeMenu")}>
            <X size={18} aria-hidden />
          </button>
        </div>
        <Link to="/" className="portal-sidebar-brand" onClick={closeNav}>
          <span className="portal-monogram">SM</span>
          <span>{t("brand.name")}</span>
        </Link>
        <p className="portal-sidebar-kicker">{t(titleKey)}</p>
        <nav className={`portal-sidebar-nav${nav.some((i) => i.section) ? " has-sections" : ""}`} aria-label={t(titleKey)}>
          {nav.map((item, idx) => {
            const heading =
              item.section && item.section !== nav[idx - 1]?.section ? (
                <p key={`s-${item.section}`} className="portal-nav-section">
                  <span>{t(item.section)}</span>
                </p>
              ) : null;
            const row = (
              <NavLink key={item.to} to={item.to} end={item.end} onClick={closeNav} className={({ isActive }) => (isActive ? "portal-nav-link is-active" : "portal-nav-link")}>
                <item.icon size={17} strokeWidth={1.7} />
                <span>{t(item.labelKey)}</span>
                {item.badge ? <span className="portal-nav-badge">{item.badge > 99 ? "99+" : item.badge}</span> : null}
              </NavLink>
            );
            return heading ? [heading, row] : row;
          })}
        </nav>
        <div className="portal-sidebar-foot">
          <div className="portal-sidebar-user">
            <span className="portal-avatar" aria-hidden>
              {initials}
            </span>
            <span className="min-w-0">
              <strong>{[user.first_name, user.last_name].filter(Boolean).join(" ") || user.email}</strong>
              <span>{user.email}</span>
            </span>
          </div>
          <button
            type="button"
            className="portal-logout"
            onClick={async () => {
              closeNav();
              await dispatch(logout(actor));
              navigate(actor === "admin" ? loginPath : "/");
            }}
          >
            <LogOut size={15} /> {t("common.signOut")}
          </button>
        </div>
      </aside>

      <main className="portal-main" ref={mainRef}>
        <Outlet />
      </main>

      <nav className="portal-tabbar" aria-label={t("nav.quick")}>
        {tabItems.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} onClick={closeNav} className={({ isActive }) => (isActive && !navOpen ? "portal-tab is-active" : "portal-tab")}>
            <span className="portal-tab-icon">
              <item.icon size={21} strokeWidth={1.8} aria-hidden />
              {item.badge ? <span className="portal-tab-badge">{item.badge > 99 ? "99+" : item.badge}</span> : null}
            </span>
            <span className="portal-tab-label">{t(item.labelKey)}</span>
          </NavLink>
        ))}
        <button type="button" className={navOpen ? "portal-tab is-active" : "portal-tab"} aria-expanded={navOpen} aria-controls={navId} onClick={() => setNavOpen((v) => !v)}>
          <span className="portal-tab-icon">
            <MoreHorizontal size={21} strokeWidth={1.8} aria-hidden />
          </span>
          <span className="portal-tab-label">{t("common.more")}</span>
        </button>
      </nav>
    </div>
  );
}

/** Page header inside the portal main area. */
export function PortalPage({ title, lead, actions, children }: { title: string; lead?: string; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="portal-page">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="font-display text-[1.75rem] font-semibold leading-tight text-navy-950 sm:text-4xl">{title}</h1>
          {lead ? <p className="mt-2 max-w-2xl text-sm text-slate-600">{lead}</p> : null}
        </div>
        {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
      </div>
      {children}
    </div>
  );
}

export function StatusBadge({ group, status }: { group: "order" | "booking" | "lead" | "contact" | "corporate"; status: string }) {
  const { t } = useTranslation();
  const tone =
    ["paid", "confirmed", "fulfilled", "completed", "won", "replied", "shipped"].includes(status)
      ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
      : ["cancelled", "refunded", "expired", "no_show", "lost", "unsubscribed"].includes(status)
        ? "bg-slate-100 text-slate-600 ring-slate-200"
        : "bg-pink-tint text-pink-ink ring-pink/30";
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${tone}`}>{t(`status.${group}.${status}`)}</span>;
}
