import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import { Route } from "react-router-dom";
import userEvent from "@testing-library/user-event";
import { renderApp } from "@/test/render";
import { mockApi, signedIn, siteState } from "@/test/mockApi";
import CheckoutWizard from "./CheckoutWizard";

// The slot picker shows the current month: pin "today" so the January 2030 fixtures are in view.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2030-01-05T16:00:00Z"));
});
afterEach(() => {
  vi.useRealTimers();
});

const SLOT = "2030-01-08T17:00:00.000Z";

// The real card form is covered in PaymentStep.spec.tsx; here it's a stand-in that "pays".
vi.mock("./PaymentStep", () => ({
  default: (p: { payment: { client_secret: string; methods: string[] }; onDone: (r: string) => void }) => (
    <div>
      <p>payment-step {p.payment.client_secret} {p.payment.methods.join("+")}</p>
      <button type="button" onClick={() => p.onDone("paid")}>fake-pay</button>
    </div>
  ),
}));

const paymentResponse = (methods: string[]) => ({ status: 201, data: { order_number: "SM-AAA111", free: false, client_secret: "pi_1_secret_x", publishable_key: "pk_test_x", amount_cents: 59700, methods, hold_expires_at: null } });
const thanksRoute = <Route path="/gracias/compra" element={<p>thanks page</p>} />;

const next = () => userEvent.click(screen.getByRole("button", { name: /Continuar/ }));

describe("CheckoutWizard: consultation booking", () => {
  it("service → slot → details → invoice → pay (card only, slot sent)", async () => {
    const { calls } = mockApi({
      "GET /availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 60, days: [{ date: "2030-01-08", slots: [SLOT] }] } }),
      "POST /checkout": () => paymentResponse(["card"]),
    });
    renderApp(<CheckoutWizard kind="service" />, { url: "/agendar?sku=svc-wealth-plan", path: "/agendar", state: { ...siteState(), ...signedIn() } as any, extraRoutes: thanksRoute });

    // 1. Service (preselected from ?sku)
    expect(screen.getByRole("radio", { name: /Plan de Construcción de Riqueza/ })).toHaveAttribute("aria-checked", "true");
    await next();
    // 2. Date
    const time = await screen.findByRole("option", { name: /11:00/ });
    expect(screen.getByRole("button", { name: /Continuar/ })).toBeDisabled();
    await userEvent.click(time);
    expect(screen.getByText(/Elegiste:/)).toBeInTheDocument();
    await userEvent.type(screen.getByPlaceholderText(/quiero empezar a ahorrar/), "Invertir para mi retiro");
    await next();
    // 3. Details (already verified by email)
    expect(screen.getByText(/Continúas como ana@example.com/)).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre")).toHaveValue("Ana");
    await next();
    // 4. Invoice (skip)
    expect(screen.getByText("¿Requieres factura?")).toBeInTheDocument();
    await next();
    // 5. Review → must accept terms
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(screen.getByText("Para continuar, acepta los términos.")).toBeInTheDocument();
    expect(calls.some((c) => c.url === "/checkout")).toBe(false);
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    // 6. Pago: embedded card form (no redirect)
    expect(await screen.findByText("payment-step pi_1_secret_x card")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "fake-pay" }));
    expect(await screen.findByText("thanks page")).toBeInTheDocument();
    const body = calls.find((c) => c.url === "/checkout")!.body;
    expect(body).toMatchObject({ sku: "svc-wealth-plan", starts_at: SLOT, goal: "Invertir para mi retiro", accept_terms: true, contact: { first_name: "Ana", last_name: "López", phone: "5512345678" } });
    expect(body.shipping).toBeUndefined();
  });

  it("'Cambiar algo' releases the pending order and returns to the review", async () => {
    const { calls } = mockApi({
      "GET /availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 30, days: [{ date: "2030-01-08", slots: [SLOT] }] } }),
      "POST /checkout": () => paymentResponse(["card"]),
      "POST /checkout/cancel": () => ({ data: { ok: true, status: "cancelled" } }),
    });
    renderApp(<CheckoutWizard kind="service" />, { url: "/agendar?sku=svc-audit", state: { ...siteState(), ...signedIn() } as any });
    await next();
    await userEvent.click(await screen.findByRole("option", { name: /11:00/ }));
    await next();
    await next();
    await next();
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    await userEvent.click(await screen.findByRole("button", { name: /Cambiar algo de mi pedido/ }));
    expect(await screen.findByRole("heading", { name: "Revisa y paga" })).toBeInTheDocument();
    expect(calls.find((c) => c.url === "/checkout/cancel")!.body).toEqual({ order: "SM-AAA111" });
  });

  it("asks for the email code when not signed in", async () => {
    mockApi({
      "GET /auth/me": () => ({ status: 401, data: { error: "errors.unauthorized" } }),
      "GET /availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 30, days: [{ date: "2030-01-08", slots: [SLOT] }] } }),
    });
    renderApp(<CheckoutWizard kind="service" />, { url: "/agendar?sku=svc-audit", state: siteState() as any });
    await next();
    await userEvent.click(await screen.findByRole("option", { name: /11:00/ }));
    await next();
    expect(await screen.findByRole("button", { name: "Enviarme un código" })).toBeInTheDocument();
  });

  it("slot taken at payment sends you back to pick another time", async () => {
    mockApi({
      "GET /availability": () => ({ data: { timezone: "America/Mexico_City", duration_min: 30, days: [{ date: "2030-01-08", slots: [SLOT] }] } }),
      "POST /checkout": () => ({ status: 409, data: { error: "errors.slotTaken" } }),
    });
    renderApp(<CheckoutWizard kind="service" />, { url: "/agendar?sku=svc-audit", state: { ...siteState(), ...signedIn() } as any });
    await next();
    await userEvent.click(await screen.findByRole("option", { name: /11:00/ }));
    await next();
    await next();
    await next();
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(await screen.findByText("Alguien acaba de tomar ese horario. Elige otro, por favor.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Elige fecha y hora" })).toBeInTheDocument();
  });
});

describe("CheckoutWizard: book", () => {
  it("physical edition requires shipping + validates RFC when invoice is requested", async () => {
    const { calls } = mockApi({ "POST /checkout": () => paymentResponse(["card", "oxxo"]) });
    renderApp(<CheckoutWizard kind="book" />, { url: "/libro/comprar?sku=book-physical", state: { ...siteState(), ...signedIn() } as any });
    expect(screen.queryByText("Fecha")).not.toBeInTheDocument();
    await next(); // edition
    await next(); // details
    // Shipping
    await next();
    expect((await screen.findAllByText("Este campo es obligatorio.")).length).toBeGreaterThan(0);
    await userEvent.type(screen.getByLabelText("Calle"), "Av. Reforma");
    await userEvent.type(screen.getByLabelText("Número exterior"), "100");
    await userEvent.type(screen.getByLabelText("Colonia"), "Juárez");
    await userEvent.type(screen.getByLabelText("Código postal"), "06600");
    await userEvent.type(screen.getByLabelText("Ciudad o municipio"), "CDMX");
    await userEvent.selectOptions(screen.getByLabelText("Estado"), "Ciudad de México");
    await next();
    // Invoice
    await userEvent.click(screen.getByRole("checkbox", { name: "¿Requieres factura?" }));
    await userEvent.type(screen.getByLabelText("RFC"), "BAD");
    await next();
    expect(await screen.findByText("Revisa tu RFC (12 o 13 caracteres).")).toBeInTheDocument();
    await userEvent.clear(screen.getByLabelText("RFC"));
    await userEvent.type(screen.getByLabelText("RFC"), "gomt800101ab1");
    await userEvent.type(screen.getByLabelText("Código postal fiscal"), "06600");
    await userEvent.type(screen.getByLabelText(/Nombre o razón social/), "Ana López");
    await userEvent.selectOptions(screen.getByLabelText("Régimen fiscal"), "612");
    await next();
    // Review
    const review = screen.getByRole("heading", { name: "Revisa y paga" }).closest("section")!;
    expect(within(review).getByText(/Av. Reforma 100, Juárez/)).toBeInTheDocument();
    expect(within(review).getByText("Sí, RFC GOMT800101AB1")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("checkbox", { name: /Acepto los/ }));
    expect(screen.getByText(/efectivo en OXXO/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Continuar al pago/ }));
    expect(await screen.findByText("payment-step pi_1_secret_x card+oxxo")).toBeInTheDocument();
    const body = calls.find((c) => c.url === "/checkout")!.body;
    expect(body).toMatchObject({ sku: "book-physical", needs_invoice: true, invoice: { rfc: "GOMT800101AB1", tax_regime: "612", cfdi_use: "G03" }, shipping: { postal_code: "06600", state: "Ciudad de México" } });
    expect(body.starts_at).toBeUndefined();
  });
});
