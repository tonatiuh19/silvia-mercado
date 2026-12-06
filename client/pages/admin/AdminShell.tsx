import { useEffect } from "react";
import { BarChart3, BookOpen, CalendarClock, CalendarDays, CalendarRange, FileText, Inbox, MessageSquareQuote, Package, Settings, Tag, TicketPercent, UserCog, Users } from "lucide-react";
import { canAccess, type AdminArea } from "@shared/adminAccess";
import PortalShell, { type PortalNavItem } from "@/components/portal/PortalShell";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStats } from "@/store/slices/adminSlice";

export default function AdminShell() {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.admin.user);
  const stats = useAppSelector((s) => s.admin.stats);
  const role = user?.role;
  useEffect(() => {
    if (user && canAccess(role, "dashboard")) void dispatch(fetchStats());
  }, [dispatch, user, role]);
  const all: Array<PortalNavItem & { area: AdminArea }> = [
    { area: "dashboard", to: "/admin", end: true, labelKey: "admin.nav.dashboard", icon: BarChart3 },
    { area: "orders", to: "/admin/pedidos", labelKey: "admin.nav.orders", icon: Package, section: "admin.sections.sales", badge: (stats?.orders_to_ship ?? 0) + (stats?.invoices_pending ?? 0) || undefined },
    { area: "books", to: "/admin/libros", labelKey: "admin.nav.books", icon: BookOpen, section: "admin.sections.sales" },
    { area: "prices", to: "/admin/precios", labelKey: "admin.nav.products", icon: Tag, section: "admin.sections.sales" },
    { area: "coupons", to: "/admin/cupones", labelKey: "admin.nav.coupons", icon: TicketPercent, section: "admin.sections.sales" },
    { area: "agenda", to: "/admin/calendario", labelKey: "admin.nav.calendar", icon: CalendarRange, section: "admin.sections.agenda" },
    { area: "agenda", to: "/admin/citas", labelKey: "admin.nav.bookings", icon: CalendarDays, section: "admin.sections.agenda" },
    { area: "agenda", to: "/admin/disponibilidad", labelKey: "admin.nav.availability", icon: CalendarClock, section: "admin.sections.agenda" },
    { area: "messages", to: "/admin/mensajes", labelKey: "admin.nav.messages", icon: Inbox, section: "admin.sections.marketing", badge: stats?.messages_new || undefined },
    { area: "leads", to: "/admin/contactos", labelKey: "admin.nav.leads", icon: Users, section: "admin.sections.marketing" },
    { area: "blog", to: "/admin/blog", labelKey: "admin.nav.blog", icon: FileText, section: "admin.sections.site" },
    { area: "testimonials", to: "/admin/testimonios", labelKey: "admin.nav.testimonials", icon: MessageSquareQuote, section: "admin.sections.site" },
    { area: "settings", to: "/admin/ajustes", labelKey: "admin.nav.settings", icon: Settings, section: "admin.sections.site" },
    { area: "team", to: "/admin/equipo", labelKey: "admin.nav.team", icon: UserCog, section: "admin.sections.site" },
  ];
  // Only what this role can open (the API refuses the rest with 403 anyway).
  const nav: PortalNavItem[] = all.filter((n) => canAccess(role, n.area)).map(({ area: _area, ...n }) => n);
  const tabs = ["/admin", "/admin/pedidos", "/admin/citas", "/admin/mensajes"].filter((p) => nav.some((n) => n.to === p));
  return <PortalShell actor="admin" loginPath="/admin/entrar" titleKey="admin.kicker" nav={nav} tabs={tabs.length ? tabs : nav.slice(0, 4).map((n) => n.to)} />;
}

