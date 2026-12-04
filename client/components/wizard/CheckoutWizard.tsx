import { useCallback, useEffect, useMemo, useState } from "react";
import { lazy, Suspense } from "react";
import { useNavigate, useSearchParams, Link } from "react-router-dom";
import { useFormik } from "formik";
import { Trans, useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, Check, Clock, Lock, ShieldCheck, Truck } from "lucide-react";
import type { CheckoutRequest, InvoiceRequest, Product, ShippingAddress } from "@shared/api";
import { cn } from "@/lib/cn";
import { formatMXN, formatTime, formatWhen, shortDay } from "@/lib/format";
import { CFDI_USES, MX_STATES, TAX_REGIMES, contactSchema, invoiceSchema, shippingSchema } from "@/lib/validation";
import { useAppDispatch, useAppSelector } from "@/store/hooks";
import { fetchMe, logout } from "@/store/slices/authSlice";
import { cancelCheckout, clearCoupon, clearPayment, clearSubmitError, fetchAvailability, previewCoupon, startCheckout } from "@/store/slices/checkoutSlice";
import { logger } from "@/utils/logger";
import AuthCard from "@/components/portal/AuthCard";
import { Field, FormError, Spinner, btnGhost, btnPrimary, inputClass } from "@/components/site/primitives";
import { useProducts } from "@/components/site/ServiceCards";
import { PaymentFormSkeleton, ProductCardsSkeleton, Sk, SkeletonRegion } from "@/components/ui/Skeleton";
import { OptionCard, Stepper, WizardCard, type WizardStep } from "./Wizard";
import { SlotPicker } from "./SlotPicker";
import { useStepScroll } from "@/lib/useStepScroll";

type StepKey = "choose" | "date" | "details" | "shipping" | "invoice" | "review" | "pay";

const NO_PRODUCTS: Product[] = [];

// Stripe.js only downloads when the client reaches the payment step.
const PaymentStep = lazy(() => import("./PaymentStep"));

const emptyShipping: ShippingAddress = { street: "", ext_number: "", int_number: "", neighborhood: "", city: "", state: "", postal_code: "", references: "" };
const emptyInvoice: InvoiceRequest = { rfc: "", legal_name: "", tax_regime: "", postal_code: "", cfdi_use: "G03" };

function sessionDuration(p: Product | undefined, all: Product[]): number | null {
  if (!p) return null;
  if (p.includes_session_sku) return all.find((x) => x.sku === p.includes_session_sku)?.duration_min ?? 60;
  return p.kind === "service" ? p.duration_min : null;
}

/** Booking (services) and book checkout share one wizard; steps adapt to the chosen product. */
export default function CheckoutWizard({ kind }: { kind: "service" | "book" }) {
  const { t } = useTranslation();
  const dispatch = useAppDispatch();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [holdNotice, setHoldNotice] = useState(false);
  const { products, loading } = useProducts(kind);
  const allProducts = useAppSelector((s) => s.site.data?.products) ?? NO_PRODUCTS;
  const auth = useAppSelector((s) => s.auth.customer);
  const co = useAppSelector((s) => s.checkout);

  const [sku, setSku] = useState<string | null>(params.get("sku"));
  const [stepIndex, setStepIndex] = useState(0);
  const [slot, setSlot] = useState<string | null>(null);
  const [goal, setGoal] = useState("");
  const [needsInvoice, setNeedsInvoice] = useState(false);
  const [accept, setAccept] = useState(false);
  const [optIn, setOptIn] = useState(false);
  const [triedPay, setTriedPay] = useState(false);

  const product = products.find((p) => p.sku === sku);
  const [couponOpen, setCouponOpen] = useState(false);
  const [couponCode, setCouponCode] = useState("");
  // A coupon preview belongs to one product: switching product drops it.
  const coupon = co.coupon && co.couponSku === sku ? co.coupon : null;
  const totalCents = coupon ? coupon.total_cents : product?.price_cents ?? 0;
  useEffect(() => {
    if (co.coupon && co.couponSku !== sku) dispatch(clearCoupon());
  }, [co.coupon, co.couponSku, dispatch, sku]);
  const duration = sessionDuration(product, allProducts);

  useEffect(() => {
    if (!auth.bootstrapped) void dispatch(fetchMe("customer"));
  }, [auth.bootstrapped, dispatch]);

  // Default to the "most popular" option once products load.
  useEffect(() => {
    if (!sku && products.length) setSku((products.find((p) => p.popular) ?? products[0]).sku);
  }, [products, sku]);

  const steps: Array<WizardStep & { key: StepKey }> = useMemo(() => {
    const list: Array<WizardStep & { key: StepKey }> = [{ key: "choose", label: t(kind === "service" ? "wizard.steps.service" : "wizard.steps.edition") }];
    if (duration) list.push({ key: "date", label: t("wizard.steps.date") });
    list.push({ key: "details", label: t("wizard.steps.details") });
    if (product?.is_physical) list.push({ key: "shipping", label: t("wizard.steps.shipping") });
    list.push({ key: "invoice", label: t("wizard.steps.invoice") }, { key: "review", label: t("wizard.steps.review") }, { key: "pay", label: t("wizard.steps.pay") });
    return list;
  }, [duration, kind, product?.is_physical, t]);

  const step = steps[Math.min(stepIndex, steps.length - 1)].key;
  const go = (k: StepKey) => setStepIndex(steps.findIndex((s) => s.key === k));
  const next = () => setStepIndex((i) => Math.min(i + 1, steps.length - 1));
  const back = () => setStepIndex((i) => Math.max(i - 1, 0));

  // Each step change: gently back to the top of the wizard (not the page), focus the new step's title.
  const wizardTop = useStepScroll<HTMLDivElement>(stepIndex);

  const loadSlots = useCallback((from: string, days: number) => sku && duration && dispatch(fetchAvailability({ sku, from, days })), [dispatch, duration, sku]);

  const contact = useFormik({
    enableReinitialize: true,
    initialValues: { first_name: auth.user?.first_name ?? "", last_name: auth.user?.last_name ?? "", phone: auth.user?.phone?.replace(/^\+52/, "") ?? "" },
    validationSchema: contactSchema,
    onSubmit: () => next(),
  });
  const shipping = useFormik({ initialValues: emptyShipping, validationSchema: shippingSchema, onSubmit: () => next() });
  const invoice = useFormik({ initialValues: emptyInvoice, validationSchema: invoiceSchema, onSubmit: () => next() });

  const pay = async () => {
    setTriedPay(true);
    if (!product || !accept) return;
    const body: CheckoutRequest = {
      sku: product.sku,
      contact: contact.values,
      accept_terms: accept,
      marketing_opt_in: optIn,
      ...(product.is_physical ? { shipping: shipping.values } : {}),
      ...(needsInvoice ? { needs_invoice: true, invoice: { ...invoice.values, rfc: invoice.values.rfc.toUpperCase() } } : {}),
      ...(duration && slot ? { starts_at: slot, goal: goal.trim() || undefined } : {}),
      ...(coupon ? { coupon_code: coupon.code } : {}),
    };
    const r = await dispatch(startCheckout(body));
    if (startCheckout.fulfilled.match(r)) {
      if (r.payload.free) {
        // 100% coupon: already fulfilled on the server, no payment step.
        dispatch(clearPayment());
        dispatch(clearCoupon());
        navigate(`/gracias/compra?orden=${r.payload.order_number}`);
        return;
      }
      go("pay");
    } else if (typeof r.payload === "string" && r.payload.startsWith("errors.coupon")) {
      // The coupon stopped being valid between preview and payment (used up, expired…): drop it, show why.
      dispatch(clearCoupon());
      setCouponOpen(true);
    } else if (r.payload === "errors.slotTaken") {
      logger.warn("checkout", "slot taken, back to date step");
      setSlot(null);
      if (sku) void dispatch(fetchAvailability({ sku, from: slot!.slice(0, 10), days: 14 }));
      go("date");
    }
  };

  /** Leave the payment step: release the pending order (and held slot) first. */
  const releaseAndGo = async (to: StepKey) => {
    if (co.payment) await dispatch(cancelCheckout(co.payment.order_number));
    go(to);
  };

  const title = t(kind === "service" ? "checkout.bookingTitle" : "checkout.bookTitle");
  const navRow = (primary: React.ReactNode) => (
    // One compact row on phones too: the sticky bar must not hide the step's content.
    <div className="flex items-center justify-between gap-2 sm:gap-3 [&>button:last-child]:flex-1 sm:[&>button:last-child]:flex-none">
      {stepIndex > 0 ? (
        <button type="button" className={`${btnGhost} shrink-0 px-4 sm:px-7`} onClick={back} aria-label={t("common.back")}>
          <ArrowLeft className="h-4 w-4" /> <span className="hidden sm:inline">{t("common.back")}</span>
        </button>
      ) : (
        <span />
      )}
      {primary}
    </div>
  );
  const err = (f: { touched: Record<string, any>; errors: Record<string, any> }, k: string) => (f.touched[k] && f.errors[k] ? (f.errors[k] as string) : undefined);

  return (
    <div className="mx-auto grid max-w-6xl gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div ref={wizardTop} className="min-w-0">
        {holdNotice ? (
          <p className="mb-5 rounded-2xl bg-pink-tint px-4 py-3 text-sm text-navy-950" role="status">
            {t("payment.holdExpired")}
          </p>
        ) : null}
        <Stepper steps={steps} current={stepIndex} onJump={step === "pay" ? undefined : setStepIndex} />

        {step === "choose" && (
          <WizardCard
            title={t(kind === "service" ? "checkout.chooseService" : "checkout.chooseEdition")}
            footer={navRow(
              <button type="button" className={btnPrimary} disabled={!product} onClick={next}>
                {t("common.next")} <ArrowRight className="h-4 w-4" />
              </button>,
            )}
          >
            {loading ? (
              <ProductCardsSkeleton count={1} />
            ) : (
              <div className="space-y-3" role="radiogroup">
                {products.map((p) => (
                  <OptionCard
                    key={p.sku}
                    selected={sku === p.sku}
                    onSelect={() => {
                      setSku(p.sku);
                      setSlot(null);
                      setParams((q) => (q.set("sku", p.sku), q), { replace: true });
                    }}
                  >
                    <span className="min-w-0">
                      <span className="flex flex-wrap items-center gap-2 font-display text-lg font-semibold text-navy-950">
                        {p.name}
                        {p.popular ? <span className="rounded-full bg-pink px-2 py-0.5 font-sans text-[11px] font-bold text-navy-950">{t("common.popular")}</span> : null}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-sm text-slate-500">
                        {p.kind === "service" ? <Clock className="h-4 w-4" /> : p.is_physical ? <Truck className="h-4 w-4" /> : null}
                        {p.kind === "service" ? (p.billing === "monthly" ? t("serviceCard.monthly") : t("serviceCard.duration", { count: p.duration_min ?? 0 })) : p.description}
                      </span>
                      {p.features.length ? <span className="mt-2 block text-xs text-slate-500">{p.features.slice(0, 3).join(" · ")}</span> : null}
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block font-display text-lg font-bold text-navy">{formatMXN(p.price_cents)}</span>
                      <span className="text-xs text-slate-500">{p.billing === "monthly" ? t("common.perMonth") : t("common.oneTime")}</span>
                    </span>
                  </OptionCard>
                ))}
              </div>
            )}
          </WizardCard>
        )}

        {step === "date" && (
          <WizardCard
            title={t("checkout.chooseDate")}
            subtitle={product?.includes_session_sku ? t("checkout.includesSession") : undefined}
            footer={navRow(
              <button type="button" className={btnPrimary} disabled={!slot} onClick={next}>
                {slot ? (
                  <span className="whitespace-nowrap">
                    {t("common.next")}
                    {/* Phones: just the time (one line); wider screens: day + time. */}
                    <span className="font-normal max-[359px]:hidden"> · </span>
                    <span className="hidden font-normal sm:inline">{shortDay(slot)}, </span>
                    <span className="font-normal max-[359px]:hidden">{formatTime(slot)}</span>
                  </span>
                ) : (
                  t("common.next")
                )}{" "}
                <ArrowRight className="h-4 w-4" />
              </button>,
            )}
          >
            {co.submitError === "errors.slotTaken" ? <FormError error="checkout.slotTakenHint" /> : null}
            <SlotPicker availability={co.availability} loading={co.loadingSlots} value={slot} onChange={setSlot} onRangeChange={loadSlots} />
            <Field label={t("checkout.goal")} optional className="mt-6">
              <textarea rows={3} maxLength={1000} value={goal} onChange={(e) => setGoal(e.target.value)} className={inputClass} placeholder={t("checkout.goalPlaceholder")} />
            </Field>
          </WizardCard>
        )}

        {step === "details" && (
          <WizardCard title={t("checkout.detailsTitle")} subtitle={auth.user ? undefined : t("checkout.verifyText")}>
            {!auth.user ? (
              <AuthCard actor="customer" />
            ) : (
              <form onSubmit={contact.handleSubmit} noValidate className="space-y-4">
                <p className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-secondary px-4 py-3 text-sm text-navy-950">
                  <span className="flex min-w-0 items-center gap-2">
                    <ShieldCheck className="h-4 w-4 shrink-0 text-navy" />
                    <span className="min-w-0 break-words">{t("checkout.verifiedAs", { email: auth.user.email })}</span>
                  </span>
                  <button type="button" className="font-semibold text-navy hover:text-pink-ink" onClick={() => dispatch(logout("customer"))}>
                    {t("checkout.notYou")}
                  </button>
                </p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label={t("checkout.firstName")} error={err(contact, "first_name")}>
                    <input name="first_name" autoComplete="given-name" value={contact.values.first_name} onChange={contact.handleChange} onBlur={contact.handleBlur} className={inputClass} />
                  </Field>
                  <Field label={t("checkout.lastName")} error={err(contact, "last_name")}>
                    <input name="last_name" autoComplete="family-name" value={contact.values.last_name} onChange={contact.handleChange} onBlur={contact.handleBlur} className={inputClass} />
                  </Field>
                </div>
                <Field label={t("checkout.phone")} hint={t("checkout.phoneHint")} error={err(contact, "phone")}>
                  <input name="phone" type="tel" inputMode="tel" autoComplete="tel-national" value={contact.values.phone} onChange={contact.handleChange} onBlur={contact.handleBlur} className={inputClass} placeholder="55 1234 5678" />
                </Field>
                <div className="wizard-actions mt-8">
                  {navRow(
                    <button type="submit" className={btnPrimary}>
                      {t("common.next")} <ArrowRight className="h-4 w-4" />
                    </button>,
                  )}
                </div>
              </form>
            )}
            {!auth.user ? <div className="mt-6">{navRow(<span />)}</div> : null}
          </WizardCard>
        )}

        {step === "shipping" && (
          <WizardCard title={t("checkout.shippingTitle")} subtitle={t("checkout.shippingNote")}>
            <form onSubmit={shipping.handleSubmit} noValidate className="grid gap-4 sm:grid-cols-6">
              <Field label={t("checkout.street")} error={err(shipping, "street")} className="sm:col-span-6">
                <input name="street" autoComplete="address-line1" value={shipping.values.street} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass} />
              </Field>
              <Field label={t("checkout.extNumber")} error={err(shipping, "ext_number")} className="sm:col-span-3">
                <input name="ext_number" value={shipping.values.ext_number} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass} />
              </Field>
              <Field label={t("checkout.intNumber")} optional className="sm:col-span-3">
                <input name="int_number" value={shipping.values.int_number} onChange={shipping.handleChange} className={inputClass} />
              </Field>
              <Field label={t("checkout.neighborhood")} error={err(shipping, "neighborhood")} className="sm:col-span-4">
                <input name="neighborhood" value={shipping.values.neighborhood} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass} />
              </Field>
              <Field label={t("checkout.postalCode")} error={err(shipping, "postal_code")} className="sm:col-span-2">
                <input name="postal_code" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={shipping.values.postal_code} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass} />
              </Field>
              <Field label={t("checkout.city")} error={err(shipping, "city")} className="sm:col-span-3">
                <input name="city" autoComplete="address-level2" value={shipping.values.city} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass} />
              </Field>
              <Field label={t("checkout.state")} error={err(shipping, "state")} className="sm:col-span-3">
                <select name="state" value={shipping.values.state} onChange={shipping.handleChange} onBlur={shipping.handleBlur} className={inputClass}>
                  <option value="">{t("checkout.statePlaceholder")}</option>
                  {MX_STATES.map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </Field>
              <Field label={t("checkout.references")} optional className="sm:col-span-6">
                <input name="references" value={shipping.values.references} onChange={shipping.handleChange} className={inputClass} />
              </Field>
              <div className="wizard-actions mt-4 sm:col-span-6">
                {navRow(
                  <button type="submit" className={btnPrimary}>
                    {t("common.next")} <ArrowRight className="h-4 w-4" />
                  </button>,
                )}
              </div>
            </form>
          </WizardCard>
        )}

        {step === "invoice" && (
          <WizardCard title={t("checkout.invoiceTitle")} subtitle={t("checkout.invoiceHint")}>
            <label className="flex cursor-pointer items-center gap-3 rounded-2xl bg-secondary px-4 py-3 font-medium text-navy-950">
              <input type="checkbox" checked={needsInvoice} onChange={(e) => setNeedsInvoice(e.target.checked)} className="h-5 w-5 accent-[hsl(213_91%_25%)]" />
              {t("checkout.needsInvoice")}
            </label>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (needsInvoice) invoice.handleSubmit();
                else next();
              }}
              noValidate
              className="mt-5 grid gap-4 sm:grid-cols-2"
            >
              {needsInvoice ? (
                <>
                  <Field label={t("checkout.rfc")} error={err(invoice, "rfc")}>
                    <input name="rfc" autoCapitalize="characters" maxLength={13} value={invoice.values.rfc} onChange={invoice.handleChange} onBlur={invoice.handleBlur} className={cn(inputClass, "uppercase")} />
                  </Field>
                  <Field label={t("checkout.invoicePostalCode")} error={err(invoice, "postal_code")}>
                    <input name="postal_code" inputMode="numeric" maxLength={5} value={invoice.values.postal_code} onChange={invoice.handleChange} onBlur={invoice.handleBlur} className={inputClass} />
                  </Field>
                  <Field label={t("checkout.legalName")} error={err(invoice, "legal_name")} className="sm:col-span-2">
                    <input name="legal_name" value={invoice.values.legal_name} onChange={invoice.handleChange} onBlur={invoice.handleBlur} className={inputClass} />
                  </Field>
                  <Field label={t("checkout.taxRegime")} error={err(invoice, "tax_regime")}>
                    <select name="tax_regime" value={invoice.values.tax_regime} onChange={invoice.handleChange} onBlur={invoice.handleBlur} className={inputClass}>
                      <option value="">{t("checkout.select")}</option>
                      {TAX_REGIMES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </Field>
                  <Field label={t("checkout.cfdiUse")} error={err(invoice, "cfdi_use")}>
                    <select name="cfdi_use" value={invoice.values.cfdi_use} onChange={invoice.handleChange} onBlur={invoice.handleBlur} className={inputClass}>
                      {CFDI_USES.map(([v, l]) => (
                        <option key={v} value={v}>
                          {l}
                        </option>
                      ))}
                    </select>
                  </Field>
                </>
              ) : null}
              <div className="wizard-actions mt-4 sm:col-span-2">
                {navRow(
                  <button type="submit" className={btnPrimary}>
                    {t("common.next")} <ArrowRight className="h-4 w-4" />
                  </button>,
                )}
              </div>
            </form>
          </WizardCard>
        )}

        {step === "review" && product && (
          <WizardCard title={t("checkout.reviewTitle")}>
            <dl className="divide-y divide-border rounded-2xl ring-1 ring-border">
              <Row label={t("checkout.product")} value={`${product.name} · ${formatMXN(product.price_cents)}${product.billing === "monthly" ? ` ${t("common.perMonth")}` : ""}`} onEdit={() => go("choose")} />
              {duration && slot ? <Row label={t("checkout.session")} value={formatWhen(slot)} onEdit={() => go("date")} /> : null}
              <Row label={t("checkout.contact")} value={`${contact.values.first_name} ${contact.values.last_name} · ${auth.user?.email ?? ""} · ${contact.values.phone}`} onEdit={() => go("details")} />
              {product.is_physical ? (
                <Row label={t("checkout.shipTo")} value={`${shipping.values.street} ${shipping.values.ext_number}, ${shipping.values.neighborhood}, ${shipping.values.city}, ${shipping.values.state}, CP ${shipping.values.postal_code}`} onEdit={() => go("shipping")} />
              ) : null}
              <Row label={t("checkout.invoice")} value={needsInvoice ? t("checkout.invoiceYes", { rfc: invoice.values.rfc.toUpperCase() }) : t("checkout.invoiceNo")} onEdit={() => go("invoice")} />
            </dl>
            <div className="mt-5 rounded-2xl bg-secondary p-4">
              {coupon ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-navy-950" role="status">
                    {t("checkout.couponApplied", { code: coupon.code })}
                  </span>
                  <button type="button" className="font-semibold text-navy hover:text-pink-ink" onClick={() => dispatch(clearCoupon())}>
                    {t("checkout.couponRemove")}
                  </button>
                </div>
              ) : couponOpen ? (
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (couponCode.trim()) void dispatch(previewCoupon({ sku: product.sku, code: couponCode.trim() }));
                  }}
                >
                  <Field label={t("checkout.couponLabel")} className="min-w-[10rem] flex-1">
                    <input value={couponCode} onChange={(e) => setCouponCode(e.target.value.toUpperCase().replace(/\s+/g, ""))} autoCapitalize="characters" autoComplete="off" maxLength={40} className={cn(inputClass, "uppercase tracking-wider")} />
                  </Field>
                  <button type="submit" className={cn(btnGhost, "min-h-12 px-5")} disabled={!couponCode.trim() || co.couponLoading}>
                    {co.couponLoading ? <Spinner className="h-4 w-4" /> : null} {t("checkout.couponApply")}
                  </button>
                </form>
              ) : (
                <button type="button" className="text-sm font-semibold text-navy hover:text-pink-ink" onClick={() => setCouponOpen(true)}>
                  {t("checkout.couponToggle")}
                </button>
              )}
              {!coupon && co.couponError ? <div className="mt-3"><FormError error={co.couponError} /></div> : null}
              <dl className="mt-4 space-y-1 border-t border-border pt-3 text-sm">
                <div className="flex justify-between gap-3 text-slate-600">
                  <dt>{t("checkout.subtotal")}</dt>
                  <dd>{formatMXN(product.price_cents)}</dd>
                </div>
                {coupon ? (
                  <div className="flex justify-between gap-3 font-medium text-pink-ink">
                    <dt>{t("checkout.discount")}</dt>
                    <dd>−{formatMXN(coupon.discount_cents)}</dd>
                  </div>
                ) : null}
                <div className="flex justify-between gap-3 text-base font-bold text-navy-950">
                  <dt>{t("common.total")}</dt>
                  <dd>{totalCents === 0 ? t("checkout.free") : formatMXN(totalCents)}</dd>
                </div>
              </dl>
              {coupon?.first_month_only ? <p className="mt-2 text-xs text-slate-500">{t("checkout.couponFirstMonth")}</p> : null}
              {coupon?.min_charge_applied ? <p className="mt-2 text-xs text-slate-500">{t("checkout.couponMinCharge")}</p> : null}
              {coupon?.free ? <p className="mt-2 text-xs font-medium text-navy-950">{t("checkout.freeNote")}</p> : null}
            </div>
            <div className="mt-6 space-y-3 text-sm text-navy-950">
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(213_91%_25%)]" aria-invalid={triedPay && !accept} />
                <span>
                  <Trans
                    i18nKey="checkout.acceptTerms"
                    components={{
                      terms: <Link to="/terminos" target="_blank" className="font-semibold underline" />,
                      privacy: <Link to="/aviso-de-privacidad" target="_blank" className="font-semibold underline" />,
                      refunds: <Link to="/reembolsos" target="_blank" className="font-semibold underline" />,
                    }}
                  />
                </span>
              </label>
              {triedPay && !accept ? (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {t("validation.acceptTerms")}
                </p>
              ) : null}
              <label className="flex cursor-pointer items-start gap-3">
                <input type="checkbox" checked={optIn} onChange={(e) => setOptIn(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(213_91%_25%)]" />
                <span>{t("checkout.marketingOptIn")}</span>
              </label>
            </div>
            <div className="mt-5">
              <FormError error={co.submitError} />
            </div>
            <div className="wizard-actions mt-6">
              {navRow(
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={co.submitting}
                  onClick={() => {
                    dispatch(clearSubmitError());
                    void pay();
                  }}
                >
                  {co.submitting ? <Spinner /> : <Lock className="h-4 w-4" />} {co.submitting ? t("checkout.preparing") : coupon?.free ? t("checkout.confirmFree") : t("checkout.toPayment")}
                </button>,
              )}
            </div>
            <p className="mt-4 text-center text-xs text-slate-500">
              {duration ? t("checkout.payNoteCard") : t("checkout.payNoteOxxo")} {duration ? t("checkout.holdNote") : ""}
            </p>
            {product.billing === "monthly" ? <p className="mt-1 text-center text-xs text-slate-500">{t("checkout.subscriptionNote", { amount: formatMXN(product.price_cents) })}</p> : null}
          </WizardCard>
        )}

        {step === "pay" && product && co.payment && (
          <WizardCard title={t("payment.title")} subtitle={t("payment.subtitle", { amount: formatMXN(co.payment.amount_cents) })}>
            <Suspense fallback={<PaymentFormSkeleton />}>
              <PaymentStep
                payment={co.payment}
                name={`${contact.values.first_name} ${contact.values.last_name}`.trim()}
                email={auth.user?.email ?? ""}
                onDone={() => {
                  const number = co.payment!.order_number;
                  dispatch(clearPayment());
                  navigate(`/gracias/compra?orden=${number}`);
                }}
                onHoldExpired={() => {
                  setHoldNotice(true);
                  setSlot(null);
                  void releaseAndGo("date");
                }}
              />
            </Suspense>
            <button type="button" className="mt-6 w-full text-center text-sm font-semibold text-navy hover:text-pink-ink disabled:opacity-50" disabled={co.cancelling} onClick={() => void releaseAndGo("review")}>
              {co.cancelling ? <Spinner className="h-4 w-4" /> : null} {t("payment.change")}
            </button>
          </WizardCard>
        )}
      </div>

      <aside className="min-w-0 lg:sticky lg:top-24 lg:self-start">
        <div className="rounded-3xl bg-gradient-to-br from-navy to-navy-950 p-6 text-white shadow-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-pink">{title}</p>
          {product ? (
            <>
              <p className="mt-3 font-display text-2xl font-semibold">{product.name}</p>
              <p className="mt-1 text-white/75">
                {coupon ? <span className="mr-2 line-through opacity-60">{formatMXN(product.price_cents)}</span> : null}
                {totalCents === 0 ? t("checkout.free") : formatMXN(totalCents)} {product.billing === "monthly" ? (coupon ? t("checkout.couponFirstMonth") : t("common.perMonth")) : totalCents === 0 ? "" : t("common.oneTime")}
              </p>
              <ul className="mt-5 space-y-2 text-sm text-white/85">
                {product.features.map((f) => (
                  <li key={f} className="flex gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-pink" />
                    {f}
                  </li>
                ))}
              </ul>
              {slot ? <p className="mt-5 rounded-2xl bg-white/10 px-4 py-3 text-sm">{formatWhen(slot)}</p> : null}
            </>
          ) : (
            <SkeletonRegion className="mt-3">
              <Sk dark className="h-7 w-3/4" />
              <Sk dark className="mt-2 h-4 w-1/3" />
              <span className="mt-5 block space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <Sk key={i} dark className={i === 2 ? "h-3.5 w-2/3" : "h-3.5 w-full"} />
                ))}
              </span>
            </SkeletonRegion>
          )}
          <p className="mt-6 flex items-center gap-2 text-xs text-white/60">
            <Lock className="h-3.5 w-3.5" /> Stripe
          </p>
        </div>
      </aside>
    </div>
  );
}

function Row({ label, value, onEdit }: { label: string; value: string; onEdit: () => void }) {
  const { t } = useTranslation();
  return (
    <div className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <dt className="text-xs uppercase tracking-wide text-slate-500">{label}</dt>
        <dd className="mt-0.5 break-words font-medium text-navy-950">{value}</dd>
      </div>
      <button type="button" className="shrink-0 text-sm font-semibold text-navy hover:text-pink-ink" onClick={onEdit}>
        {t("common.edit")}
      </button>
    </div>
  );
}
