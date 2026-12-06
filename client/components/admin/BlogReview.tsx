import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, CircleAlert, Copy, ExternalLink, Laptop, Loader2, Smartphone, Tablet, X } from "lucide-react";
import type { BlogPostInput, BlogPreviewLink } from "@shared/api";
import { FormError, Spinner, btnPrimary, btnSmall } from "@/components/site/primitives";
import { api, formatAxiosError } from "@/lib/api";
import { publishChecklist, type ChecklistInput } from "@/lib/blogChecklist";
import { cn } from "@/lib/cn";
import { formatWhen } from "@/lib/format";
import { SITE_URL } from "@/seo/pages";

const DEVICES = { phone: { w: 390, h: 800, icon: Smartphone }, tablet: { w: 820, h: 1080, icon: Tablet }, desktop: { w: 1280, h: 860, icon: Laptop } } as const;
type Device = keyof typeof DEVICES;

/**
 * Review before publishing: the real article page (private signed link, same template readers get) at
 * phone / tablet / desktop size, Google + share previews, the pre-publish checklist (warns, never blocks)
 * and a link to share the preview before it goes live.
 */
export function BlogReview({
  open,
  onClose,
  input,
  postId,
  check,
  slug,
  image,
  confirm,
}: {
  open: boolean;
  onClose: () => void;
  input: BlogPostInput;
  postId: number | null;
  check: Omit<ChecklistInput, "brokenLinks">;
  slug: string;
  image: string | null;
  confirm?: { label: string; busy: boolean; onConfirm: () => void; error?: string | null };
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const [link, setLink] = useState<BlogPreviewLink | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [device, setDevice] = useState<Device>(() => (typeof window !== "undefined" && window.innerWidth < 768 ? "phone" : "desktop"));
  const [copied, setCopied] = useState(false);
  const [frameW, setFrameW] = useState(0);
  const frameBox = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    setLink(null);
    api
      .post<BlogPreviewLink>("/admin/blog/preview", { ...input, post_id: postId ?? undefined })
      .then((r) => {
        if (!live) return;
        setLink(r.data);
        setVersion(Date.now());
      })
      .catch((e) => live && setError(formatAxiosError(e)));
    return () => {
      live = false;
    };
    // The preview is a snapshot of the moment the dialog opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useLayoutEffect(() => {
    if (!open || !frameBox.current) return;
    const el = frameBox.current;
    const measure = () => setFrameW(el.clientWidth);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open]);

  if (!open) return null;
  const dev = DEVICES[device];
  const scale = frameW ? Math.min(1, (frameW - 16) / dev.w) : 1;
  const checks = publishChecklist({ ...check, brokenLinks: link?.broken_links ?? [] });
  const pending = checks.filter((c) => !c.ok).length;
  const shareUrl = link ? `${SITE_URL}${link.url}` : "";
  const title = (input.seo_title || input.title || t("admin.blog.titlePlaceholder")).slice(0, 60);
  const desc = (input.seo_description || input.excerpt || t("seo.descriptionMissing")).slice(0, 160);

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-secondary" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="flex flex-wrap items-center gap-2 border-b border-border bg-white px-3 py-2 sm:px-5">
        <h2 id={titleId} className="mr-auto font-display text-lg font-semibold text-navy-950">
          {t("admin.review.title")}
        </h2>
        <div className="flex rounded-full bg-secondary p-1" role="radiogroup" aria-label={t("admin.review.device")}>
          {(Object.keys(DEVICES) as Device[]).map((k) => {
            const I = DEVICES[k].icon;
            return (
              <button key={k} type="button" role="radio" aria-checked={device === k} aria-label={t(`admin.review.devices.${k}`)} title={t(`admin.review.devices.${k}`)} onClick={() => setDevice(k)} className={cn("grid h-9 w-10 place-items-center rounded-full transition", device === k ? "bg-white text-navy shadow" : "text-slate-500")}>
                <I className="h-4 w-4" />
              </button>
            );
          })}
        </div>
        {confirm ? (
          <button type="button" className={cn(btnPrimary, "min-h-10 px-5 py-2 text-sm")} disabled={confirm.busy} onClick={confirm.onConfirm}>
            {confirm.busy ? <Spinner /> : null} {confirm.label}
          </button>
        ) : null}
        <button type="button" onClick={onClose} aria-label={t("common.close")} className="grid h-10 w-10 place-items-center rounded-full text-slate-500 hover:bg-secondary hover:text-navy">
          <X className="h-5 w-5" />
        </button>
      </header>
      {confirm?.error ? (
        <div className="border-b border-border bg-white px-4 py-2">
          <FormError error={confirm.error} />
        </div>
      ) : null}
      <div className="grid min-h-0 flex-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_22rem] lg:overflow-hidden">
        <div ref={frameBox} className="min-w-0 p-2 sm:p-4 lg:overflow-y-auto">
          {error ? <FormError error={error} /> : null}
          {!link && !error ? (
            <div className="grid h-[60vh] place-items-center text-slate-500">
              <Loader2 className="h-6 w-6 animate-spin" aria-label={t("admin.review.loading")} />
            </div>
          ) : null}
          {link ? (
            <div className="mx-auto overflow-hidden rounded-[1.75rem] bg-white shadow-2xl ring-8 ring-navy-950/90" style={{ width: dev.w * scale, height: dev.h * scale }}>
              <iframe
                key={`${device}-${version}`}
                title={t("admin.review.frameTitle")}
                src={`${link.url}?v=${version}`}
                style={{ width: dev.w, height: dev.h, transform: `scale(${scale})`, transformOrigin: "0 0", border: 0 }}
              />
            </div>
          ) : null}
        </div>
        <aside className="min-w-0 space-y-5 border-t border-border bg-white p-4 lg:overflow-y-auto lg:border-l lg:border-t-0">
          <section>
            <h3 className="flex items-center justify-between text-sm font-semibold uppercase tracking-wider text-slate-500">
              {t("admin.review.checklist")}
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] normal-case tracking-normal", pending ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700")}>{pending ? t("admin.review.pending", { count: pending }) : t("admin.review.allGood")}</span>
            </h3>
            <ul className="mt-3 space-y-1.5 text-sm" aria-label={t("admin.review.checklist")}>
              {checks.map((c) => (
                <li key={c.key} className="flex items-start gap-2">
                  {c.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-label={t("seo.ok")} /> : <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-label={t("seo.todo")} />}
                  <span className={c.ok ? "text-slate-600" : "text-navy-950"}>{c.ok ? t(`admin.review.ok.${c.key}`) : t(`admin.review.checks.${c.key}`, c.params)}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-xs text-slate-500">{t("admin.review.checklistHint")}</p>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500">{t("seo.googlePreview")}</h3>
            <div className="rounded-2xl bg-white p-3 ring-1 ring-border">
              <p className="truncate text-xs text-slate-600">silviamercadofinanzas.com › blog › {slug}</p>
              <p className="mt-0.5 line-clamp-1 text-lg leading-snug text-[#1a0dab]">{title} · Silvia Mercado</p>
              <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{desc}</p>
            </div>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500">{t("seo.sharePreview")}</h3>
            <div className="overflow-hidden rounded-2xl bg-[#e7fed8] ring-1 ring-border">
              {image ? <img src={image} alt="" className="aspect-[1200/630] w-full object-cover" /> : <div className="grid aspect-[1200/630] place-items-center bg-navy text-sm text-white/70">{t("seo.noImage")}</div>}
              <div className="bg-white/70 p-3">
                <p className="line-clamp-1 text-sm font-semibold text-navy-950">{input.seo_title || input.title || "…"}</p>
                <p className="line-clamp-2 text-xs text-slate-600">{desc}</p>
                <p className="mt-1 text-[11px] uppercase text-slate-500">silviamercadofinanzas.com</p>
              </div>
            </div>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold uppercase tracking-wider text-slate-500">{t("admin.review.share")}</h3>
            {link ? (
              <>
                <div className="flex gap-2">
                  <input readOnly value={shareUrl} aria-label={t("admin.review.shareLink")} className="min-h-10 min-w-0 flex-1 rounded-xl border border-border bg-secondary px-3 text-xs text-slate-700" onFocus={(e) => e.target.select()} />
                  <button
                    type="button"
                    className={btnSmall}
                    onClick={() => {
                      void navigator.clipboard?.writeText(shareUrl).then(() => {
                        setCopied(true);
                        window.setTimeout(() => setCopied(false), 2000);
                      });
                    }}
                  >
                    {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />} {copied ? t("blog.copied") : t("admin.review.copy")}
                  </button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">{t("admin.review.shareHint", { when: formatWhen(link.expires_at) })}</p>
                <a href={link.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-navy hover:text-pink-ink">
                  <ExternalLink className="h-4 w-4" /> {t("admin.review.openTab")}
                </a>
              </>
            ) : (
              <p className="text-sm text-slate-500">{t("admin.review.loading")}</p>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
}
