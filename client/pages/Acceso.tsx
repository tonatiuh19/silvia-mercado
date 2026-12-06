import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { BookOpen, Loader2 } from "lucide-react";
import PageMeta from "@/components/PageMeta";
import { api, formatAxiosError } from "@/lib/api";

/**
 * Landing for one-use email links ("Leer mi libro"). Redeemed by this page (a POST), so email scanners
 * that open links don't burn them. Signs the reader in and opens the book.
 */
export default function Acceso() {
  const { t } = useTranslation();
  const { token = "" } = useParams();
  const [error, setError] = useState<string | null>(null);
  const once = useRef(false);
  useEffect(() => {
    if (once.current) return;
    once.current = true;
    api
      .post<{ redirect: string }>("/auth/link", { token })
      .then((r) => window.location.assign(r.data.redirect))
      .catch((e) => setError(formatAxiosError(e)));
  }, [token]);
  return (
    <section className="mx-auto max-w-md px-4 py-24 text-center">
      <PageMeta title={t("access.title")} description="" noIndex />
      <BookOpen className="mx-auto h-10 w-10 text-pink" aria-hidden />
      {error ? (
        <>
          <h1 className="mt-4 font-display text-2xl font-semibold text-navy-950">{t("access.expiredTitle")}</h1>
          <p className="mt-2 text-slate-600">{t("access.expiredText")}</p>
          <Link to="/entrar?next=/cuenta/libros" className="mt-6 inline-flex min-h-12 items-center rounded-full bg-navy px-7 font-semibold text-white">
            {t("access.signIn")}
          </Link>
        </>
      ) : (
        <p className="mt-4 inline-flex items-center gap-2 text-slate-600" role="status">
          <Loader2 className="h-5 w-5 animate-spin" /> {t("access.opening")}
        </p>
      )}
    </section>
  );
}
