import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Eye, FileUp, ImagePlus, Plus, RotateCcw, Smartphone, Users } from "lucide-react";
import type { Ebook, EbookInput, EbookReader, EbookUploadTicket } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { Modal } from "@/components/ui/Modal";
import { BookReader } from "@/components/reader/BookReader";
import { Field, FormError, Spinner, btnPrimary, btnSmall, inputClass } from "@/components/site/primitives";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { api, formatAxiosError } from "@/lib/api";
import { cn } from "@/lib/cn";
import { formatShortDate } from "@/lib/format";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { uploadMedia } from "@/store/slices/adminSlice";
import { fetchSite } from "@/store/slices/siteSlice";

const CHUNK = 1024 * 1024;
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`;

/** Uploads a PDF straight from the browser to private storage (big files never pass through the API). */
export async function uploadPdf(file: File, onProgress: (p: number) => void): Promise<string> {
  const ticket = (await api.post<EbookUploadTicket>("/admin/ebooks/upload-token", {})).data;
  if (ticket.mode === "blob") {
    const { put } = await import("@vercel/blob/client");
    await put(ticket.pathname, file, { access: ticket.access, token: ticket.token, contentType: "application/pdf", multipart: file.size > 8 * 1024 * 1024, onUploadProgress: (e) => onProgress(e.percentage / 100) });
  } else {
    await api.put(ticket.url, file, { headers: { "Content-Type": "application/pdf" }, onUploadProgress: (e) => onProgress(e.total ? e.loaded / e.total : 0) });
  }
  return ticket.pathname;
}

type Draft = { id?: number; title: string; slug: string; subtitle: string; cover_url: string; allow_download: boolean; active: boolean; product_ids: number[]; has_file: boolean; file_name: string | null; file_path: string | null; pages: number | null };
const fromBook = (b?: Ebook): Draft => ({ id: b?.id, title: b?.title ?? "", slug: b?.slug ?? "", subtitle: b?.subtitle ?? "", cover_url: b?.cover_url ?? "", allow_download: b?.allow_download ?? false, active: b?.active ?? true, product_ids: b?.product_ids ?? [], has_file: b?.has_file ?? false, file_name: null, file_path: null, pages: b?.pages ?? null });

/** Admin → "Libros digitales": books read online, which products unlock them, and who can read them. */
export default function AdminLibros() {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const products = useAppSelector((s) => s.site.data?.products);
  const [books, setBooks] = useState<Ebook[] | null>(null);
  const [storage, setStorage] = useState<"private" | "public" | "missing" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [readersOf, setReadersOf] = useState<Ebook | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => {
    api
      .get<{ ebooks: Ebook[]; storage: "private" | "public" | "missing" }>("/admin/ebooks")
      .then((r) => (setBooks(r.data.ebooks), setStorage(r.data.storage)))
      .catch((e) => setError(formatAxiosError(e)));
  }, []);
  useEffect(() => {
    load();
    if (!products) void dispatch(fetchSite());
  }, [load, products, dispatch]);
  const productName = (id: number) => products?.find((p) => p.id === id)?.name ?? `#${id}`;

  return (
    <PortalPage
      title={t("admin.nav.books")}
      lead={t("admin.books.lead")}
      actions={
        <button type="button" className={cn(btnPrimary, "min-h-11 px-5 py-2 text-sm")} onClick={() => setEdit(fromBook())}>
          <Plus className="h-4 w-4" /> {t("admin.books.new")}
        </button>
      }
    >
      <FormError error={error} />
      {storage === "public" || storage === "missing" ? (
        <p role="note" className="mb-4 rounded-2xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">{storage === "public" ? t("admin.books.storagePublic") : t("admin.books.storageMissing")}</p>
      ) : null}
      {notice ? <p role="status" className="mb-4 rounded-2xl bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</p> : null}
      {!books && !error ? (
        <SkeletonRegion className="grid gap-4 sm:grid-cols-2">{[0, 1].map((i) => <Sk key={i} className="h-48 rounded-3xl" />)}</SkeletonRegion>
      ) : books && !books.length ? (
        <div className="rounded-3xl bg-white p-8 text-center ring-1 ring-border">
          <BookOpen className="mx-auto h-8 w-8 text-pink" aria-hidden />
          <p className="mt-3 text-slate-600">{t("admin.books.empty")}</p>
        </div>
      ) : (
        <ul className="grid gap-4 lg:grid-cols-2">
          {books?.map((b) => (
            <li key={b.id} className="flex gap-4 rounded-3xl bg-white p-4 ring-1 ring-border">
              {b.cover_url ? <img src={b.cover_url} alt="" className="h-32 w-24 shrink-0 rounded-xl bg-secondary object-cover" /> : <div aria-hidden className="grid h-32 w-24 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-navy to-pink"><BookOpen className="h-8 w-8 text-white/80" /></div>}
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-lg font-semibold text-navy-950">{b.title}</span>
                  <span className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", b.active ? "bg-emerald-50 text-emerald-800" : "bg-secondary text-slate-500")}>{b.active ? t("admin.books.active") : t("admin.books.hidden")}</span>
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {b.has_file ? `${b.pages ? t("admin.books.pages", { count: b.pages }) + " · " : ""}${mb(b.bytes)}` : t("admin.books.noFile")} · {b.allow_download ? t("admin.books.downloadOn") : t("admin.books.downloadOff")}
                </p>
                <p className="mt-1 text-sm text-slate-600">{b.product_ids.length ? t("admin.books.unlockedBy", { list: b.product_ids.map(productName).join(", ") }) : t("admin.books.noProducts")}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" className={btnSmall} onClick={() => setEdit(fromBook(b))}>{t("common.edit")}</button>
                  <button type="button" className={btnSmall} onClick={() => setReadersOf(b)}>
                    <Users className="h-4 w-4" /> {t("admin.books.readers", { count: b.readers })}
                  </button>
                  {b.has_file ? (
                    <Link to={`/admin/libros/${b.id}/leer`} className={btnSmall}>
                      <Eye className="h-4 w-4" /> {t("admin.books.preview")}
                    </Link>
                  ) : null}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <BookDialog
        draft={edit}
        products={products ?? []}
        onClose={() => setEdit(null)}
        onSaved={(granted) => {
          setEdit(null);
          setNotice(granted ? t("admin.books.savedGranted", { count: granted }) : t("admin.books.saved"));
          load();
        }}
      />
      <ReadersDialog book={readersOf} onClose={() => (setReadersOf(null), load())} />
    </PortalPage>
  );
}

function BookDialog({ draft, products, onClose, onSaved }: { draft: Draft | null; products: Array<{ id: number; name: string; kind: string }>; onClose: () => void; onSaved: (granted: number) => void }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [d, setD] = useState<Draft>(fromBook());
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [coverBusy, setCoverBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (draft) (setD(draft), setError(null), setProgress(null));
  }, [draft]);
  const set = (patch: Partial<Draft>) => setD((x) => ({ ...x, ...patch }));

  async function pickPdf(file: File) {
    setError(null);
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return setError("validation.pdf");
    setProgress(0);
    try {
      const { countPages } = await import("@/lib/pdfRange");
      const [path, pages] = await Promise.all([uploadPdf(file, setProgress), countPages(file)]);
      set({ file_path: path, file_name: file.name, has_file: true, pages: pages ?? d.pages, title: d.title || file.name.replace(/\.pdf$/i, "").replace(/[_-]+/g, " ") });
    } catch (e) {
      setError(formatAxiosError(e, "errors.pdfUpload"));
    } finally {
      setProgress(null);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    const body: EbookInput = { title: d.title, slug: d.slug || undefined, subtitle: d.subtitle || null, cover_url: d.cover_url || null, allow_download: d.allow_download, active: d.active, product_ids: d.product_ids, pages: d.pages, ...(d.file_path ? { file_path: d.file_path } : {}) };
    try {
      const r = d.id ? await api.put<{ granted: number }>(`/admin/ebooks/${d.id}`, body) : await api.post<{ granted: number }>("/admin/ebooks", body);
      onSaved(r.data.granted);
    } catch (e) {
      setError(formatAxiosError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={Boolean(draft)}
      onClose={onClose}
      wide
      title={d.id ? t("admin.books.editTitle") : t("admin.books.new")}
      footer={
        <>
          <button type="button" className={btnSmall} onClick={onClose}>{t("common.cancel")}</button>
          <button type="button" className={cn(btnPrimary, "min-h-10 px-5 py-2 text-sm")} disabled={busy || progress != null || !d.title.trim()} onClick={save}>
            {busy ? <Spinner /> : null} {t("common.save")}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="rounded-2xl border-2 border-dashed border-border p-4">
          <label className="flex cursor-pointer flex-wrap items-center gap-3 text-sm">
            <FileUp className="h-6 w-6 text-navy" aria-hidden />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-navy-950">{d.file_name ?? (d.has_file ? t("admin.books.fileReady") : t("admin.books.pickPdf"))}</span>
              <span className="block text-xs text-slate-500">{d.has_file ? `${d.pages ? t("admin.books.pages", { count: d.pages }) + " · " : ""}${t("admin.books.replaceHint")}` : t("admin.books.pdfHint")}</span>
            </span>
            <input type="file" accept="application/pdf,.pdf" className="sr-only" aria-label={t("admin.books.pickPdf")} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pickPdf(f); }} />
          </label>
          {progress != null ? (
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-secondary" role="progressbar" aria-label={t("admin.books.uploading")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
              <div className="h-full bg-pink transition-all" style={{ width: `${Math.round(progress * 100)}%` }} />
            </div>
          ) : null}
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("admin.books.title")}><input value={d.title} maxLength={200} onChange={(e) => set({ title: e.target.value })} className={inputClass} /></Field>
          <Field label={t("admin.books.subtitle")} optional><input value={d.subtitle} maxLength={300} onChange={(e) => set({ subtitle: e.target.value })} className={inputClass} /></Field>
          <Field label={t("admin.books.slug")} hint={`/cuenta/libros/${d.slug || "…"}`}><input value={d.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} className={inputClass} /></Field>
          <div className="space-y-1.5 text-sm font-medium text-navy-950">
            <span className="block">{t("admin.books.cover")}</span>
            <label className={cn(btnSmall, "cursor-pointer")}>
              {coverBusy ? <Spinner className="h-4 w-4" /> : <ImagePlus className="h-4 w-4" />} {d.cover_url ? t("admin.books.coverChange") : t("admin.books.coverPick")}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                aria-label={t("admin.books.coverPick")}
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (!f) return;
                  setCoverBusy(true);
                  const r = await dispatch(uploadMedia({ blob: f, alt: d.title || "Portada" }));
                  setCoverBusy(false);
                  if (uploadMedia.fulfilled.match(r)) set({ cover_url: r.payload.src });
                  else setError((r.payload as string) || "errors.imageUpload");
                }}
              />
            </label>
            {d.cover_url ? <img src={d.cover_url} alt="" className="h-24 rounded-lg object-cover" /> : null}
          </div>
        </div>
        <fieldset>
          <legend className="text-sm font-semibold text-navy-950">{t("admin.books.unlock")}</legend>
          <p className="text-xs text-slate-500">{t("admin.books.unlockHint")}</p>
          <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
            {products.map((p) => (
              <label key={p.id} className="flex items-center gap-2 rounded-xl bg-secondary/60 px-3 py-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-pink" checked={d.product_ids.includes(p.id)} onChange={(e) => set({ product_ids: e.target.checked ? [...d.product_ids, p.id] : d.product_ids.filter((x) => x !== p.id) })} />
                {p.name}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-pink" checked={d.allow_download} onChange={(e) => set({ allow_download: e.target.checked })} />
          <span><span className="block font-semibold text-navy-950">{t("admin.books.allowDownload")}</span><span className="block text-slate-500">{t("admin.books.allowDownloadHint")}</span></span>
        </label>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 h-5 w-5 accent-pink" checked={d.active} onChange={(e) => set({ active: e.target.checked })} />
          <span><span className="block font-semibold text-navy-950">{t("admin.books.activeLabel")}</span><span className="block text-slate-500">{t("admin.books.activeHint")}</span></span>
        </label>
        <FormError error={error} />
      </div>
    </Modal>
  );
}

function ReadersDialog({ book, onClose }: { book: Ebook | null; onClose: () => void }) {
  const { t } = useTranslation();
  const [rows, setRows] = useState<EbookReader[] | null>(null);
  const [email, setEmail] = useState("");
  const [notify, setNotify] = useState(true);
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!book) return;
    setRows(null);
    setError(null);
    api.get<{ readers: EbookReader[] }>(`/admin/ebooks/${book.id}/readers`).then((r) => setRows(r.data.readers)).catch((e) => setError(formatAxiosError(e)));
  }, [book]);
  const act = async (path: string, body?: unknown) => {
    if (!book) return;
    setBusy(true);
    setError(null);
    try {
      setRows((await api.post<{ readers: EbookReader[] }>(`/admin/ebooks/${book.id}/readers${path}`, body)).data.readers);
      return true;
    } catch (e) {
      setError(formatAxiosError(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const shown = (rows ?? []).filter((r) => !q || `${r.email} ${r.name} ${r.order_number ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Modal open={Boolean(book)} onClose={onClose} wide title={t("admin.books.readersTitle", { title: book?.title ?? "" })}>
      <form
        className="flex flex-wrap items-end gap-2 rounded-2xl bg-secondary/60 p-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await act("", { email, notify })) setEmail("");
        }}
      >
        <Field label={t("admin.books.grantEmail")} className="min-w-0 flex-1">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="nombre@correo.com" />
        </Field>
        <label className="flex min-h-12 items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-pink" checked={notify} onChange={(e) => setNotify(e.target.checked)} /> {t("admin.books.notify")}</label>
        <button type="submit" className={cn(btnPrimary, "min-h-12 px-5 text-sm")} disabled={busy}>{t("admin.books.grant")}</button>
      </form>
      <FormError error={error} />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("admin.books.search")} aria-label={t("admin.books.search")} className={cn(inputClass, "mt-3 py-2")} />
      {!rows ? (
        <SkeletonRegion className="mt-3 space-y-2"><Sk className="h-14 w-full rounded-2xl" /><Sk className="h-14 w-full rounded-2xl" /></SkeletonRegion>
      ) : !shown.length ? (
        <p className="mt-4 text-sm text-slate-500">{t("admin.books.noReaders")}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {shown.map((r) => (
            <li key={r.access_id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm ring-1 ring-border", r.revoked && "bg-secondary/60 opacity-70")}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold text-navy-950">{r.name || r.email}</span>
                <span className="block truncate text-xs text-slate-500">
                  {r.email} · {r.source === "grant" ? t("admin.books.sourceGrant") : t("admin.books.sourcePurchase", { order: r.order_number ?? "—" })}
                  {r.last_read_at ? ` · ${t("admin.books.lastRead", { page: r.last_page, date: formatShortDate(r.last_read_at) })}` : ` · ${t("admin.books.neverRead")}`}
                </span>
              </span>
              <span className="inline-flex items-center gap-1 text-xs text-slate-500" title={t("admin.books.devices")}><Smartphone className="h-3.5 w-3.5" /> {r.devices}/3</span>
              {r.revoked ? <span className="rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-semibold text-destructive">{t("admin.books.revoked")}</span> : null}
              <span className="flex gap-1.5">
                {r.devices ? <button type="button" className={cn(btnSmall, "min-h-8 px-3 py-1 text-xs")} disabled={busy} onClick={() => act(`/${r.access_id}/reset-devices`)}><RotateCcw className="h-3.5 w-3.5" /> {t("admin.books.resetDevices")}</button> : null}
                {r.revoked ? (
                  <button type="button" className={cn(btnSmall, "min-h-8 px-3 py-1 text-xs")} disabled={busy} onClick={() => act(`/${r.access_id}/restore`)}>{t("admin.books.restore")}</button>
                ) : (
                  <button type="button" className={cn(btnSmall, "min-h-8 px-3 py-1 text-xs text-destructive")} disabled={busy} onClick={() => window.confirm(t("admin.books.revokeConfirm", { email: r.email })) && act(`/${r.access_id}/revoke`)}>{t("admin.books.revoke")}</button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

/** Admin preview of the uploaded book (same reader customers get; no device count). */
export function AdminLibroLector() {
  const { t } = useTranslation();
  const { id = "" } = useParams();
  const [b, setB] = useState<Ebook | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api.get<{ ebooks: Ebook[] }>("/admin/ebooks").then((r) => {
      const hit = r.data.ebooks.find((x) => String(x.id) === id);
      if (hit?.has_file) setB(hit);
      else setError("errors.notFound");
    }).catch((e) => setError(formatAxiosError(e)));
  }, [id]);
  if (error) return <FormError error={error} />;
  if (!b) return <SkeletonRegion><Sk className="h-[70vh] w-full rounded-3xl" /></SkeletonRegion>;
  return <BookReader title={`${b.title} · ${t("admin.books.preview")}`} dataUrl={`/api/admin/ebooks/${b.id}/data`} bytes={b.bytes} chunk={CHUNK} watermark={t("admin.books.previewStamp")} initialPage={1} allowDownload={false} backHref="/admin/libros" fileName={`${b.slug}.pdf`} />;
}
