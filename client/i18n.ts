import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import es from "./locales/es/translation.json";

/** Spanish (Mexico) only for now. English can be added later as locales/en with the same keys. */
void i18n.use(initReactI18next).init({
  resources: { es: { translation: es } },
  lng: "es",
  fallbackLng: "es",
  interpolation: { escapeValue: false },
  returnObjects: true,
});

export default i18n;
