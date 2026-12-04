import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { PageHero } from "@/components/site/primitives";
import { useList } from "@/hooks/useList";

const PATHS = { privacy: "/aviso-de-privacidad", terms: "/terminos", refunds: "/reembolsos" } as const;

function LegalPage({ k }: { k: "privacy" | "terms" | "refunds" }) {
  const { t } = useTranslation();
  const sections = useList<{ heading: string; body: string }>(`legal.${k}.sections`);
  return (
    <>
      <PageMeta path={PATHS[k]} />
      <PageHero eyebrow={t("legal.eyebrow")} title={t(`legal.${k}.title`)} />
      <section className="px-4 pb-24 sm:px-6">
        <div className="mx-auto max-w-3xl space-y-8">
          <p className="rounded-2xl border border-pink/40 bg-pink-tint p-4 text-sm text-navy-950">{t("legal.draftNotice")}</p>
          {sections.map((s) => (
            <div key={s.heading}>
              <h2 className="font-display text-2xl font-semibold text-navy-950">{s.heading}</h2>
              <p className="mt-2 leading-relaxed text-slate-700">{s.body}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

export const PrivacyPage = () => <LegalPage k="privacy" />;
export const TermsPage = () => <LegalPage k="terms" />;
export const RefundsPage = () => <LegalPage k="refunds" />;
