import { useTranslation } from "react-i18next";
import PageMeta from "@/components/PageMeta";
import { PageHero } from "@/components/site/primitives";
import CheckoutWizard from "@/components/wizard/CheckoutWizard";

export default function Agendar() {
  const { t } = useTranslation();
  return (
    <>
      <PageMeta path="/agendar" />
      <PageHero eyebrow={t("nav.booking")} title={t("checkout.bookingTitle")} subtitle={t("checkout.bookingSubtitle")} />
      <section className="px-4 pb-24 sm:px-6">
        <CheckoutWizard kind="service" />
      </section>
    </>
  );
}
