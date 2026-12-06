import { useEffect, useId, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Briefcase, CalendarCheck, Download, Facebook, Home, Instagram, Linkedin, Mail, MessageCircle, MoreHorizontal, Newspaper, Sparkles, UserRound, X, Youtube, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { whatsappUrl } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchSite } from "@/store/slices/siteSlice";
import { LeadForm } from "./LeadForm";

type NavItem = { to: string; key: string; icon: LucideIcon; end?: boolean };

const NAV: NavItem[] = [
  { to: "/", key: "nav.home", icon: Home, end: true },
  { to: "/sobre-mi", key: "nav.about", icon: Sparkles },
  { to: "/libro", key: "nav.book", icon: BookOpen },
  { to: "/servicios", key: "nav.services", icon: Briefcase },
  { to: "/empresas", key: "nav.corporate", icon: Briefcase },
  { to: "/blog", key: "nav.blog", icon: Newspaper },
  { to: "/contacto", key: "nav.contact", icon: Mail },
];

/** Phones: 4 primary tabs + "Más" (bottom sheet with everything else) — same pattern as groundwork. */
const TABS: NavItem[] = [
  { to: "/", key: "nav.home", icon: Home, end: true },
  { to: "/libro", key: "nav.book", icon: BookOpen },
  { to: "/agendar", key: "nav.booking", icon: CalendarCheck },
  { to: "/cuenta", key: "nav.account", icon: UserRound },
];

const SHEET: NavItem[] = [
  { to: "/sobre-mi", key: "nav.about", icon: Sparkles },
  { to: "/servicios", key: "nav.services", icon: Briefcase },
  { to: "/empresas", key: "nav.corporate", icon: Briefcase },
  { to: "/blog", key: "nav.blog", icon: Newspaper },
  { to: "/capitulo-gratis", key: "nav.freeChapter", icon: Download },
  { to: "/contacto", key: "nav.contact", icon: Mail },
];

export function Logo({ light = false }: { light?: boolean }) {
  const { t } = useTranslation();
  return (
    <Link to="/" className="flex min-w-0 items-center gap-2.5" aria-label={t("brand.homeAria")}>
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-navy to-pink font-display text-lg font-bold text-white">SM</span>
      <span className={cn("min-w-0 font-display text-lg font-semibold leading-none", light ? "text-white" : "text-navy-950")}>
        <span className="block truncate">{t("brand.name")}</span>
        <span className={cn("mt-1 block truncate font-sans text-[11px] font-medium uppercase tracking-widest", light ? "text-white/70" : "text-muted-foreground")}>{t("brand.tagline")}</span>
      </span>
    </Link>
  );
}

function Header() {
  const { t } = useTranslation();
  return (
    <header className="site-header sticky top-0 z-40 border-b border-border/70 bg-white/85 backdrop-blur-lg">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Logo />
        <nav className="hidden min-w-0 items-center gap-1 lg:flex" aria-label={t("nav.aria")}>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn("rounded-full px-3 py-2 text-sm font-medium transition-colors hover:bg-secondary hover:text-primary", isActive ? "text-primary" : "text-slate-600")}>
              {t(n.key)}
            </NavLink>
          ))}
        </nav>
        <div className="flex shrink-0 items-center gap-2">
          <Link to="/cuenta" className="hidden h-10 w-10 place-items-center rounded-full text-navy transition hover:bg-secondary lg:grid" aria-label={t("nav.account")}>
            <UserRound className="h-5 w-5" />
          </Link>
          <Link to="/agendar" className="inline-flex min-h-10 items-center rounded-full bg-navy px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-navy-800 sm:px-5">
            {t("nav.cta")}
          </Link>
        </div>
      </div>
    </header>
  );
}

function SocialLinks({ className }: { className?: string }) {
  const s = useAppSelector((st) => st.site.data?.settings);
  if (!s) return null;
  const links: Array<[string, string, LucideIcon]> = [
    [s.social_instagram, "Instagram", Instagram],
    [s.social_facebook, "Facebook", Facebook],
    [s.social_linkedin, "LinkedIn", Linkedin],
    [s.social_youtube, "YouTube", Youtube],
  ];
  const visible = links.filter(([url]) => url);
  if (!visible.length) return null;
  return (
    <ul className={cn("flex flex-wrap gap-2", className)}>
      {visible.map(([url, label, Icon]) => (
        <li key={label}>
          <a href={url} target="_blank" rel="noopener noreferrer" aria-label={label} className="grid h-10 w-10 place-items-center rounded-full bg-white/10 text-white transition hover:bg-pink hover:text-navy-950">
            <Icon className="h-5 w-5" />
          </a>
        </li>
      ))}
    </ul>
  );
}

function Footer() {
  const { t } = useTranslation();
  const settings = useAppSelector((s) => s.site.data?.settings);
  return (
    <footer className="bg-navy-950 text-white/80">
      <div className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 md:grid-cols-2 lg:grid-cols-4">
        <div className="min-w-0 lg:col-span-2">
          <Logo light />
          <p className="mt-4 max-w-sm text-sm leading-relaxed">{t("footer.tagline")}</p>
          <SocialLinks className="mt-5" />
          {settings?.contact_email ? (
            <a href={`mailto:${settings.contact_email}`} className="mt-4 inline-flex items-center gap-2 break-all text-sm hover:text-pink">
              <Mail className="h-4 w-4 shrink-0" /> {settings.contact_email}
            </a>
          ) : null}
          <div className="mt-8 max-w-sm">
            <p className="font-semibold text-white">{t("footer.newsletterTitle")}</p>
            <p className="mb-3 text-sm text-white/70">{t("footer.newsletterText")}</p>
            <LeadForm source="newsletter" tone="dark" />
          </div>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold text-white">{t("footer.explore")}</h3>
          <ul className="space-y-2 text-sm">
            {[...NAV.slice(1), { to: "/capitulo-gratis", key: "nav.freeChapter", icon: Download }, { to: "/cuenta", key: "nav.account", icon: UserRound }].map((n) => (
              <li key={n.to}>
                <Link className="hover:text-pink" to={n.to}>
                  {t(n.key)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="mb-3 text-sm font-semibold text-white">{t("footer.legal")}</h3>
          <ul className="space-y-2 text-sm">
            <li><Link className="hover:text-pink" to="/aviso-de-privacidad">{t("footer.privacy")}</Link></li>
            <li><Link className="hover:text-pink" to="/terminos">{t("footer.terms")}</Link></li>
            <li><Link className="hover:text-pink" to="/reembolsos">{t("footer.refunds")}</Link></li>
            {/* Discreet staff entrance (the panel itself is noindex and role-protected). */}
            <li><Link className="text-white/50 hover:text-pink" to="/admin/entrar" rel="nofollow">{t("footer.staff")}</Link></li>
          </ul>
        </div>
      </div>
      <div className="border-t border-white/10">
        <div className="mx-auto max-w-6xl space-y-2 px-4 py-6 text-xs leading-relaxed text-white/60 sm:px-6">
          <p>{t("footer.disclaimer")}</p>
          <p>{t("footer.rights", { year: new Date().getFullYear() })}</p>
        </div>
      </div>
    </footer>
  );
}

export function WhatsAppButton() {
  const { t } = useTranslation();
  const number = useAppSelector((s) => s.site.data?.settings.whatsapp_number);
  if (!number) return null;
  return (
    <a href={whatsappUrl(number, t("whatsapp.message"))} target="_blank" rel="noopener noreferrer" aria-label={t("whatsapp.label")} className="site-whatsapp">
      <MessageCircle className="h-7 w-7" />
    </a>
  );
}

function MobileTabs() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const sheetId = useId();

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button type="button" className={cn("site-sheet-overlay", open && "is-open")} aria-label={t("common.closeMenu")} tabIndex={open ? 0 : -1} onClick={() => setOpen(false)} />
      <aside id={sheetId} className={cn("site-sheet", open && "is-open")} aria-label={t("common.menu")} aria-hidden={!open}>
        <div className="site-sheet-head">
          <span className="site-sheet-grip" aria-hidden />
          <strong>{t("common.menu")}</strong>
          <button type="button" className="site-sheet-close" onClick={() => setOpen(false)} aria-label={t("common.closeMenu")} tabIndex={open ? 0 : -1}>
            <X size={18} aria-hidden />
          </button>
        </div>
        <nav className="site-sheet-nav" aria-label={t("common.menu")}>
          {SHEET.map((n) => (
            <NavLink key={n.to} to={n.to} tabIndex={open ? 0 : -1} className={({ isActive }) => cn("site-sheet-link", isActive && "is-active")}>
              <n.icon size={18} aria-hidden />
              <span>{t(n.key)}</span>
            </NavLink>
          ))}
        </nav>
        <Link to="/agendar" tabIndex={open ? 0 : -1} className="mt-4 flex min-h-12 items-center justify-center rounded-full bg-pink font-semibold text-navy-950">
          {t("nav.cta")}
        </Link>
      </aside>
      <nav className="site-tabbar" aria-label={t("nav.quick")}>
        {TABS.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => cn("site-tab", isActive && !open && "is-active")}>
            <span className="site-tab-icon">
              <n.icon size={21} strokeWidth={1.8} aria-hidden />
            </span>
            <span className="site-tab-label">{t(n.key)}</span>
          </NavLink>
        ))}
        <button type="button" className={cn("site-tab", open && "is-active")} aria-expanded={open} aria-controls={sheetId} onClick={() => setOpen((v) => !v)}>
          <span className="site-tab-icon">
            <MoreHorizontal size={21} strokeWidth={1.8} aria-hidden />
          </span>
          <span className="site-tab-label">{t("common.more")}</span>
        </button>
      </nav>
    </>
  );
}

export default function SiteLayout() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { pathname, hash } = useLocation();
  const loaded = useAppSelector((s) => Boolean(s.site.data));

  useEffect(() => {
    if (!loaded) void dispatch(fetchSite());
  }, [dispatch, loaded]);

  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    window.scrollTo(0, 0);
  }, [pathname, hash]);

  return (
    <div className="site-shell flex min-h-screen flex-col">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-white focus:px-4 focus:py-2 focus:shadow">
        {t("common.skipToContent")}
      </a>
      <Header />
      <main id="contenido" className="site-main min-w-0 flex-1">
        <Outlet />
      </main>
      <Footer />
      <WhatsAppButton />
      <MobileTabs />
    </div>
  );
}
