import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import type { Testimonial } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { deleteTestimonial, saveTestimonial } from "@/store/slices/adminSlice";
import { GridCards, GridToolbar, useAdminGrid } from "@/components/admin/AdminGrid";

type Draft = Omit<Testimonial, "id">;
const EMPTY: Draft = { first_name: "", city: "", quote: "", photo_url: "", permission_confirmed: false, published: false, sort_order: 0 };

export default function Testimonios() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const { saving, error } = useAppSelector((s) => s.admin);
  const g = useAdminGrid("testimonials", "/admin/testimonials", { filters: ["published", "permission"] });
  const [editing, setEditing] = useState<{ id: number | null; d: Draft } | null>(null);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setEditing((e) => (e ? { ...e, d: { ...e.d, [k]: v } } : e));
  return (
    <PortalPage
      title={t("admin.nav.testimonials")}
      actions={
        <button type="button" className={btnSmall} onClick={() => setEditing({ id: null, d: EMPTY })}>
          <Plus className="h-4 w-4" /> {t("admin.testimonials.new")}
        </button>
      }
    >
      {editing ? (
        <div className="mb-5 grid gap-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:grid-cols-2 sm:p-6">
          <Field label={t("admin.testimonials.firstName")}>
            <input value={editing.d.first_name} onChange={(e) => set("first_name", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.testimonials.city")} optional>
            <input value={editing.d.city ?? ""} onChange={(e) => set("city", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.testimonials.quote")} className="sm:col-span-2">
            <textarea rows={4} maxLength={1000} value={editing.d.quote} onChange={(e) => set("quote", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.testimonials.photo")} optional>
            <input value={editing.d.photo_url ?? ""} onChange={(e) => set("photo_url", e.target.value)} className={inputClass} />
          </Field>
          <Field label={t("admin.testimonials.order")}>
            <input type="number" value={editing.d.sort_order} onChange={(e) => set("sort_order", Number(e.target.value))} className={inputClass} />
          </Field>
          <label className="flex items-center gap-3 text-sm font-medium text-navy-950 sm:col-span-2">
            <input type="checkbox" className="h-5 w-5" checked={editing.d.permission_confirmed} onChange={(e) => set("permission_confirmed", e.target.checked)} />
            {t("admin.testimonials.permission")}
          </label>
          <label className="flex items-center gap-3 text-sm font-medium text-navy-950 sm:col-span-2">
            <input type="checkbox" className="h-5 w-5" checked={editing.d.published} onChange={(e) => set("published", e.target.checked)} />
            {t("admin.testimonials.published")}
          </label>
          <div className="sm:col-span-2">
            <FormError error={error} />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button
              type="button"
              className={btnPrimary}
              disabled={saving}
              onClick={async () => {
                const r = await dispatch(saveTestimonial({ id: editing.id, body: { ...editing.d, city: editing.d.city || null, photo_url: editing.d.photo_url || null } }));
                if (saveTestimonial.fulfilled.match(r)) {
                  setEditing(null);
                  void g.reload();
                }
              }}
            >
              {saving ? <Spinner /> : null} {t("common.save")}
            </button>
            <button type="button" className={btnSmall} onClick={() => setEditing(null)}>
              {t("common.cancel")}
            </button>
          </div>
        </div>
      ) : null}
      <GridToolbar
        api={g}
        searchPlaceholder={t("admin.testimonials.search")}
        filters={[
          { key: "published", label: t("admin.testimonials.visibility"), options: [{ value: "yes", label: t("admin.testimonials.published") }, { value: "no", label: t("admin.testimonials.hidden") }] },
          { key: "permission", label: t("admin.testimonials.permissionShort"), options: [{ value: "yes", label: t("admin.testimonials.permissionYes") }, { value: "no", label: t("admin.testimonials.permissionNo") }] },
        ]}
        sortOptions={[
          { value: "order:asc", label: t("admin.testimonials.byOrder") },
          { value: "name:asc", label: t("admin.testimonials.byName") },
        ]}
      />
      <GridCards<Testimonial>
        api={g}
        empty={t("admin.testimonials.empty")}
        rows={3}
        render={(x) => (
          <>
            <p className="text-sm text-navy-950">“{x.quote}”</p>
            <p className="mt-2 text-sm font-semibold text-navy-950">
              {x.first_name}
              {x.city ? `, ${x.city}` : ""}
            </p>
            <p className="text-xs text-slate-500">
              {x.published ? t("admin.testimonials.published") : t("admin.testimonials.hidden")}
              {!x.permission_confirmed ? ` · ${t("admin.testimonials.permissionNo")}` : ""}
            </p>
            <div className="mt-3 flex gap-2">
              <button type="button" className={btnSmall} onClick={() => setEditing({ id: x.id, d: { ...x } })}>
                {t("common.edit")}
              </button>
              <button
                type="button"
                className={btnSmall}
                onClick={async () => {
                  if (!window.confirm(t("common.confirmDelete"))) return;
                  await dispatch(deleteTestimonial(x.id));
                  void g.reload();
                }}
              >
                {t("common.delete")}
              </button>
            </div>
          </>
        )}
      />
    </PortalPage>
  );
}
