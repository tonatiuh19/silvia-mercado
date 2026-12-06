import axios from "axios";

export const api = axios.create({
  baseURL: "/api",
  headers: { "Content-Type": "application/json" },
  withCredentials: true,
});

// Writes must be JSON (the API's CSRF guard answers 415 otherwise). Axios drops Content-Type when a request
// has no body, which is every DELETE: send an empty JSON object so the header survives.
api.interceptors.request.use((config) => {
  const method = (config.method || "get").toLowerCase();
  if (["post", "put", "patch", "delete"].includes(method) && config.data === undefined) config.data = {};
  return config;
}, undefined, { synchronous: true });

const RELOAD_KEY = "sm_cs_reload";
/** At most one reload per minute: if the page itself isn't locked (misconfigured edge), never loop. */
function reloadOnce(): void {
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY) || 0);
    if (Date.now() - last < 60_000) return;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return; // no storage → no way to know if we already reloaded: don't risk a loop
  }
  window.location.reload();
}

// The site was locked (COMING_SOON) or a preview cookie expired mid-visit: reload once so the teaser shows.
api.interceptors.response.use(undefined, (error) => {
  if (axios.isAxiosError(error) && error.response?.status === 503 && (error.response.data as { error?: string } | undefined)?.error === "errors.comingSoon" && typeof window !== "undefined") {
    reloadOnce();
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
