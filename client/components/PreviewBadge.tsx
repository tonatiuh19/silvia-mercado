import { useEffect, useState } from "react";
import { Eye, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api } from "@/lib/api";

/** Shown only to people browsing the locked site with the preview cookie (COMING_SOON=true). */
export default function PreviewBadge() {
  const { t } = useTranslation();
  const [unlocked, setUnlocked] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .get("/coming-soon/status")
      .then((r) => alive && setUnlocked(Boolean(r.data?.unlocked)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  if (!unlocked) return null;

  async function lock() {
    await api.post("/coming-soon/lock", {}).catch(() => undefined);
    window.location.reload();
  }
  return (
    <div role="status" className="fixed bottom-[calc(env(safe-area-inset-bottom)+5.25rem)] left-3 z-[60] flex items-center gap-2 whitespace-nowrap rounded-full lg:bottom-4 lg:left-4 border border-pink/40 bg-navy-950/90 py-1.5 pl-3 pr-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur">
      <Eye className="h-4 w-4 text-pink" aria-hidden />
      {t("comingSoon.preview.badge")}
      <button type="button" onClick={lock} className="inline-flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 hover:bg-white/20">
        <Lock className="h-3.5 w-3.5" aria-hidden /> {t("comingSoon.preview.lock")}
      </button>
    </div>
  );
}
