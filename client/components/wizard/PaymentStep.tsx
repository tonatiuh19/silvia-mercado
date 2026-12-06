import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { loadStripe, type Stripe, type StripeCardNumberElementChangeEvent, type StripeElementStyle } from "@stripe/stripe-js";
import { CardCvcElement, CardExpiryElement, CardNumberElement, Elements, useElements, useStripe } from "@stripe/react-stripe-js";
import { CreditCard, Lock, ShieldCheck, Store, Timer } from "lucide-react";
import type { CheckoutResponse } from "@shared/api";
import { cn } from "@/lib/cn";
import { formatMXN } from "@/lib/format";
import { logger } from "@/utils/logger";
import { Field, FormError, Spinner, btnPrimary, inputClass } from "@/components/site/primitives";
import { Sk } from "@/components/ui/Skeleton";

/** Stripe.js loads once per publishable key, only when the payment step opens. */
const stripeCache = new Map<string, Promise<Stripe | null>>();
const getStripe = (key: string) => {
  if (!stripeCache.has(key)) {
    // A failed load (ad blocker, firewall, flaky network) must not stay cached: "Reintentar" loads again.
    const p = loadStripe(key, { locale: "es-419" }).catch((e) => {
      stripeCache.delete(key);
      throw e;
    });
    stripeCache.set(key, p);
  }
  return stripeCache.get(key)!;
};

/** Card fields live in secure iframes: concrete colors only (CSS variables don't cross the frame). */
const FIELD_STYLE: StripeElementStyle = {
  base: { color: "#0f1b2d", fontFamily: "Inter, system-ui, sans-serif", fontSize: "16px", fontWeight: "500", "::placeholder": { color: "#94a3b8" }, iconColor: "#0b3a78" },
  invalid: { color: "#b91c1c", iconColor: "#b91c1c" },
  complete: { iconColor: "#0b3a78" },
};
const FONTS = [{ cssSrc: "https://fonts.googleapis.com/css2?family=Inter:wght@500&display=swap" }];

const BRAND: Record<string, { label: string; gradient: string }> = {
  visa: { label: "VISA", gradient: "from-[#1a1f71] to-[#2b6cb0]" },
  mastercard: { label: "Mastercard", gradient: "from-[#1a1a1a] to-[#eb001b]" },
  amex: { label: "AMEX", gradient: "from-[#006fcf] to-[#00a3e0]" },
  unknown: { label: "", gradient: "from-navy via-navy-800 to-pink" },
};

type Done = "paid" | "pending";
type FieldKey = "number" | "expiry" | "cvc";

export type PaymentStepProps = {
  payment: CheckoutResponse;
  name: string;
  email: string;
  /** Called after Stripe confirms ("paid") or issues an OXXO slip ("pending"). */
  onDone: (result: Done) => void;
  /** Hold ran out on the client: let the parent restart the checkout. */
  onHoldExpired?: () => void;
};

function useCountdown(until: string | null): number | null {
  const [left, setLeft] = useState<number | null>(until ? Math.max(0, new Date(until).getTime() - Date.now()) : null);
  useEffect(() => {
    if (!until) return;
    const id = window.setInterval(() => setLeft(Math.max(0, new Date(until).getTime() - Date.now())), 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return left;
}

function CardForm({ payment, name: initialName, email, onDone }: PaymentStepProps) {
  const { t } = useTranslation();
  const stripe = useStripe();
  const elements = useElements();
  const [name, setName] = useState(initialName);
  const [brand, setBrand] = useState("unknown");
  const [done, setDone] = useState<Record<FieldKey, boolean>>({ number: false, expiry: false, cvc: false });
  const [focus, setFocus] = useState<FieldKey | null>(null);
  // Stripe's secure iframes take a moment to appear: shimmer in each field until it's ready.
  const [mounted, setMounted] = useState<Record<FieldKey, boolean>>({ number: false, expiry: false, cvc: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = Boolean(stripe && elements) && done.number && done.expiry && done.cvc && name.trim().length > 2;
  const b = BRAND[brand] ?? BRAND.unknown;

  const field = (key: FieldKey) => ({
    options: { style: FIELD_STYLE, ...(key === "number" ? { showIcon: true, iconStyle: "solid" as const, disableLink: true } : {}) },
    onReady: () => setMounted((m) => ({ ...m, [key]: true })),
    onFocus: () => setFocus(key),
    onBlur: () => setFocus(null),
    onChange: (e: { complete: boolean; error?: { message: string } } & Partial<Pick<StripeCardNumberElementChangeEvent, "brand">>) => {
      setDone((d) => ({ ...d, [key]: e.complete }));
      setError(e.error?.message ?? null);
      if (key === "number" && e.brand) setBrand(e.brand);
    },
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const card = elements?.getElement(CardNumberElement);
    if (!stripe || !card || !ready) return;
    setBusy(true);
    setError(null);
    // 3-D Secure, when the bank asks for it, opens in Stripe's own modal: no redirect.
    const r = await stripe.confirmCardPayment(payment.client_secret, { payment_method: { card, billing_details: { name: name.trim(), email } } });
    setBusy(false);
    if (r.error) {
      logger.warn("payment", r.error.code, r.error.decline_code);
      setError(r.error.message ?? "errors.paymentFailed");
      return;
    }
    onDone(r.paymentIntent?.status === "succeeded" ? "paid" : "pending");
  };

  const shell = (key: FieldKey) => cn("relative rounded-2xl border bg-white px-4 py-3.5 transition", focus === key ? "border-pink ring-2 ring-pink/30" : "border-border", done[key] && focus !== key && "border-navy/30");

  return (
    <form onSubmit={submit} noValidate className="space-y-4">
      {/* Live card preview: brand + holder name (the number itself never leaves Stripe's iframe). */}
      <div aria-hidden className={cn("relative mx-auto aspect-[1.586] w-full max-w-sm overflow-hidden rounded-3xl bg-gradient-to-br p-5 text-white shadow-2xl transition-all duration-500 sm:p-6", b.gradient)}>
        <div className="absolute -right-10 -top-10 h-40 w-40 rounded-full bg-white/10 blur-2xl" />
        <div className="flex items-start justify-between">
          <span className="h-8 w-11 rounded-md bg-gradient-to-br from-amber-200 to-amber-400 opacity-90" />
          <span className="font-display text-lg font-bold tracking-wide">{b.label || <CreditCard className="h-7 w-7" />}</span>
        </div>
        <p className="mt-6 font-mono text-lg tracking-[0.2em] opacity-90 sm:text-xl">•••• •••• •••• ••••</p>
        <div className="absolute inset-x-5 bottom-5 flex items-end justify-between gap-3 sm:inset-x-6">
          <span className="min-w-0 truncate text-sm font-semibold uppercase tracking-wider">{name.trim() || t("payment.holderPlaceholder")}</span>
          <span className="text-xs opacity-80">{done.expiry ? "✓ MM/AA" : "MM/AA"}</span>
        </div>
      </div>

      <Field label={t("payment.holder")}>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="cc-name" className={inputClass} />
      </Field>
      <div className="space-y-1.5 text-sm font-medium text-navy-950">
        <span>{t("payment.number")}</span>
        <div className={shell("number")}>
          {!mounted.number ? <Sk className="absolute inset-x-4 top-1/2 h-4 -translate-y-1/2" /> : null}
            <CardNumberElement {...field("number")} />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0 space-y-1.5 text-sm font-medium text-navy-950">
          <span>{t("payment.expiry")}</span>
          <div className={shell("expiry")}>
            {!mounted.expiry ? <Sk className="absolute inset-x-4 top-1/2 h-4 -translate-y-1/2" /> : null}
            <CardExpiryElement {...field("expiry")} />
          </div>
        </div>
        <div className="min-w-0 space-y-1.5 text-sm font-medium text-navy-950">
          <span>{t("payment.cvc")}</span>
          <div className={shell("cvc")}>
            {!mounted.cvc ? <Sk className="absolute inset-x-4 top-1/2 h-4 -translate-y-1/2" /> : null}
            <CardCvcElement {...field("cvc")} />
          </div>
        </div>
      </div>
      <FormError error={error} />
      <button type="submit" disabled={!ready || busy} className={cn(btnPrimary, "w-full")}>
        {busy ? <Spinner /> : <Lock className="h-4 w-4" />} {busy ? t("payment.processing") : t("payment.pay", { amount: formatMXN(payment.amount_cents) })}
      </button>
    </form>
  );
}

function OxxoForm({ payment, name, email, onDone }: PaymentStepProps) {
  const { t } = useTranslation();
  const stripe = useStripe();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const issue = async () => {
    if (!stripe) return;
    setBusy(true);
    setError(null);
    // Stripe shows the printable OXXO slip (barcode + reference) in its own modal.
    const r = await stripe.confirmOxxoPayment(payment.client_secret, { payment_method: { billing_details: { name, email } } });
    setBusy(false);
    if (r.error) {
      setError(r.error.message ?? "errors.paymentFailed");
      return;
    }
    onDone(r.paymentIntent?.status === "succeeded" ? "paid" : "pending");
  };
  return (
    <div className="space-y-4">
      <ol className="space-y-3 text-sm text-navy-950">
        {(t("payment.oxxoSteps", { returnObjects: true }) as string[]).map((s, i) => (
          <li key={s} className="flex gap-3">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-pink-tint text-xs font-bold text-pink-ink">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <FormError error={error} />
      <button type="button" disabled={!stripe || busy} onClick={() => void issue()} className={cn(btnPrimary, "w-full")}>
        {busy ? <Spinner /> : <Store className="h-4 w-4" />} {t("payment.oxxoButton", { amount: formatMXN(payment.amount_cents) })}
      </button>
    </div>
  );
}

/** Final checkout step: secure card fields (and OXXO for books) embedded in the wizard. */
export default function PaymentStep(props: PaymentStepProps) {
  const { t } = useTranslation();
  const { payment, onHoldExpired } = props;
  const [method, setMethod] = useState<"card" | "oxxo">("card");
  const [attempt, setAttempt] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  // Stripe.js comes from js.stripe.com: if it can't load, say so (with a retry) instead of an empty form.
  const stripePromise = useMemo(
    () => (payment.publishable_key ? getStripe(payment.publishable_key).catch(() => (setLoadFailed(true), null)) : Promise.resolve(null)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [payment.publishable_key, attempt],
  );
  const left = useCountdown(payment.hold_expires_at);

  useEffect(() => {
    if (left === 0) onHoldExpired?.();
  }, [left, onHoldExpired]);

  if (!payment.publishable_key) return <FormError error="errors.paymentsUnavailable" />;
  if (loadFailed)
    return (
      <div className="space-y-4 rounded-2xl bg-secondary p-5 text-center" role="alert">
        <p className="font-semibold text-navy-950">{t("payment.loadFailedTitle")}</p>
        <p className="text-sm text-slate-600">{t("payment.loadFailedText")}</p>
        <button
          type="button"
          className={btnPrimary}
          onClick={() => {
            setLoadFailed(false);
            setAttempt((n) => n + 1);
          }}
        >
          {t("payment.retry")}
        </button>
      </div>
    );
  const mm = left != null ? Math.floor(left / 60000) : 0;
  const ss = left != null ? Math.floor((left % 60000) / 1000) : 0;

  return (
    <Elements stripe={stripePromise} options={{ fonts: FONTS, locale: "es-419" }}>
      <div className="space-y-5">
        {left != null ? (
          <p className={cn("flex items-center gap-2 rounded-2xl px-4 py-3 text-sm font-medium", left < 5 * 60000 ? "bg-destructive/10 text-destructive" : "bg-pink-tint text-navy-950")} role="timer" aria-live="off">
            <Timer className="h-4 w-4 shrink-0" /> {t("payment.holdCountdown", { time: `${mm}:${String(ss).padStart(2, "0")}` })}
          </p>
        ) : null}
        {payment.methods.includes("oxxo") ? (
          <div className="grid grid-cols-2 gap-2 rounded-full bg-secondary p-1" role="tablist" aria-label={t("payment.method")}>
            {(["card", "oxxo"] as const).map((m) => (
              <button key={m} type="button" role="tab" aria-selected={method === m} onClick={() => setMethod(m)} className={cn("flex min-h-11 items-center justify-center gap-2 rounded-full text-sm font-semibold transition", method === m ? "bg-white text-navy shadow" : "text-slate-500")}>
                {m === "card" ? <CreditCard className="h-4 w-4" /> : <Store className="h-4 w-4" />} {t(`payment.methods.${m}`)}
              </button>
            ))}
          </div>
        ) : null}
        {method === "card" ? <CardForm {...props} /> : <OxxoForm {...props} />}
        <p className="flex items-center justify-center gap-1.5 text-center text-xs text-slate-500">
          <ShieldCheck className="h-4 w-4 shrink-0 text-navy" /> {t("payment.secure")}
        </p>
      </div>
    </Elements>
  );
}
