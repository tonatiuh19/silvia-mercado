import { type ReactNode } from "react";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/cn";

export type WizardStep = { key: string; label: string };

/** Progress for multi-step flows: compact "Paso 2 de 5" bar on phones, labeled steps on wider screens. */
export function Stepper({ steps, current, onJump }: { steps: WizardStep[]; current: number; onJump?: (index: number) => void }) {
  const { t } = useTranslation();
  const pct = Math.round(((current + 1) / steps.length) * 100);
  return (
    <div className="mb-6">
      <div className="flex items-center justify-between gap-3 text-sm sm:hidden">
        <span className="font-semibold text-navy-950">{steps[current]?.label}</span>
        <span className="shrink-0 text-slate-500">{t("wizard.progress", { current: current + 1, total: steps.length })}</span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary sm:hidden" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
        <div className="h-full rounded-full bg-gradient-to-r from-navy to-pink transition-all duration-500" style={{ width: `${pct}%` }} />
      </div>
      <ol className="hidden flex-wrap items-center gap-2 sm:flex" aria-label={t("wizard.progress", { current: current + 1, total: steps.length })}>
        {steps.map((s, i) => {
          const done = i < current;
          const active = i === current;
          return (
            <li key={s.key} className="flex items-center gap-2">
              <button
                type="button"
                disabled={!done || !onJump}
                onClick={() => onJump?.(i)}
                aria-current={active ? "step" : undefined}
                className={cn(
                  "flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium transition",
                  active && "bg-navy text-white",
                  done && "bg-secondary text-navy hover:bg-pink-tint",
                  !active && !done && "text-slate-400",
                )}
              >
                <span className={cn("grid h-5 w-5 place-items-center rounded-full text-[11px] font-bold", active ? "bg-white/20" : done ? "bg-navy text-white" : "bg-slate-100")}>{done ? <Check className="h-3 w-3" /> : i + 1}</span>
                {s.label}
              </button>
              {i < steps.length - 1 ? <span aria-hidden className="h-px w-4 bg-border" /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/**
 * Card that holds the current step. On phones the action row sticks to the bottom (above the tab bar)
 * so the primary button is always reachable; it wraps instead of overflowing.
 */
export function WizardCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-3xl bg-white p-5 shadow-xl shadow-navy/5 ring-1 ring-border sm:p-8">
      <h2 data-step-title className="font-display text-2xl font-semibold text-navy-950 outline-none">{title}</h2>
      {subtitle ? <p className="mt-1 text-sm text-slate-600">{subtitle}</p> : null}
      <div className="mt-6">{children}</div>
      {footer ? <div className="wizard-actions mt-8">{footer}</div> : null}
    </section>
  );
}

/** Selectable option card (radio semantics). */
export function OptionCard({ selected, onSelect, children, className }: { selected: boolean; onSelect: () => void; children: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn("flex w-full min-w-0 items-center justify-between gap-4 rounded-2xl bg-white p-4 text-left ring-1 ring-border transition hover:ring-pink sm:p-5", selected && "shadow-lg shadow-pink/10 ring-2 ring-pink", className)}
    >
      {children}
    </button>
  );
}
