import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Coupon } from "@shared/api";
import { renderApp } from "@/test/render";
import { SITE, gridPage, mockApi } from "@/test/mockApi";
import Cupones, { draftToInput } from "./Cupones";

afterEach(() => vi.restoreAllMocks());
const coupon = (over: Partial<Coupon> = {}): Coupon => ({ id: 1, code: "HOLA20", description: null, discount_type: "percent", discount_value: 20, applies_to: "all", product_skus: [], starts_at: null, expires_at: null, max_uses: 10, once_per_customer: false, min_purchase_cents: null, active: true, uses_count: 3, created_at: "2030-01-01T00:00:00Z", ...over });

describe("draftToInput", () => {
  it("pesos → centavos, Mexico City day boundaries, empty → null", () => {
    expect(
      draftToInput({ code: " hola ", description: "", discount_type: "fixed", value: "150.5", applies_to: "books", product_skus: ["x"], starts_on: "2030-01-01", expires_on: "2030-01-31", max_uses: "", once_per_customer: true, min_purchase: "300", active: true }),
    ).toEqual({ code: "HOLA", description: null, discount_type: "fixed", discount_value: 15050, applies_to: "books", product_skus: [], starts_at: "2030-01-01T06:00:00.000Z", expires_at: "2030-02-01T05:59:59.000Z", max_uses: null, once_per_customer: true, min_purchase_cents: 30000, active: true });
  });
});

describe("Admin: Cupones", () => {
  it("lists with uses and status; creates a product-scoped coupon; API errors shown", async () => {
    let fail = true;
    const list = [coupon(), coupon({ id: 2, code: "VIEJO", expires_at: "2020-01-01T00:00:00Z", uses_count: 0, max_uses: null })];
    const { calls } = mockApi({
      "GET /admin/coupons": () => ({ data: gridPage(list, "coupons") }),
      "GET /admin/products": () => ({ data: { products: SITE.products } }),
      "POST /admin/coupons": (b) => (fail ? ((fail = false), { status: 409, data: { error: "errors.couponCodeTaken" } }) : (list.unshift(coupon({ id: 3, ...b, uses_count: 0 })), { status: 201, data: { coupon: list[0] } })),
    });
    renderApp(<Cupones />);
    expect(await screen.findByText("3 de 10 usos · Sin vencimiento")).toBeInTheDocument();
    expect(screen.getByText("Vencido", { selector: "span" })).toBeInTheDocument();
    // Used coupons can't be deleted from the UI (only deactivated).
    expect(screen.getAllByRole("button", { name: "Eliminar" })).toHaveLength(1);
    await userEvent.click(screen.getByRole("button", { name: /Nuevo cupón/ }));
    await userEvent.type(screen.getByLabelText("Código"), "bundle 50");
    expect(screen.getByLabelText("Código")).toHaveValue("BUNDLE50");
    await userEvent.type(screen.getByLabelText(/Porcentaje \(1 a 100\)/), "50");
    await userEvent.selectOptions(screen.getByLabelText("Aplica a"), "products");
    await userEvent.click(screen.getByRole("button", { name: "Edición Física" }));
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("Ya existe un cupón con ese código.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByLabelText("Código")).not.toBeInTheDocument());
    expect(calls.filter((c) => c.method === "POST").at(-1)!.body).toMatchObject({ code: "BUNDLE50", discount_value: 50, applies_to: "products", product_skus: ["book-physical"] });
    expect(await screen.findByText("BUNDLE50")).toBeInTheDocument();
  });

  it("deactivate keeps dates; delete asks first", async () => {
    let list = [coupon({ uses_count: 0, expires_at: "2031-01-01T05:59:59.000Z" })];
    const { calls } = mockApi({
      "GET /admin/coupons": () => ({ data: gridPage(list, "coupons") }),
      "GET /admin/products": () => ({ data: { products: SITE.products } }),
      "PUT /admin/coupons/1": (b) => ((list = [coupon({ ...b, uses_count: 0 })]), { data: { coupon: list[0] } }),
      "DELETE /admin/coupons/1": () => ((list = []), { data: { ok: true } }),
    });
    renderApp(<Cupones />);
    await userEvent.click(await screen.findByRole("button", { name: "Desactivar" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ active: false, expires_at: "2031-01-01T05:59:59.000Z" }));
    expect(await screen.findByText("Inactivo", { selector: "span" })).toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText("Aún no hay cupones.")).toBeInTheDocument();
  });

  it("editing a fixed coupon shows pesos, not centavos", async () => {
    mockApi({ "GET /admin/coupons": () => ({ data: gridPage([coupon({ discount_type: "fixed", discount_value: 15050 })], "coupons") }), "GET /admin/products": () => ({ data: { products: SITE.products } }) });
    renderApp(<Cupones />);
    await userEvent.click(await screen.findByRole("button", { name: "Editar" }));
    expect(screen.getByLabelText("Monto en pesos")).toHaveValue(150.5);
  });
});
