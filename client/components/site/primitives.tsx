import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";
import { motion } from "framer-motion";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";
import { useIsStaticRender } from "@/lib/staticRender";

export function Reveal({ children, className, delay = 0, as = "div" }: { children: ReactNode; className?: string; delay?: number; as?: "div" | "li" }) {
  const isStatic = useIsStaticRender();
  if (isStatic) {
    const Plain = as;
    return <Plain className={className}>{children}</Plain>;
  }
  const Comp = as === "li" ? motion.li : motion.div;
  return (
    <Comp
      className={className}
      initial={{ opacity: 0, y: 28 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.6, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </Comp>
  );
}

export function Eyebrow({ children, light }: { children: ReactNode; light?: boolean }) {
  return <p className={cn("mb-3 text-xs font-semibold uppercase tracking-[0.18em]", light ? "text-pink" : "text-pink-ink")}>{children}</p>;
}

export const btnPrimary =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-navy to-navy-800 px-7 py-3 text-center font-semibold text-white shadow-lg shadow-navy/25 transition duration-300 hover:-translate-y-0.5 hover:shadow-xl active:translate-y-0 disabled:pointer-events-none disabled:opacity-50";
export const btnGhost =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border-2 border-navy/15 bg-white px-7 py-3 text-center font-semibold text-navy transition duration-300 hover:border-pink hover:text-pink-ink disabled:opacity-50";
export const btnPink =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-pink px-7 py-3 text-center font-semibold text-navy-950 transition duration-300 hover:-translate-y-0.5 hover:bg-pink-strong disabled:opacity-50";
export const btnSmall =
  "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-border bg-white px-4 py-2 text-sm font-semibold text-navy transition hover:border-pink hover:text-pink-ink disabled:opacity-50";
export const inputClass =
  "w-full min-w-0 rounded-2xl border border-border bg-white px-4 py-3 text-base text-navy-950 outline-none transition placeholder:text-slate-400 focus:border-pink focus:ring-2 focus:ring-pink/30 aria-[invalid=true]:border-destructive";

/**
 * Label + control + translated error (error is an i18n key from Yup / the API).
 * The label names the control (htmlFor); hint / error are linked with aria-describedby so screen readers
 * announce them without making them part of the field's name.
 */
export function Field({ label, error, hint, children, className, optional }: { label: ReactNode; error?: string | false; hint?: string; children: ReactElement; className?: string; optional?: boolean }) {
  const { t } = useTranslation();
  const id = useId();
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        id: (children.props as { id?: string }).id ?? id,
        "aria-describedby": describedBy,
        "aria-invalid": error ? true : undefined,
      })
    : children;
  return (
    <div className={cn("min-w-0 space-y-1.5 text-sm font-medium text-navy-950", className)}>
      <label htmlFor={(children.props as { id?: string }).id ?? id} className="block">
        {label}
        {optional ? <span className="ml-1 font-normal text-slate-500">({t("common.optional")})</span> : null}
      </label>
      {control}
      {hint && !error ? (
        <span id={`${id}-hint`} className="block text-xs font-normal text-slate-500">
          {hint}
        </span>
      ) : null}
      {error ? (
        <span id={`${id}-error`} role="alert" className="block text-xs font-medium text-destructive">
          {t(error)}
        </span>
      ) : null}
    </div>
  );
}

export function FormError({ error }: { error: string | null | undefined }) {
  const { t } = useTranslation();
  if (!error) return null;
  return (
    <p role="alert" className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm font-medium text-destructive">
      {/^[a-z][a-zA-Z0-9_.]*$/.test(error) ? t(error) : error}
    </p>
  );
}

export function PageHero({ eyebrow, title, subtitle, children }: { eyebrow: string; title: string; subtitle?: string; children?: ReactNode }) {
  const isStatic = useIsStaticRender();
  return (
    <section className="relative overflow-hidden bg-gradient-to-b from-secondary to-white px-4 pb-14 pt-12 sm:px-6 md:pb-16 md:pt-20">
      <div aria-hidden className="pointer-events-none absolute -top-24 right-0 h-56 w-56 sm:-right-24 sm:h-80 sm:w-80 rounded-full bg-pink/15 blur-3xl" />
      <motion.div initial={isStatic ? false : { opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6 }} className="relative mx-auto max-w-3xl text-center">
        <Eyebrow>{eyebrow}</Eyebrow>
        <h1 className="font-display text-[2rem] font-semibold leading-[1.12] text-navy-950 sm:text-5xl">{title}</h1>
        {subtitle && <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">{subtitle}</p>}
        {children && <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">{children}</div>}
      </motion.div>
    </section>
  );
}

/** Responsive photo from public/images/silvia (built by `npm run images:build`). */
export function SilviaPhoto({ name, alt, className, priority = false, sizes = "(min-width: 1024px) 480px, 90vw" }: { name: "silvia-hero" | "silvia-libro" | "silvia-blanco" | "silvia-rosa" | "silvia-oscuro"; alt: string; className?: string; priority?: boolean; sizes?: string }) {
  return (
    <img
      src={`/images/silvia/${name}-1200.webp`}
      srcSet={`/images/silvia/${name}-640.webp 640w, /images/silvia/${name}-1200.webp 1200w`}
      sizes={sizes}
      alt={alt}
      className={className}
      loading={priority ? "eager" : "lazy"}
      // React 18 only passes the lowercase attribute through to the DOM.
      {...({ fetchpriority: priority ? "high" : "auto" } as Record<string, string>)}
      decoding="async"
    />
  );
}

export function Spinner({ className }: { className?: string }) {
  return <span aria-hidden className={cn("inline-block h-5 w-5 animate-spin rounded-full border-2 border-current border-r-transparent", className)} />;
}

export function Honeypot({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // Hidden from people (and screen readers); bots fill it and get silently dropped by the API.
  return (
    <div aria-hidden className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label>
        Website
        <input tabIndex={-1} autoComplete="off" name="website" value={value} onChange={(e) => onChange(e.target.value)} />
      </label>
    </div>
  );
}
