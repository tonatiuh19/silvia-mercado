import { useEffect } from "react";
import { BarChart3, CalendarClock, CalendarDays, FileText, Inbox, MessageSquareQuote, Package, Settings, Tag, TicketPercent, Users } from "lucide-react";
import PortalShell, { type PortalNavItem } from "@/components/portal/PortalShell";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchStats } from "@/store/slices/adminSlice";

export default function AdminShell() {
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.admin.user);
  const stats = useAppSelector((s) => s.admin.stats);
  useEffect(() => {
    if (user) void dispatch(fetchStats());
  }, [dispatch, user]);
  const nav: PortalNavItem[] = [
    { to: "/admin", end: true, labelKey: "admin.nav.dashboard", icon: BarChart3 },
    { to: "/admin/pedidos", labelKey: "admin.nav.orders", icon: Package, section: "admin.sections.sales", badge: (stats?.orders_to_ship ?? 0) + (stats?.invoices_pending ?? 0) || undefined },
    { to: "/admin/precios", labelKey: "admin.nav.products", icon: Tag, section: "admin.sections.sales" },
    { to: "/admin/cupones", labelKey: "admin.nav.coupons", icon: TicketPercent, section: "admin.sections.sales" },
    { to: "/admin/citas", labelKey: "admin.nav.bookings", icon: CalendarDays, section: "admin.sections.agenda" },
    { to: "/admin/disponibilidad", labelKey: "admin.nav.availability", icon: CalendarClock, section: "admin.sections.agenda" },
    { to: "/admin/mensajes", labelKey: "admin.nav.messages", icon: Inbox, section: "admin.sections.marketing", badge: stats?.messages_new || undefined },
    { to: "/admin/contactos", labelKey: "admin.nav.leads", icon: Users, section: "admin.sections.marketing" },
    { to: "/admin/blog", labelKey: "admin.nav.blog", icon: FileText, section: "admin.sections.site" },
    { to: "/admin/testimonios", labelKey: "admin.nav.testimonials", icon: MessageSquareQuote, section: "admin.sections.site" },
    { to: "/admin/ajustes", labelKey: "admin.nav.settings", icon: Settings, section: "admin.sections.site" },
  ];
  return <PortalShell actor="admin" loginPath="/admin/entrar" titleKey="admin.kicker" nav={nav} tabs={["/admin", "/admin/pedidos", "/admin/citas", "/admin/mensajes"]} />;
}
