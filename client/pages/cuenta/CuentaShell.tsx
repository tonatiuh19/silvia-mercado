import { BookOpen, CalendarCheck, Home, Package, UserRound } from "lucide-react";
import PortalShell, { type PortalNavItem } from "@/components/portal/PortalShell";

const NAV: PortalNavItem[] = [
  { to: "/cuenta", end: true, labelKey: "account.nav.overview", icon: Home },
  { to: "/cuenta/pedidos", labelKey: "account.nav.orders", icon: Package },
  { to: "/cuenta/libros", labelKey: "account.nav.books", icon: BookOpen },
  { to: "/cuenta/sesiones", labelKey: "account.nav.bookings", icon: CalendarCheck },
  { to: "/cuenta/perfil", labelKey: "account.nav.profile", icon: UserRound },
];

export default function CuentaShell() {
  return <PortalShell actor="customer" loginPath="/entrar" titleKey="account.kicker" nav={NAV} tabs={NAV.map((n) => n.to)} />;
}
