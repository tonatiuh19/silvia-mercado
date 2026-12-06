import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import type { ReaderSession } from "@shared/api";
import PageMeta from "@/components/PageMeta";
import { BookReader } from "@/components/reader/BookReader";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { api, formatAxiosError } from "@/lib/api";

/** A book open in the online reader (only for accounts with access; counts as one of 3 devices). */
export default function CuentaLector() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const [s, setS] = useState<ReaderSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<ReaderSession>(`/account/ebooks/${encodeURIComponent(slug)}`)
      .then((r) => setS(r.data))
      .catch((e) => setError(formatAxiosError(e)));
  }, [slug]);
  const save = useCallback((page: number) => void api.put(`/account/ebooks/${encodeURIComponent(slug)}/progress`, { page }).catch(() => undefined), [slug]);
  if (error)
    return (
      <div className="mx-auto max-w-lg rounded-3xl bg-white p-8 text-center ring-1 ring-border">
        <PageMeta title={t("reader.title")} description="" noIndex />
        <p role="alert" className="font-display text-xl font-semibold text-navy-950">{t(error === "errors.deviceLimit" || error === "errors.noBookAccess" ? error : "errors.readerLoad")}</p>
        {error === "errors.deviceLimit" ? <p className="mt-2 text-sm text-slate-600">{t("reader.deviceHelp")}</p> : null}
        <Link to="/cuenta/libros" className="mt-5 inline-block font-semibold text-navy underline">{t("reader.back")}</Link>
      </div>
    );
  if (!s)
    return (
      <SkeletonRegion>
        <Sk className="h-[70vh] w-full rounded-3xl" />
      </SkeletonRegion>
    );
  return (
    <>
      <PageMeta title={`${s.title} · ${t("reader.title")}`} description="" noIndex />
      <BookReader title={s.title} dataUrl={`/api/account/ebooks/${encodeURIComponent(slug)}/data`} bytes={s.bytes} chunk={s.chunk} watermark={s.watermark} initialPage={s.last_page} allowDownload={s.allow_download} backHref="/cuenta/libros" fileName={`${s.slug}.pdf`} onPage={save} />
    </>
  );
}
