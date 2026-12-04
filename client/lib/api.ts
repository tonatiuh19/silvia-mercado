import axios from "axios";

export const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
});

// The site was locked (COMING_SOON) or a preview cookie expired mid-visit: reload so the teaser shows.
api.interceptors.response.use(undefined, (error) => {
  if (axios.isAxiosError(error) && error.response?.status === 503 && (error.response.data as { error?: string } | undefined)?.error === "errors.comingSoon" && typeof window !== "undefined") {
    window.location.reload();
  }
  return Promise.reject(error);
});

/** Prefer i18n keys from the API (`validation.*`, `errors.*`); fall back to a generic key. */
export function formatAxiosError(error: unknown, fallbackKey = "errors.submitFailed"): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data as { error?: string } | undefined;
    if (data?.error) return data.error;
    if (!error.response) return "errors.network";
    return fallbackKey;
  }
  return fallbackKey;
}

/** Translate API error keys; leave plain text untouched. */
export function translateApiError(t: (key: string) => string, error: string | null | undefined): string {
  if (!error) return "";
  if (/^[a-z][a-zA-Z0-9_.]*$/.test(error)) return t(error);
  return error;
}
