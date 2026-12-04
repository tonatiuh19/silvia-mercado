import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { PageHero } from "@/components/site/primitives";
import CheckoutWizard from "@/components/wizard/CheckoutWizard";

export default function LibroComprar() {
  const { t } = useTranslation();
  return (
    <>
      <PageMeta title={t("meta.bookCheckout.title")} description={t("meta.bookCheckout.description")} noIndex />
      <PageHero eyebrow={t("nav.book")} title={t("checkout.bookTitle")} subtitle={t("checkout.bookSubtitle")} />
      <section className="px-4 pb-24 sm:px-6">
        <CheckoutWizard kind="book" />
      </section>
    </>
  );
}
