import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Check, KeyRound, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { api, formatAxiosError, translateApiError } from "@/lib/api";
import { useIsStaticRender } from "@/lib/staticRender";
import { Spinner } from "@/components/site/primitives";

/** Taps on the monogram that reveal the preview password field, and how fast they must come. */
export const SECRET_TAPS = 5;
export const TAP_WINDOW_MS = 2500;

/** Brand monogram (same mark as the favicon). */
function Monogram() {
  return (
    <svg viewBox="0 0 64 64" className="h-full w-full" aria-hidden>
      <rect width="64" height="64" rx="16" fill="hsl(213 91% 25%)" />
      <text x="27" y="42" fontFamily="Fraunces, Georgia, serif" fontSize="28" fontWeight="700" fill="#fff" textAnchor="middle" letterSpacing="-1">
        SM
      </text>
      <circle cx="53" cy="49" r="4.5" fill="hsl(330 87% 65%)" />
    </svg>
  );
}

function SecretPanel({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ status: "idle" | "sending" | "ok"; error: string; shake: number }>({ status: "idle", error: "", shake: 0 });
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.focus(), []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) return setState((s) => ({ ...s, error: t("comingSoon.secret.required"), shake: s.shake + 1 }));
    setState((s) => ({ ...s, status: "sending", error: "" }));
    try {
      await api.post("/coming-soon/unlock", { password });
      setState((s) => ({ ...s, status: "ok" }));
      // The edge middleware now lets this browser through: load the real page at the same URL.
      window.setTimeout(() => window.location.replace(window.location.href), 700);
    } catch (err) {
      const key = formatAxiosError(err);
      setState((s) => ({ status: "idle", error: translateApiError(t, key === "errors.tooManyRequests" ? "comingSoon.secret.tooMany" : key), shake: s.shake + 1 }));
      setPassword("");
      inputRef.current?.focus();
    }
  }

  return (
    <motion.form
      onSubmit={submit}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      initial={{ opacity: 0, y: 16, height: 0 }}
      animate={{ opacity: 1, y: 0, height: "auto" }}
      exit={{ opacity: 0, y: 8, height: 0 }}
      className="absolute inset-x-4 bottom-10 mx-auto max-w-sm overflow-hidden"
      aria-label={t("comingSoon.secret.label")}
    >
      <motion.div animate={state.shake ? { x: [0, -10, 10, -6, 6, 0] } : undefined} transition={{ duration: 0.4 }} key={state.shake} className="rounded-3xl border border-pink/40 bg-navy-950/80 p-4 shadow-[0_0_60px_-10px] shadow-pink/40 backdrop-blur">
        {state.status === "ok" ? (
          <p role="status" className="flex items-center justify-center gap-2 py-2 font-semibold text-white">
            <Check className="h-5 w-5 text-pink" /> {t("comingSoon.secret.welcome")}
          </p>
        ) : (
          <>
            <label htmlFor="cs-secret" className="mb-2 flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-pink">
              <KeyRound className="h-4 w-4" /> {t("comingSoon.secret.label")}
            </label>
            <div className="flex gap-2">
              <input
                id="cs-secret"
                ref={inputRef}
                type="password"
                autoComplete="off"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                aria-invalid={Boolean(state.error)}
                aria-describedby={state.error ? "cs-secret-error" : undefined}
                placeholder="••••••••"
                className="min-h-12 flex-1 rounded-full border border-white/15 bg-white/10 px-5 text-base text-white placeholder:text-white/40 outline-none focus:border-pink focus:ring-2 focus:ring-pink/40"
              />
              <button type="submit" disabled={state.status === "sending"} aria-label={t("comingSoon.secret.submit")} className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-pink text-navy-950 transition hover:bg-pink-strong disabled:opacity-70">
                {state.status === "sending" ? <Spinner className="h-4 w-4" /> : <Lock className="h-5 w-5" />}
              </button>
            </div>
            {state.error ? (
              <p id="cs-secret-error" role="alert" className="mt-2 text-center text-sm text-pink">
                {state.error}
              </p>
            ) : null}
          </>
        )}
      </motion.div>
    </motion.form>
  );
}

/**
 * "Próximamente" teaser, shown for every URL while COMING_SOON=true (middleware.ts / api comingSoonGuard).
 * Purely aesthetic. Secret: tap the monogram SECRET_TAPS times quickly → password → signed preview cookie.
 */
export default function ComingSoon() {
  const { t } = useTranslation();
  const isStatic = useIsStaticRender();
  const reduce = useReducedMotion();
  const still = reduce || isStatic;
  const [taps, setTaps] = useState(0);
  const [ripples, setRipples] = useState<number[]>([]);
  const [open, setOpen] = useState(false);
  const lastTap = useRef(0);

  function tap() {
    const now = Date.now();
    const next = now - lastTap.current > TAP_WINDOW_MS ? 1 : taps + 1;
    lastTap.current = now;
    setRipples((r) => [...r.slice(-3), now]);
    if (next >= SECRET_TAPS) {
      setTaps(0);
      setOpen((o) => !o);
      navigator.vibrate?.(30);
    } else setTaps(next);
  }

  const word = t("comingSoon.title");
  const initial = isStatic ? false : undefined;

  return (
    <main className="relative isolate flex min-h-[100svh] flex-col items-center justify-center overflow-hidden bg-navy-950 px-4 text-center text-white">
      {/* Drifting brand glows + faint dot grid */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <motion.div className="absolute -left-32 -top-32 h-[28rem] w-[28rem] rounded-full bg-pink/25 blur-3xl" animate={still ? undefined : { x: [0, 90, 0], y: [0, 70, 0] }} transition={{ duration: 18, repeat: Infinity, ease: "easeInOut" }} />
        <motion.div className="absolute -bottom-40 -right-24 h-[32rem] w-[32rem] rounded-full bg-navy/60 blur-3xl" animate={still ? undefined : { x: [0, -80, 0], y: [0, -60, 0] }} transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }} />
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_0,hsl(213_64%_10%)_75%)]" />
        <div className="absolute inset-0 opacity-[0.15] [background-image:radial-gradient(white_1px,transparent_1px)] [background-size:28px_28px]" />
      </div>

      {/* Monogram: the secret door */}
      <button type="button" onClick={tap} aria-label="Silvia Mercado" className="relative h-20 w-20 rounded-[1.4rem] outline-none focus-visible:ring-2 focus-visible:ring-pink sm:h-24 sm:w-24" style={{ WebkitTapHighlightColor: "transparent" }}>
        {!still ? <motion.span aria-hidden className="pointer-events-none absolute -inset-3 rounded-[1.8rem] border border-pink/40" animate={{ scale: [1, 1.12, 1], opacity: [0.6, 0, 0.6] }} transition={{ duration: 3.2, repeat: Infinity, ease: "easeInOut" }} /> : null}
        <AnimatePresence>
          {ripples.map((id) => (
            <motion.span key={id} aria-hidden className="pointer-events-none absolute inset-0 rounded-[1.4rem] border-2 border-pink" initial={{ scale: 1, opacity: 0.8 }} animate={{ scale: 1.7, opacity: 0 }} transition={{ duration: 0.7 }} onAnimationComplete={() => setRipples((r) => r.filter((x) => x !== id))} />
          ))}
        </AnimatePresence>
        <motion.span className="block h-full w-full overflow-hidden rounded-[1.4rem] shadow-2xl shadow-pink/20" initial={initial ?? { scale: 0.6, opacity: 0, rotate: -8 }} animate={{ scale: 1 + taps * 0.03, opacity: 1, rotate: 0 }} whileTap={{ scale: 0.92 }} transition={{ type: "spring", stiffness: 260, damping: 18 }}>
          <Monogram />
        </motion.span>
      </button>

      <h1 className="mt-10 font-display text-5xl font-semibold leading-none sm:text-7xl md:text-8xl" aria-label={word}>
        {Array.from(word).map((ch, i) => (
          <motion.span
            key={i}
            aria-hidden
            className="inline-block bg-gradient-to-b from-white to-white/70 bg-clip-text text-transparent"
            initial={initial ?? { opacity: 0, y: 40, filter: "blur(8px)" }}
            animate={still ? { opacity: 1, y: 0, filter: "blur(0px)" } : { opacity: 1, y: [0, -6, 0], filter: "blur(0px)" }}
            transition={still ? undefined : { opacity: { delay: 0.4 + i * 0.06, duration: 0.6 }, filter: { delay: 0.4 + i * 0.06, duration: 0.6 }, y: { delay: 1.6 + i * 0.08, duration: 2.4, repeat: Infinity, repeatDelay: 1.2, ease: "easeInOut" } }}
          >
            {ch}
          </motion.span>
        ))}
      </h1>

      {/* Thin shimmer line */}
      <motion.div aria-hidden className="mt-6 h-px w-40 bg-gradient-to-r from-transparent via-pink to-transparent" initial={initial ?? { scaleX: 0, opacity: 0 }} animate={{ scaleX: 1, opacity: 1 }} transition={{ delay: 1.2, duration: 0.9, ease: [0.22, 1, 0.36, 1] }} />

      <motion.p className="mt-5 text-xs font-semibold uppercase tracking-[0.35em] text-white/60" initial={initial ?? { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 1.5 }}>
        Silvia Mercado
      </motion.p>

      <AnimatePresence initial={false}>{open ? <SecretPanel onClose={() => setOpen(false)} /> : null}</AnimatePresence>
    </main>
  );
}
