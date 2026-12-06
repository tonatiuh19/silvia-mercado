import { useTranslation } from "react-i18next";
import { FileText, Truck } from "lucide-react";
import type { Order, OrderStatus } from "@shared/api";
import { PortalPage, StatusBadge } from "@/components/portal/PortalShell";
import { GridTable, GridToolbar, useAdminGrid, type GridColumn } from "@/components/admin/AdminGrid";
import { formatMXN, formatShortDate } from "@/lib/format";

const STATUSES: OrderStatus[] = ["paid", "fulfilled", "shipped", "refunded", "cancelled", "pending", "expired"];
const FILTERS = ["status", "kind", "from", "to"];

export default function AdminPedidos() {
  const { t } = useTranslation();
  const g = useAdminGrid("orders", "/admin/orders", { filters: FILTERS });
  const columns: GridColumn<Order>[] = [
    { key: "number", label: t("admin.orders.colNumber"), sort: "number", primary: true, render: (o) => o.order_number },
    { key: "date", label: t("admin.orders.colDate"), sort: "created_at", render: (o) => formatShortDate(o.created_at) },
    { key: "customer", label: t("admin.orders.colCustomer"), sort: "customer", render: (o) => <span className="block max-w-[16rem] truncate md:max-w-none">{o.contact_name}</span> },
    { key: "items", label: t("admin.orders.colItems"), render: (o) => <span className="text-slate-600">{o.items.map((i) => i.name).join(", ")}</span> },
    { key: "total", label: t("common.total"), sort: "total", className: "md:text-right", render: (o) => (o.total_cents === 0 ? t("checkout.free") : formatMXN(o.total_cents)) },
    {
      key: "status",
      label: t("common.status"),
      sort: "status",
      render: (o) => (
        <span className="inline-flex items-center gap-1.5">
          <StatusBadge group="order" status={o.status} />
          {o.status === "paid" && o.shipping ? <Truck className="h-4 w-4 text-pink-ink" aria-label={t("admin.stats.toShip")} /> : null}
          {o.needs_invoice && !o.invoice_sent_at ? <FileText className="h-4 w-4 text-pink-ink" aria-label={t("admin.stats.invoices")} /> : null}
        </span>
      ),
    },
  ];
  return (
    <PortalPage title={t("admin.nav.orders")}>
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.orders.search")}
        filters={[
          {
            key: "status",
            label: t("common.status"),
            allLabel: t("admin.orders.statusSold"),
            options: [{ value: "all", label: t("admin.orders.statusAll") }, { value: "to_ship", label: t("admin.stats.toShip") }, { value: "invoice_pending", label: t("admin.stats.invoices") }, ...STATUSES.map((s) => ({ value: s, label: t(`status.order.${s}`) }))],
          },
          { key: "kind", label: t("admin.orders.kind"), options: [{ value: "book", label: t("admin.orders.kindBook") }, { value: "service", label: t("admin.orders.kindService") }] },
          { key: "from", label: t("admin.grid.from"), type: "date", options: [] },
          { key: "to", label: t("admin.grid.to"), type: "date", options: [] },
        ]}
      />
      <GridTable api={g} columns={columns} empty={t("admin.orders.empty")} rowHref={(o) => `/admin/pedidos/${o.id}`} />
    </PortalPage>
  );
}
