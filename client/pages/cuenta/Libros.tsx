import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen } from "lucide-react";
import type { MyEbook } from "@shared/api";
import { PortalPage } from "@/components/portal/PortalShell";
import { FormError } from "@/components/site/primitives";
import { Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { api, formatAxiosError } from "@/lib/api";
import { formatShortDate } from "@/lib/format";

/** "Mis libros": every digital book this account can read online. */
export default function CuentaLibros() {
  const { t } = useTranslation();
  const [books, setBooks] = useState<MyEbook[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api
      .get<{ ebooks: MyEbook[] }>("/account/ebooks")
      .then((r) => setBooks(r.data.ebooks))
      .catch((e) => setError(formatAxiosError(e)));
  }, []);
  return (
    <PortalPage title={t("account.nav.books")} lead={t("account.books.lead")}>
      <FormError error={error} />
      {!books && !error ? (
        <SkeletonRegion className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1].map((i) => <Sk key={i} className="h-72 rounded-3xl" />)}
        </SkeletonRegion>
      ) : books && !books.length ? (
        <div className="rounded-3xl bg-white p-8 text-center ring-1 ring-border">
          <BookOpen className="mx-auto h-8 w-8 text-pink" aria-hidden />
          <p className="mt-3 text-slate-600">{t("account.books.empty")}</p>
          <Link to="/libro" className="mt-4 inline-block font-semibold text-navy underline">
            {t("account.books.shop")}
          </Link>
        </div>
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {books?.map((b) => (
            <li key={b.slug}>
              <Link to={`/cuenta/libros/${b.slug}`} className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white ring-1 ring-border transition hover:ring-pink">
                {b.cover_url ? <img src={b.cover_url} alt="" className="aspect-[3/4] w-full bg-secondary object-cover" /> : <div aria-hidden className="grid aspect-[3/4] place-items-center bg-gradient-to-br from-navy to-pink"><BookOpen className="h-12 w-12 text-white/80" /></div>}
                <div className="flex flex-1 flex-col p-4">
                  <p className="font-display text-lg font-semibold text-navy-950 group-hover:text-pink-ink">{b.title}</p>
                  {b.subtitle ? <p className="text-sm text-slate-500">{b.subtitle}</p> : null}
                  {b.pages ? (
                    <div className="mt-3">
                      <div className="h-1.5 overflow-hidden rounded-full bg-secondary" aria-hidden><div className="h-full bg-pink" style={{ width: `${Math.min(100, (b.last_page / b.pages) * 100)}%` }} /></div>
                      <p className="mt-1 text-xs text-slate-500">{t("account.books.progress", { page: b.last_page, total: b.pages })}{b.last_read_at ? ` · ${formatShortDate(b.last_read_at)}` : ""}</p>
                    </div>
                  ) : null}
                  <span className="mt-auto pt-4 text-sm font-semibold text-navy">{b.last_read_at ? t("account.books.continue") : t("account.books.start")} →</span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </PortalPage>
  );
}
