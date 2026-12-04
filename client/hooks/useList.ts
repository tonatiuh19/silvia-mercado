import { useTranslation } from "react-i18next";

/** Array content from the locale file (t(key, { returnObjects: true })), typed. */
export function useList<T = string>(key: string): T[] {
  const { t } = useTranslation();
  const v = t(key, { returnObjects: true }) as unknown;
  return Array.isArray(v) ? (v as T[]) : [];
}
