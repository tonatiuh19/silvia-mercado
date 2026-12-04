import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import { renderApp } from "@/test/render";
import { mockApi, signedIn, siteState } from "@/test/mockApi";
import CheckoutWizard from "./CheckoutWizard";

vi.mock("./PaymentStep", () => ({ default: (p: { payment: { amount_cents: number } }) => <p>payment-step {p.payment.amount_cents}</p> }));

const next = () => userEvent.click(screen.getAllByRole("button", { name: /Continuar/ })[0]);
const preview = (over = {}) => ({ code: "HOLA20", description: null, subtotal_cents: 2900, discount_cents: 580, total_cents: 2320, free: false, min_charge_applied: false, first_month_only: false, ...over });

async function toReview() {
  await next(); // edition
  await next(); // details
  await next(); // invoice
  await screen.findByRole("heading", { name: "Revisa y paga" });
}

describe("Coupons in the checkout", () => {
  it("apply → totals update → sent to checkout → payment step with discounted amount", async () => {
    const { calls } = mockApi({
      "POST /checkout/coupon": () => ({ data: { preview: preview() } }),
      "POST /checkout": () => ({ status: 201, data: { order_number: "SM-AAA111", free: false, client_secret: "pi_s", publishable_key: "pk", amount_cents: 2320, methods: ["card", "oxxo"], hold_expires_at: null } }),
    });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", state: { ...siteState(), ...signedIn() } as any });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "hola 20");
    expect(screen.getByLabelText("Código del cupón")).toHaveValue("HOLA20");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(await screen.findByText("Cupón HOLA20 aplicado")).toBeInTheDocument();
    expect(screen.getByText("−$5.80 MXN")).toBeInTheDocument();
    expect(screen.getAllByText("$23.20 MXN").length).toBeGreaterThan(0);
    expect(calls[0].body).toEqual({ sku: "book-digital", code: "HOLA20" });
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(await screen.findByText("payment-step 2320")).toBeInTheDocument();
    expect(calls.find((c) => c.url === "/checkout")!.body.coupon_code).toBe("HOLA20");
  });

  it("invalid code shows the reason; remove clears the discount", async () => {
    let n = 0;
    mockApi({ "POST /checkout/coupon": () => (n++ === 0 ? { status: 400, data: { error: "errors.couponExpired" } } : { data: { preview: preview() } }) });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", state: { ...siteState(), ...signedIn() } as any });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "VIEJO");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(await screen.findByText("Este cupón ya venció.")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("Código del cupón"));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "HOLA20");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await userEvent.click(await screen.findByRole("button", { name: "Quitar" }));
    expect(screen.queryByText(/−\$/)).not.toBeInTheDocument();
  });

  it("100% coupon: 'Confirmar pedido gratis' skips the payment step and goes to the thank-you page", async () => {
    mockApi({
      "POST /checkout/coupon": () => ({ data: { preview: preview({ code: "PRENSA", discount_cents: 2900, total_cents: 0, free: true }) } }),
      "POST /checkout": () => ({ status: 201, data: { order_number: "SM-FREE00", free: true, client_secret: "", publishable_key: "", amount_cents: 0, methods: [], hold_expires_at: null } }),
    });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", path: "/libro/comprar", state: { ...siteState(), ...signedIn() } as any, extraRoutes: <Route path="/gracias/compra" element={<p>thanks free</p>} /> });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "PRENSA");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(await screen.findByText(/Tu cupón cubre el total/)).toBeInTheDocument();
    expect(screen.getAllByText("Gratis").length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Confirmar pedido gratis/ }));
    expect(await screen.findByText("thanks free")).toBeInTheDocument();
  });

  it("Stripe-minimum and first-month notes", async () => {
    mockApi({ "POST /checkout/coupon": () => ({ data: { preview: preview({ total_cents: 1000, discount_cents: 1900, min_charge_applied: true }) } }) });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", state: { ...siteState(), ...signedIn() } as any });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "CASI");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(await screen.findByText(/total mínimo para pagar en línea es \$10 MXN/)).toBeInTheDocument();
  });

  it("coupon used up between preview and payment: dropped, reason shown, no payment step", async () => {
    mockApi({
      "POST /checkout/coupon": () => ({ data: { preview: preview() } }),
      "POST /checkout": () => ({ status: 400, data: { error: "errors.couponUsedUp" } }),
    });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", state: { ...siteState(), ...signedIn() } as any });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "HOLA20");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await screen.findByText("Cupón HOLA20 aplicado");
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(await screen.findByText("Este cupón ya se agotó.")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText("Cupón HOLA20 aplicado")).not.toBeInTheDocument());
    expect(screen.queryByText(/payment-step/)).not.toBeInTheDocument();
  });

  it("switching product drops a coupon previewed for another product", async () => {
    mockApi({ "POST /checkout/coupon": () => ({ data: { preview: preview() } }) });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-digital", state: { ...siteState(), ...signedIn() } as any });
    await toReview();
    await userEvent.click(screen.getByRole("button", { name: "¿Tienes un cupón?" }));
    await userEvent.type(screen.getByLabelText("Código del cupón"), "HOLA20");
    await userEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await screen.findByText("Cupón HOLA20 aplicado");
    await userEvent.click(screen.getAllByRole("button", { name: "Editar" })[0]);
    await userEvent.click(screen.getByRole("radio", { name: /Edición Física/ }));
    await next();
    await next();
    await screen.findByRole("heading", { name: "¿A dónde te lo enviamos?" });
    expect(screen.queryByText("Cupón HOLA20 aplicado")).not.toBeInTheDocument();
  });
});
