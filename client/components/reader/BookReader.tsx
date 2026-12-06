import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ChevronLeft, ChevronRight, Download, Loader2, Maximize, Minimize, ZoomIn, ZoomOut } from "lucide-react";
import { cn } from "@/lib/cn";
import { downloadRanged, openRangedPdf, type PdfDoc } from "@/lib/pdfRange";

/**
 * Online book reader (pdf.js). Pages are drawn on a canvas (no text layer: nothing to select or copy),
 * the file arrives in small ranges, the reader's name is stamped faintly on every page, right-click and
 * printing are blocked. Arrow keys / swipe turn pages; progress is reported for "keep reading".
 */
export function BookReader({
  title,
  dataUrl,
  bytes,
  chunk,
  watermark,
  initialPage,
  allowDownload,
  backHref,
  fileName,
  onPage,
}: {
  title: string;
  dataUrl: string;
  bytes: number;
  chunk: number;
  watermark: string;
  initialPage: number;
  allowDownload: boolean;
  backHref: string;
  fileName: string;
  onPage?: (page: number) => void;
}) {
  const { t } = useTranslation();
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(Math.max(1, initialPage));
  const [zoom, setZoom] = useState(1);
  const [rendering, setRendering] = useState(false);
  const [full, setFull] = useState(false);
  const [dl, setDl] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState(String(Math.max(1, initialPage)));
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const total = doc?.numPages ?? 0;

  useEffect(() => {
    let live = true;
    let opened: PdfDoc | null = null;
    openRangedPdf(dataUrl, bytes, chunk)
      .then((d) => {
        opened = d;
        if (!live) return void d.loadingTask.destroy();
        setDoc(d);
        setPage((p) => Math.min(p, d.numPages));
      })
      .catch((e: Error) => live && setError(e.message || "errors.readerLoad"));
    return () => {
      live = false;
      void opened?.loadingTask.destroy();
    };
  }, [dataUrl, bytes, chunk]);

  // Draw the current page to fit the width (sharp on retina), at the chosen zoom.
  useEffect(() => {
    if (!doc || !canvasRef.current || !boxRef.current) return;
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    setRendering(true);
    void (async () => {
      const p = await doc.getPage(page);
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const width = Math.min(boxRef.current!.clientWidth, 900) * zoom;
      const viewport = p.getViewport({ scale: width / base.width });
      const ratio = window.devicePixelRatio || 1;
      const canvas = canvasRef.current!;
      canvas.width = Math.floor(viewport.width * ratio);
      canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = `${Math.floor(viewport.width)}px`;
      canvas.style.height = `${Math.floor(viewport.height)}px`;
      task = p.render({ canvas, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      await task.promise.catch(() => undefined);
      if (!cancelled) setRendering(false);
      // Warm the next page's bytes.
      if (page < doc.numPages) void doc.getPage(page + 1).catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, page, zoom, full]);

  useEffect(() => {
    setPageInput(String(page));
    if (!doc) return;
    const id = window.setTimeout(() => onPage?.(page), 1200);
    return () => window.clearTimeout(id);
  }, [page, doc, onPage]);

  const go = useCallback((n: number) => setPage((p) => Math.min(Math.max(1, n), total || p)), [total]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "ArrowRight" || e.key === "PageDown") go(page + 1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(page - 1);
      // Block print / save shortcuts while reading.
      if ((e.metaKey || e.ctrlKey) && ["p", "s"].includes(e.key.toLowerCase())) e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [go, page]);
  useEffect(() => {
    const on = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);

  async function download() {
    setDl(0);
    try {
      const blob = await downloadRanged(dataUrl, bytes, chunk, setDl);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setDl(null);
    }
  }

  const btn = "grid h-10 w-10 place-items-center rounded-full text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-30";
  return (
    <div ref={rootRef} className="reader-root flex min-h-[calc(100dvh-8rem)] flex-col overflow-hidden rounded-3xl bg-navy-950 text-white">
      <div className="flex flex-wrap items-center gap-1 border-b border-white/10 px-2 py-2 sm:px-3">
        <Link to={backHref} className={btn} aria-label={t("reader.back")}>
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate px-1 font-display text-base font-semibold sm:text-lg">{title}</h1>
        {allowDownload ? (
          <button type="button" className={cn(btn, "w-auto gap-1.5 px-3 text-sm")} onClick={download} disabled={dl != null || !doc}>
            {dl != null ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            <span className="hidden sm:inline">{dl != null ? `${Math.round(dl * 100)}%` : t("reader.download")}</span>
          </button>
        ) : null}
        <button type="button" className={btn} onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.2).toFixed(1)))} aria-label={t("reader.zoomOut")}>
          <ZoomOut className="h-5 w-5" />
        </button>
        <button type="button" className={btn} onClick={() => setZoom((z) => Math.min(2.4, +(z + 0.2).toFixed(1)))} aria-label={t("reader.zoomIn")}>
          <ZoomIn className="h-5 w-5" />
        </button>
        <button type="button" className={cn(btn, "hidden sm:grid")} onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void rootRef.current?.requestFullscreen?.())} aria-label={full ? t("reader.exitFull") : t("reader.full")}>
          {full ? <Minimize className="h-5 w-5" /> : <Maximize className="h-5 w-5" />}
        </button>
      </div>

      <div
        ref={boxRef}
        className="relative flex flex-1 select-none items-start justify-center overflow-auto bg-[#2a2550] p-3 sm:p-6"
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onTouchStart={(e) => (touch.current = e.touches[0]?.clientX ?? null)}
        onTouchEnd={(e) => {
          const x0 = touch.current;
          const x1 = e.changedTouches[0]?.clientX;
          touch.current = null;
          if (x0 == null || x1 == null || zoom > 1) return;
          if (x1 - x0 < -60) go(page + 1);
          if (x1 - x0 > 60) go(page - 1);
        }}
      >
        {error ? (
          <p role="alert" className="mt-16 max-w-md rounded-2xl bg-white/10 p-5 text-center text-sm">
            {t(error)}
          </p>
        ) : !doc ? (
          <div className="mt-24 flex flex-col items-center gap-3 text-white/70" role="status">
            <Loader2 className="h-8 w-8 animate-spin" />
            {t("reader.loading")}
          </div>
        ) : null}
        <div className={cn("relative bg-white shadow-2xl", !doc && "hidden")}>
          <canvas ref={canvasRef} aria-label={t("reader.pageLabel", { page, total })} role="img" />
          {/* Personal license stamp (deterrent: every page shows who it belongs to). */}
          <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
            <div className="absolute inset-[-50%] flex rotate-[-30deg] flex-wrap content-center justify-center gap-x-24 gap-y-28 opacity-[0.07]">
              {Array.from({ length: 24 }, (_, i) => (
                <span key={i} className="whitespace-nowrap text-sm font-semibold text-navy-950">
                  {watermark}
                </span>
              ))}
            </div>
            <span className="absolute inset-x-0 bottom-1 text-center text-[10px] text-slate-500/80">{t("reader.license", { who: watermark })}</span>
          </div>
          {rendering ? <Loader2 className="absolute right-3 top-3 h-5 w-5 animate-spin text-navy/50" aria-hidden /> : null}
        </div>
      </div>

      <div className="flex items-center justify-center gap-2 border-t border-white/10 px-3 py-2">
        <button type="button" className={btn} onClick={() => go(page - 1)} disabled={page <= 1} aria-label={t("reader.prev")}>
          <ChevronLeft className="h-6 w-6" />
        </button>
        <form
          className="flex items-center gap-2 text-sm text-white/80"
          onSubmit={(e) => {
            e.preventDefault();
            const n = Number(pageInput);
            if (Number.isFinite(n)) go(n);
          }}
        >
          <input value={pageInput} onChange={(e) => setPageInput(e.target.value.replace(/\D/g, ""))} inputMode="numeric" aria-label={t("reader.goTo")} className="h-9 w-14 rounded-lg bg-white/10 text-center text-white outline-none focus:ring-2 focus:ring-pink" />
          <span>{t("reader.of", { total: total || "…" })}</span>
        </form>
        <button type="button" className={btn} onClick={() => go(page + 1)} disabled={!total || page >= total} aria-label={t("reader.next")}>
          <ChevronRight className="h-6 w-6" />
        </button>
      </div>
      {total ? <div className="h-1 bg-white/10" aria-hidden><div className="h-full bg-pink transition-all" style={{ width: `${(page / total) * 100}%` }} /></div> : null}
    </div>
  );
}
