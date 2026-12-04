import type { CSSProperties, ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

/**
 * Skeleton system (styles: .sk / .sk-region in global.css).
 *  - <Sk>            one shimmering block. `dark` for navy backgrounds.
 *  - <SkeletonRegion> wraps a loading layout: announces "Cargando…" to screen readers (role=status,
 *                    aria-busy), stays invisible for 150 ms so fast loads never flicker, then fades in.
 *                    It reserves the same space the whole time, so content never jumps.
 *  - Presets below mirror the real layouts one-to-one (same paddings, radii, grids).
 * Reduced motion: no shimmer, no fade.
 */
export function Sk({ className, dark, style }: { className?: string; dark?: boolean; style?: CSSProperties }) {
  return <span aria-hidden className={cn("sk", dark && "sk--dark", className)} style={style} />;
}

export function SkeletonRegion({ children, className, label, as: As = "div" }: { children: ReactNode; className?: string; label?: string; as?: "div" | "ul" }) {
  const { t } = useTranslation();
  return (
    <As role="status" aria-busy="true" aria-live="polite" className={cn("sk-region", className)} data-testid="skeleton">
      <span className="sr-only">{label ?? t("common.loading")}</span>
      {children}
    </As>
  );
}

/** A few lines of text; the last one shorter, like a real paragraph. */
export function SkText({ lines = 3, className, dark }: { lines?: number; className?: string; dark?: boolean }) {
  return (
    <span aria-hidden className={cn("block space-y-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Sk key={i} dark={dark} className={cn("h-3.5", i === lines - 1 && lines > 1 ? "w-3/5" : "w-full")} />
      ))}
    </span>
  );
}

// ── Public site ──────────────────────────────────────────────────────────────

/** Service / book format cards (ServiceCards, Libro formats). */
export function ProductCardsSkeleton({ count = 3, withIcon = true }: { count?: number; withIcon?: boolean }) {
  return (
    <SkeletonRegion className="grid gap-6 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="flex min-w-0 flex-col rounded-3xl bg-white p-6 shadow-lg shadow-navy/5 sm:p-7">
          {withIcon ? <Sk className="h-12 w-12 rounded-2xl" /> : null}
          <Sk className={cn("h-6 w-2/3", withIcon && "mt-4")} />
          <Sk className="mt-2 h-4 w-1/3" />
          <Sk className="mt-5 h-9 w-1/2" />
          <span className="my-6 block flex-1 space-y-3">
            {[0, 1, 2, 3].map((j) => (
              <span key={j} className="flex items-center gap-2">
                <Sk className="h-4 w-4 shrink-0 rounded-full" />
                <Sk className={cn("h-3.5", j % 2 ? "w-4/5" : "w-full")} />
              </span>
            ))}
          </span>
          <Sk className="h-12 w-full rounded-full" />
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Blog list cards. */
export function PostCardsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <SkeletonRegion className="grid gap-6 md:grid-cols-2">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="min-w-0 overflow-hidden rounded-3xl bg-white shadow-lg shadow-navy/5 ring-1 ring-border">
          <Sk className="aspect-[16/9] w-full rounded-none" />
          <div className="p-6">
            <Sk className="h-3 w-1/3" />
            <Sk className="mt-3 h-6 w-4/5" />
            <SkText lines={2} className="mt-3" />
            <Sk className="mt-5 h-4 w-24" />
          </div>
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Blog article page. */
export function ArticleSkeleton() {
  return (
    <SkeletonRegion className="px-4 pb-24 pt-10 sm:px-6">
      <div className="mx-auto max-w-3xl">
        <Sk className="h-4 w-28" />
        <Sk className="mt-6 h-3 w-24" />
        <Sk className="mt-3 h-10 w-full sm:h-12" />
        <Sk className="mt-2 h-10 w-2/3 sm:h-12" />
        <Sk className="mt-4 h-4 w-40" />
        <Sk className="mt-8 aspect-[16/9] w-full rounded-3xl" />
        <SkText lines={4} className="mt-8" />
        <SkText lines={3} className="mt-6" />
      </div>
    </SkeletonRegion>
  );
}

/** Generic public page while its code chunk loads (hero + content). */
export function SitePageSkeleton() {
  return (
    <SkeletonRegion className="px-4 py-16 sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <Sk className="h-3 w-32" />
        <Sk className="mt-4 h-10 w-full max-w-xl sm:h-14" />
        <Sk className="mt-2 h-10 w-2/3 max-w-md sm:h-14" />
        <SkText lines={2} className="mt-5 max-w-xl" />
        <div className="mt-12 grid gap-6 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <Sk key={i} className="h-56 rounded-3xl" />
          ))}
        </div>
      </div>
    </SkeletonRegion>
  );
}

/** White card used by the booking-manage and thank-you pages. */
export function StatusCardSkeleton({ actions = 2, label }: { actions?: number; label?: string }) {
  return (
    <SkeletonRegion label={label} className="flex flex-col items-center text-center">
      <Sk className="h-14 w-14 rounded-full" />
      <Sk className="mt-5 h-8 w-3/4" />
      <SkText lines={2} className="mt-4 w-full max-w-md" />
      <div className="mt-6 w-full space-y-3 rounded-2xl bg-secondary/60 p-5 text-left">
        {[0, 1, 2].map((i) => (
          <span key={i} className="flex justify-between gap-4">
            <Sk className="h-4 w-1/3" />
            <Sk className="h-4 w-1/4" />
          </span>
        ))}
      </div>
      <div className="mt-6 flex w-full flex-wrap justify-center gap-3">
        {Array.from({ length: actions }, (_, i) => (
          <Sk key={i} className="h-12 w-40 rounded-full" />
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Payment step while Stripe loads: method tabs, card fields, pay button. */
export function PaymentFormSkeleton() {
  return (
    <SkeletonRegion className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <Sk className="h-12 rounded-2xl" />
        <Sk className="h-12 rounded-2xl" />
      </div>
      <div>
        <Sk className="h-3.5 w-1/3" />
        <Sk className="mt-2 h-12 w-full rounded-2xl" />
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Sk className="h-12 rounded-2xl" />
        <Sk className="h-12 rounded-2xl" />
      </div>
      <Sk className="h-12 w-full rounded-full" />
    </SkeletonRegion>
  );
}

/** Slot picker: month calendar + times (wide) / day strip + times (narrow). Lives inside its @container. */
export function SlotPickerSkeleton({ label }: { label?: string }) {
  const times = (
    <div className="space-y-3">
      <Sk className="h-4 w-40" />
      <Sk className="h-3 w-24" />
      <div className="grid grid-cols-[repeat(auto-fill,minmax(6rem,1fr))] gap-2">
        {Array.from({ length: 8 }, (_, i) => (
          <Sk key={i} className="h-11 rounded-xl" />
        ))}
      </div>
    </div>
  );
  return (
    <SkeletonRegion label={label} className="grid gap-5 @2xl:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] @2xl:gap-7">
      <div className="hidden grid-cols-7 gap-1 @2xl:grid">
        {Array.from({ length: 35 }, (_, i) => (
          <Sk key={i} className="aspect-square rounded-2xl" />
        ))}
      </div>
      <div className="flex gap-2 overflow-hidden @2xl:hidden">
        {Array.from({ length: 6 }, (_, i) => (
          <Sk key={i} className="h-[5.5rem] w-[4.5rem] shrink-0 rounded-[1.1rem]" />
        ))}
      </div>
      {times}
    </SkeletonRegion>
  );
}

// ── Portal (customer + admin) ────────────────────────────────────────────────

/** Rows like orders / sessions / admin lists: title + meta line, badge on the right, optional buttons. */
export function ListSkeleton({ rows = 3, actions = 0, badge = true }: { rows?: number; actions?: number; badge?: boolean }) {
  return (
    <SkeletonRegion as="ul" className="space-y-4">
      {Array.from({ length: rows }, (_, i) => (
        <li key={i} className="min-w-0 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <Sk className={cn("h-5", i % 2 ? "w-1/2" : "w-2/3")} />
              <Sk className="mt-2.5 h-3.5 w-2/5" />
            </div>
            {badge ? <Sk className="h-6 w-20 shrink-0 rounded-full" /> : null}
          </div>
          {actions ? (
            <div className="mt-4 flex gap-2">
              {Array.from({ length: actions }, (_, j) => (
                <Sk key={j} className="h-9 w-24 rounded-full" />
              ))}
            </div>
          ) : null}
        </li>
      ))}
    </SkeletonRegion>
  );
}

/** Dashboard stat tiles. */
export function StatGridSkeleton({ count = 8 }: { count?: number }) {
  return (
    <SkeletonRegion className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-3xl bg-white p-4 ring-1 ring-border sm:p-5">
          <Sk className="h-3 w-2/3" />
          <Sk className="mt-3 h-8 w-1/2" />
        </div>
      ))}
    </SkeletonRegion>
  );
}

/** Form card (settings, prices, profile). */
export function FormSkeleton({ fields = 4 }: { fields?: number }) {
  return (
    <SkeletonRegion className="grid gap-4 rounded-3xl bg-white p-5 ring-1 ring-border sm:grid-cols-2 sm:p-6">
      {Array.from({ length: fields }, (_, i) => (
        <div key={i}>
          <Sk className="h-3.5 w-1/3" />
          <Sk className="mt-2 h-12 w-full rounded-2xl" />
        </div>
      ))}
      <Sk className="h-12 w-36 rounded-full" />
    </SkeletonRegion>
  );
}

/** Account overview: next-session banner + quick-link cards. */
export function OverviewSkeleton() {
  return (
    <SkeletonRegion>
      <div className="mb-5 rounded-3xl bg-gradient-to-br from-navy to-navy-950 p-6">
        <Sk dark className="h-3 w-32" />
        <Sk dark className="mt-3 h-7 w-2/3" />
        <Sk dark className="mt-4 h-9 w-28 rounded-full" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex items-center gap-3 rounded-3xl bg-white p-5 shadow-sm ring-1 ring-border">
            <Sk className="h-6 w-6 rounded-lg" />
            <Sk className="h-4 flex-1" />
            <Sk className="h-5 w-5 rounded-full" />
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}

/** Portal page while its code chunk loads: title + list. */
export function PortalPageSkeleton() {
  return (
    <div className="portal-page">
      <Sk className="mb-6 h-9 w-56" />
      <ListSkeleton rows={3} />
    </div>
  );
}

/** Whole portal while the session is being checked: sidebar (desktop) / top bar + tab bar (mobile). */
export function PortalShellSkeleton({ actor }: { actor: "customer" | "admin" }) {
  return (
    <div className={`portal-shell portal-shell--${actor}`}>
      <aside className="portal-sk-sidebar" aria-hidden>
        <Sk dark className="h-9 w-40" />
        <div className="mt-4 space-y-2">
          {Array.from({ length: 6 }, (_, i) => (
            <Sk key={i} dark className="h-10 w-full rounded-xl" />
          ))}
        </div>
      </aside>
      <main className="portal-main">
        <SkeletonRegion>
          <div className="portal-sk-mobilebar mb-6 flex items-center justify-between">
            <Sk className="h-9 w-9 rounded-xl" />
            <Sk className="h-9 w-9 rounded-full" />
          </div>
          <div className="portal-page">
            <Sk className="h-9 w-56" />
            <Sk className="mt-3 h-4 w-80 max-w-full" />
            <div className="mt-6 space-y-4">
              {[0, 1, 2].map((i) => (
                <Sk key={i} className="h-24 rounded-3xl" />
              ))}
            </div>
          </div>
        </SkeletonRegion>
      </main>
    </div>
  );
}
