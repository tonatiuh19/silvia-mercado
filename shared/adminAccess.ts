import type { AdminRole } from "./api";

/**
 * Which staff roles see which admin area. The API enforces the same rules per route (inline in
 * api/index.ts, see ADMIN_ROUTE_ROLES); api/admins.test.ts keeps the two in sync.
 */
export type AdminArea = "dashboard" | "orders" | "prices" | "coupons" | "agenda" | "messages" | "leads" | "blog" | "testimonials" | "settings" | "team" | "books";

export const ADMIN_AREA_ROLES: Record<AdminArea, AdminRole[]> = {
  dashboard: ["owner", "admin"],
  orders: ["owner", "admin"],
  prices: ["owner"],
  coupons: ["owner", "admin"],
  agenda: ["owner", "admin"],
  messages: ["owner", "admin"],
  leads: ["owner", "admin"],
  blog: ["owner", "admin", "content"],
  testimonials: ["owner", "admin", "content"],
  settings: ["owner"],
  team: ["owner"],
  books: ["owner", "admin"],
};

export const canAccess = (role: string | null | undefined, area: AdminArea): boolean => Boolean(role && (ADMIN_AREA_ROLES[area] as string[]).includes(role));

/** Where a staff member lands after signing in (content editors have no dashboard). */
export const adminHome = (role: string | null | undefined): string => (canAccess(role, "dashboard") ? "/admin" : "/admin/blog");
