import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import PaymentStep from "./PaymentStep";

// Stripe.js stand-ins: card fields become buttons that report "complete" like the real iframes do.
const confirmCardPayment = vi.fn();
const confirmOxxoPayment = vi.fn();
vi.mock("@stripe/stripe-js", () => ({ loadStripe: vi.fn(() => Promise.resolve({})) }));
vi.mock("@stripe/react-stripe-js", () => {
  const field = (label: string, brand?: string) => (p: { onChange: (e: any) => void }) => (
    <button type="button" onClick={() => p.onChange({ complete: true, brand })}>
      fill {label}
    </button>
  );
  return {
    Elements: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    CardNumberElement: field("number", "visa"),
    CardExpiryElement: field("expiry"),
    CardCvcElement: field("cvc"),
    useStripe: () => ({ confirmCardPayment, confirmOxxoPayment }),
    useElements: () => ({ getElement: () => ({ card: true }) }),
  };
});

const base = { order_number: "SM-AAA111", free: false, client_secret: "pi_1_secret_x", publishable_key: "pk_test_x", amount_cents: 4700, methods: ["card", "oxxo"] as ("card" | "oxxo")[], hold_expires_at: null };

async function fillCard() {
  for (const f of ["number", "expiry", "cvc"]) await userEvent.click(screen.getByRole("button", { name: `fill ${f}` }));
}

describe("PaymentStep (Stripe card elements)", () => {
  beforeEach(() => {
    confirmCardPayment.mockReset();
    confirmOxxoPayment.mockReset();
  });

  it("pays by card: button unlocks when complete, shows the brand, confirms without redirect", async () => {
    confirmCardPayment.mockResolvedValue({ paymentIntent: { status: "succeeded" } });
    const onDone = vi.fn();
    renderApp(<PaymentStep payment={base} name="Ana López" email="ana@example.com" onDone={onDone} />);
    const pay = screen.getByRole("button", { name: /Pagar \$47 MXN/ });
    expect(pay).toBeDisabled();
    await fillCard();
    expect(screen.getByText("VISA")).toBeInTheDocument();
    expect(pay).toBeEnabled();
    await userEvent.click(pay);
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("paid"));
    expect(confirmCardPayment).toHaveBeenCalledWith("pi_1_secret_x", { payment_method: { card: { card: true }, billing_details: { name: "Ana López", email: "ana@example.com" } } });
  });

  it("shows the bank's decline message and lets you retry", async () => {
    confirmCardPayment.mockResolvedValueOnce({ error: { message: "Tu tarjeta fue rechazada.", code: "card_declined" } }).mockResolvedValueOnce({ paymentIntent: { status: "succeeded" } });
    const onDone = vi.fn();
    renderApp(<PaymentStep payment={base} name="Ana López" email="ana@example.com" onDone={onDone} />);
    await fillCard();
    await userEvent.click(screen.getByRole("button", { name: /Pagar/ }));
    expect(await screen.findByText("Tu tarjeta fue rechazada.")).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: /Pagar/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("paid"));
  });

  it("OXXO tab issues the slip → pending", async () => {
    confirmOxxoPayment.mockResolvedValue({ paymentIntent: { status: "requires_action" } });
    const onDone = vi.fn();
    renderApp(<PaymentStep payment={base} name="Ana López" email="ana@example.com" onDone={onDone} />);
    await userEvent.click(screen.getByRole("tab", { name: /Efectivo en OXXO/ }));
    await userEvent.click(screen.getByRole("button", { name: /Generar ficha OXXO por \$47 MXN/ }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("pending"));
  });

  it("card-only payments (consultations) have no OXXO tab and show the hold countdown", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onHoldExpired = vi.fn();
    renderApp(<PaymentStep payment={{ ...base, methods: ["card"], hold_expires_at: new Date(Date.now() + 61_000).toISOString() }} name="Ana" email="ana@example.com" onDone={vi.fn()} onHoldExpired={onHoldExpired} />);
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.getByRole("timer")).toHaveTextContent(/1:0\d min/);
    await act(async () => {
      vi.advanceTimersByTime(62_000);
    });
    expect(onHoldExpired).toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("without a publishable key it explains payments are unavailable", () => {
    renderApp(<PaymentStep payment={{ ...base, publishable_key: "" }} name="Ana" email="ana@example.com" onDone={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent("Los pagos no están disponibles");
  });
});
