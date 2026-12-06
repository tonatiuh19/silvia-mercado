import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Download, Search, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { translateApiError } from "@/lib/api";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { blankGrid, fetchGrid, type GridState } from "@/store/slices/gridSlice";
import { FormError, inputClass } from "@/components/site/primitives";
import { ListSkeleton, Sk, SkeletonRegion } from "@/components/ui/Skeleton";

/**
 * Server-side admin grids (search / filters / sort / pages / CSV are all done by the API: GRID in
 * api/index.ts). State lives in the URL (?q=&status=&page=…) so back / forward, reloads and shared
 * links show the same list. The previous page stays on screen (dimmed) while the next one loads.
 */
export type GridFilterDef = { key: string; label: string; options: Array<{ value: string; label: string }>; allLabel?: string; type?: "select" | "date" };
type Values = { q: string; page: number; pageSize: number; sort: string; dir: "asc" | "desc"; filters: Record<string, string> };

const PAGE_SIZES = [25, 50, 100];

/**
 * `tabs`: URL keys that are views (e.g. Citas' upcoming / past), not filters: they never make the list
 * "filtered" (no "nothing matches your filters" message) and "Quitar filtros" leaves them alone.
 */
export function useAdminGrid(id: string, path: string, opts: { filters?: string[]; tabs?: string[]; fixed?: Record<string, string> } = {}) {
  const dispatch = useAppDispatch();
  const [params, setParams] = useSearchParams();
  const grid: GridState = useAppSelector((s) => s.grid[id]) ?? blankGrid;
  const filterKeys = useMemo(() => opts.filters ?? [], [opts.filters]);

  const values: Values = {
    q: params.get("q") ?? "",
    page: Math.max(1, Number(params.get("page")) || 1),
    pageSize: PAGE_SIZES.includes(Number(params.get("page_size"))) ? Number(params.get("page_size")) : 25,
    sort: params.get("sort") ?? "",
    dir: params.get("dir") === "asc" ? "asc" : "desc",
    filters: Object.fromEntries(filterKeys.map((k) => [k, params.get(k) ?? ""])),
  };

  /** The API query: URL state + fixed params (e.g. Mensajes' tab), empty values dropped. */
  const query = useMemo(() => {
    const q = new URLSearchParams();
    if (values.q.trim()) q.set("q", values.q.trim());
    for (const [k, v] of Object.entries(values.filters)) if (v) q.set(k, v);
    if (values.sort) {
      q.set("sort", values.sort);
      q.set("dir", values.dir);
    }
    if (values.page > 1) q.set("page", String(values.page));
    if (values.pageSize !== 25) q.set("page_size", String(values.pageSize));
    for (const [k, v] of Object.entries(opts.fixed ?? {})) q.set(k, v);
    return q.toString();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params, JSON.stringify(opts.fixed)]);

  const reload = useCallback(() => dispatch(fetchGrid({ id, path, query })), [dispatch, id, path, query]);
  useEffect(() => {
    void reload();
  }, [reload]);

  /** Change URL state; anything but paging goes back to page 1. */
  const set = useCallback(
    (patch: Partial<{ q: string; page: number; pageSize: number; sort: string; dir: "asc" | "desc" } & Record<string, string | number>>) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            const key = k === "pageSize" ? "page_size" : k;
            if (v === "" || v === undefined || v === null || (key === "page" && Number(v) <= 1) || (key === "page_size" && Number(v) === 25)) next.delete(key);
            else next.set(key, String(v));
          }
          if (!("page" in patch)) next.delete("page");
          return next;
        },
        { replace: "q" in patch }, // typing doesn't flood the back button
      );
    },
    [setParams],
  );

  const realFilters = filterKeys.filter((k) => !(opts.tabs ?? []).includes(k));
  const clearFilters = useCallback(() => set({ q: "", ...Object.fromEntries(realFilters.map((k) => [k, ""])) }), [set, realFilters.join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const csvHref = `/api${path}?${new URLSearchParams([...new URLSearchParams(query).entries()].filter(([k]) => k !== "page" && k !== "page_size")).toString()}${query ? "&" : ""}format=csv`;
  const filtered = Boolean(values.q.trim()) || realFilters.some((k) => Boolean(values.filters[k]));
  return { grid, values, set, reload, clearFilters, csvHref, filtered };
}

export type AdminGridApi = ReturnType<typeof useAdminGrid>;

// ── Toolbar ─────────────────────────────────────────────────────────────────

function SearchBox({ value, onSearch, placeholder }: { value: string; onSearch: (q: string) => void; placeholder: string }) {
  const [text, setText] = useState(value);
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) setText(value); // back / forward / "clear filters"
    last.current = value;
  }, [value]);
  useEffect(() => {
    if (text.trim() === value.trim()) return;
    const id = window.setTimeout(() => {
      last.current = text.trim();
      onSearch(text.trim());
    }, 300);
    return () => window.clearTimeout(id);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <label className="relative block min-w-0 flex-1 sm:max-w-xs">
      <span className="sr-only">{placeholder}</span>
      <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
      <input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className={cn(inputClass, "py-2.5 pl-10 pr-9")} />
      {text ? (
        <button type="button" onClick={() => setText("")} aria-label="Borrar búsqueda" className="absolute right-2.5 top-1/2 grid h-6 w-6 -translate-y-1/2 place-items-center rounded-full text-slate-400 hover:bg-secondary hover:text-navy">
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </label>
  );
}

export function GridToolbar({ api: g, filters = [], searchPlaceholder, sortOptions, exportable = true, children }: { api: AdminGridApi; filters?: GridFilterDef[]; searchPlaceholder: string; sortOptions?: Array<{ value: string; label: string }>; exportable?: boolean; children?: ReactNode }) {
  const { t } = useTranslation();
  const { grid, values, set } = g;
  return (
    <div className="mb-4 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <SearchBox value={values.q} onSearch={(q) => set({ q })} placeholder={searchPlaceholder} />
        {filters.map((f) =>
          f.type === "date" ? (
            <label key={f.key} className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
              {f.label}
              <input type="date" value={values.filters[f.key] ?? ""} onChange={(e) => set({ [f.key]: e.target.value })} className={cn(inputClass, "w-auto py-2 text-sm")} />
            </label>
          ) : (
            <select key={f.key} aria-label={f.label} value={values.filters[f.key] ?? ""} onChange={(e) => set({ [f.key]: e.target.value })} className={cn(inputClass, "w-auto py-2.5 text-sm", values.filters[f.key] && "border-navy ring-1 ring-navy/20")}>
              <option value="">{f.allLabel ?? `${f.label}: ${t("admin.grid.all")}`}</option>
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          ),
        )}
        {sortOptions ? (
          <select
            aria-label={t("admin.grid.sortBy")}
            value={values.sort ? `${values.sort}:${values.dir}` : ""}
            onChange={(e) => {
              const [sort, dir] = e.target.value.split(":");
              set({ sort: sort ?? "", dir: (dir as "asc" | "desc") ?? "desc" });
            }}
            className={cn(inputClass, "w-auto py-2.5 text-sm")}
          >
            <option value="">{t("admin.grid.sortDefault")}</option>
            {sortOptions.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        ) : null}
        {children}
        <span className="ml-auto flex items-center gap-2">
          <span className="text-sm text-slate-500" aria-live="polite">
            {grid.loaded ? t("admin.grid.results", { count: grid.total }) : ""}
          </span>
          {exportable ? (
            <a href={g.csvHref} download className="inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-semibold text-navy ring-1 ring-border transition hover:ring-pink" aria-label={t("admin.grid.exportAria")}>
              <Download className="h-4 w-4" /> CSV
            </a>
          ) : null}
        </span>
      </div>
      {g.filtered ? (
        <button type="button" onClick={g.clearFilters} className="inline-flex items-center gap-1 text-xs font-semibold text-navy hover:text-pink-ink">
          <X className="h-3.5 w-3.5" /> {t("admin.grid.clear")}
        </button>
      ) : null}
    </div>
  );
}

// ── Body: table (desktop) that stacks into cards on phones, or cards everywhere ──

export type GridColumn<T> = { key: string; label: string; sort?: string; render: (row: T) => ReactNode; className?: string; primary?: boolean };

function SortHeader({ col, api: { values, set } }: { col: GridColumn<any>; api: AdminGridApi }) {
  if (!col.sort) return <>{col.label}</>;
  const active = values.sort === col.sort;
  const Icon = !active ? ArrowUpDown : values.dir === "asc" ? ArrowUp : ArrowDown;
  return (
    <button type="button" onClick={() => set({ sort: col.sort!, dir: active && values.dir === "desc" ? "asc" : "desc" })} className={cn("inline-flex items-center gap-1 font-semibold uppercase tracking-wide hover:text-navy", active && "text-navy")}>
      {col.label} <Icon className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

function GridState_({ api: g, empty, children, skeleton }: { api: AdminGridApi; empty: string; children: ReactNode; skeleton: ReactNode }) {
  const { t } = useTranslation();
  const { grid } = g;
  if (!grid.loaded) return <>{skeleton}</>;
  if (grid.error && !grid.rows.length) return <FormError error={translateApiError(t, grid.error)} />;
  if (!grid.rows.length)
    return (
      <div className="rounded-3xl bg-white p-8 text-center ring-1 ring-border">
        <p className="text-slate-600">{g.filtered ? t("admin.grid.noMatches") : empty}</p>
        {g.filtered ? (
          <button type="button" onClick={g.clearFilters} className="mt-3 text-sm font-semibold text-navy underline">
            {t("admin.grid.clear")}
          </button>
        ) : null}
      </div>
    );
  return (
    <div className={cn("transition-opacity", grid.loading && "pointer-events-none opacity-50")} aria-busy={grid.loading}>
      {grid.error ? <FormError error={translateApiError(t, grid.error)} /> : null}
      {children}
    </div>
  );
}

export function GridTable<T extends { id: number | string }>({ api: g, columns, empty, rowHref }: { api: AdminGridApi; columns: GridColumn<T>[]; empty: string; rowHref?: (row: T) => string }) {
  const navigate = useNavigate();
  const skeleton = (
    <SkeletonRegion className="overflow-hidden rounded-3xl bg-white ring-1 ring-border">
      {Array.from({ length: 6 }, (_, r) => (
        <div key={r} className="grid gap-3 border-b border-border p-4 last:border-0 md:grid-cols-[repeat(var(--cols),minmax(0,1fr))]" style={{ ["--cols" as string]: Math.min(columns.length, 6) }}>
          {columns.slice(0, 6).map((c, i) => (
            <Sk key={c.key} className={cn("h-4", (r + i) % 3 === 0 ? "w-3/4" : (r + i) % 3 === 1 ? "w-1/2" : "w-2/3")} />
          ))}
        </div>
      ))}
    </SkeletonRegion>
  );
  return (
    <GridState_ api={g} empty={empty} skeleton={skeleton}>
      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              {columns.map((c) => (
                <th key={c.key} className={c.className} aria-sort={c.sort && g.values.sort === c.sort ? (g.values.dir === "asc" ? "ascending" : "descending") : undefined} scope="col">
                  <SortHeader col={c} api={g} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(g.grid.rows as T[]).map((row) => (
              <tr key={row.id} className={rowHref ? "is-clickable" : undefined} onClick={rowHref ? (e) => !(e.target as HTMLElement).closest("a,button,select,input") && navigate(rowHref(row)) : undefined}>
                {columns.map((c) => (
                  <td key={c.key} data-label={c.label} className={cn(c.className, c.primary && "is-primary")}>
                    {c.primary && rowHref ? (
                      <Link to={rowHref(row)} className="font-semibold text-navy-950 hover:text-pink-ink">
                        {c.render(row)}
                      </Link>
                    ) : (
                      c.render(row)
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <GridPager api={g} />
    </GridState_>
  );
}

export function GridCards<T extends { id: number | string }>({ api: g, empty, render, rows = 4 }: { api: AdminGridApi; empty: string; render: (row: T) => ReactNode; rows?: number }) {
  return (
    <GridState_ api={g} empty={empty} skeleton={<ListSkeleton rows={rows} actions={2} />}>
      <ul className="space-y-3">
        {(g.grid.rows as T[]).map((row) => (
          <li key={row.id} className="min-w-0 rounded-3xl bg-white p-5 ring-1 ring-border">
            {render(row)}
          </li>
        ))}
      </ul>
      <GridPager api={g} />
    </GridState_>
  );
}

export function GridPager({ api: { grid, values, set } }: { api: AdminGridApi }) {
  const { t } = useTranslation();
  const pages = Math.max(1, Math.ceil(grid.total / grid.pageSize));
  if (grid.total <= PAGE_SIZES[0]) return null;
  const from = (grid.page - 1) * grid.pageSize + 1;
  const to = Math.min(grid.page * grid.pageSize, grid.total);
  return (
    <nav className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm" aria-label={t("admin.grid.pages")}>
      <span className="text-slate-500">{t("admin.grid.range", { from, to, total: grid.total })}</span>
      <span className="flex items-center gap-2">
        <select aria-label={t("admin.grid.pageSize")} value={values.pageSize} onChange={(e) => set({ pageSize: Number(e.target.value) })} className={cn(inputClass, "w-auto py-2 text-sm")}>
          {PAGE_SIZES.map((n) => (
            <option key={n} value={n}>
              {t("admin.grid.perPage", { count: n })}
            </option>
          ))}
        </select>
        <button type="button" disabled={grid.page <= 1 || grid.loading} onClick={() => set({ page: grid.page - 1 })} aria-label={t("admin.grid.prev")} className="grid h-10 w-10 place-items-center rounded-full bg-white ring-1 ring-border transition hover:ring-pink disabled:opacity-40">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="min-w-16 text-center font-semibold text-navy-950">
          {grid.page} / {pages}
        </span>
        <button type="button" disabled={grid.page >= pages || grid.loading} onClick={() => set({ page: grid.page + 1 })} aria-label={t("admin.grid.next")} className="grid h-10 w-10 place-items-center rounded-full bg-white ring-1 ring-border transition hover:ring-pink disabled:opacity-40">
          <ChevronRight className="h-4 w-4" />
        </button>
      </span>
    </nav>
  );
}
