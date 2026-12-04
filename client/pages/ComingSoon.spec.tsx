import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToString } from "react-dom/server";
import "@/i18n";
import { mockApi } from "@/test/mockApi";
import { StaticRenderProvider } from "@/lib/staticRender";
import ComingSoon, { SECRET_TAPS, TAP_WINDOW_MS } from "./ComingSoon";
import PreviewBadge from "@/components/PreviewBadge";
import { renderComingSoon, comingSoonHead } from "@/entry-server";

const TYPED = `t-${Math.random().toString(36).slice(2)}`; // generated: nothing credential-like in the repo
const monogram = () => screen.getByRole("button", { name: "Silvia Mercado" });
const tapN = (n: number) => {
  for (let i = 0; i < n; i++) fireEvent.click(monogram());
};
const secretField = () => screen.queryByLabelText("Acceso anticipado", { selector: "input" });

let replace: ReturnType<typeof vi.fn>;
beforeEach(() => {
  replace = vi.fn();
  vi.stubGlobal("location", { ...window.location, href: "http://localhost/libro?utm=ig", search: "", replace, reload: vi.fn() });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("ComingSoon", () => {
  it("just the animation: Próximamente + small Silvia Mercado — no forms, links or API calls", () => {
    const { calls } = mockApi({});
    const { container } = render(<ComingSoon />);
    expect(screen.getByRole("heading", { level: 1, name: "Próximamente" })).toBeInTheDocument();
    expect(screen.getByText("Silvia Mercado")).toBeInTheDocument();
    expect(container.querySelectorAll("form, input, a")).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });

  it(`${SECRET_TAPS - 1} taps do nothing; the ${SECRET_TAPS}th reveals the secret field; ${SECRET_TAPS} more hide it`, () => {
    mockApi({});
    render(<ComingSoon />);
    tapN(SECRET_TAPS - 1);
    expect(secretField()).toBeNull();
    tapN(1);
    expect(secretField()).toBeInTheDocument();
    expect(secretField()).toHaveFocus();
    tapN(SECRET_TAPS);
    return waitFor(() => expect(secretField()).toBeNull());
  });

  it("slow taps don't add up (the count resets after the window)", () => {
    mockApi({});
    const now = vi.spyOn(Date, "now");
    render(<ComingSoon />);
    let t = 1_000_000;
    for (let i = 0; i < SECRET_TAPS + 2; i++) {
      now.mockReturnValue((t += TAP_WINDOW_MS + 1));
      fireEvent.click(monogram());
    }
    expect(secretField()).toBeNull();
    now.mockRestore();
  });

  it("keyboard users can open it too (Enter on the monogram), and Escape closes it", async () => {
    mockApi({});
    render(<ComingSoon />);
    monogram().focus();
    for (let i = 0; i < SECRET_TAPS; i++) await userEvent.keyboard("{Enter}");
    expect(secretField()).toBeInTheDocument();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(secretField()).toBeNull());
  });

  it("empty password is caught locally; wrong one shows the API error and clears the field", async () => {
    const { calls } = mockApi({ "POST /coming-soon/unlock": () => ({ status: 401, data: { error: "errors.previewPassword" } }) });
    render(<ComingSoon />);
    tapN(SECRET_TAPS);
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("Escribe la contraseña.")).toBeInTheDocument();
    expect(calls).toHaveLength(0);
    await userEvent.type(secretField()!, "mal");
    await userEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("Contraseña incorrecta.")).toBeInTheDocument();
    expect(secretField()).toHaveValue("");
    expect(secretField()).toHaveAttribute("aria-invalid", "true");
    expect(replace).not.toHaveBeenCalled();
  });

  it("too many attempts get a friendly message", async () => {
    mockApi({ "POST /coming-soon/unlock": () => ({ status: 429, data: { error: "errors.tooManyRequests" } }) });
    render(<ComingSoon />);
    tapN(SECRET_TAPS);
    await userEvent.type(secretField()!, "x{Enter}");
    expect(await screen.findByText("Demasiados intentos. Espera unos minutos.")).toBeInTheDocument();
  });

  it("right password → welcome → reloads the same URL into the real site", async () => {
    const { calls } = mockApi({ "POST /coming-soon/unlock": () => ({ data: { ok: true } }) });
    render(<ComingSoon />);
    tapN(SECRET_TAPS);
    await userEvent.type(secretField()!, `${TYPED}{Enter}`);
    expect(await screen.findByText(/Bienvenida/)).toBeInTheDocument();
    expect(calls[0]).toMatchObject({ method: "POST", url: "/coming-soon/unlock", body: { password: TYPED } });
    await waitFor(() => expect(replace).toHaveBeenCalledWith("http://localhost/libro?utm=ig"), { timeout: 2000 });
  });

  it("prerendered HTML is fully visible (no opacity:0) and carries the boot marker + noindex", () => {
    const html = renderComingSoon();
    expect(html).toContain("Próximamente");
    expect(html).toContain("Silvia Mercado");
    expect(html).not.toMatch(/opacity:\s*0[;"]/);
    const head = comingSoonHead();
    expect(head).toContain('<meta name="sm-coming-soon" content="1" />');
    expect(head).toContain('content="noindex, nofollow"');
    expect(head).toContain('<meta property="og:image" content="https://silviamercadofinanzas.com/images/og-silvia-mercado.jpg" />');
    expect(renderToString(<StaticRenderProvider><ComingSoon /></StaticRenderProvider>)).not.toContain("Acceso anticipado");
  });
});

describe("PreviewBadge", () => {
  it("hidden for normal visitors and when the API can't be reached", async () => {
    const { calls } = mockApi({ "GET /coming-soon/status": () => ({ data: { enabled: false, unlocked: false } }) });
    const { container } = render(<PreviewBadge />);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
    mockApi({});
    const second = render(<PreviewBadge />);
    await act(async () => undefined);
    expect(second.container).toBeEmptyDOMElement();
  });

  it("previewers see it and can lock the site again", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const { calls } = mockApi({ "GET /coming-soon/status": () => ({ data: { enabled: true, unlocked: true } }), "POST /coming-soon/lock": () => ({ data: { ok: true } }) });
    render(<PreviewBadge />);
    expect(await screen.findByText("Vista previa")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: /Cerrar/ }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(["GET /coming-soon/status", "POST /coming-soon/lock"]);
  });
});

describe("api client", () => {
  it("a 503 errors.comingSoon reloads into the teaser once (never in a loop); other errors don't", async () => {
    const reload = vi.fn();
    vi.stubGlobal("location", { ...window.location, reload });
    const { api } = await import("@/lib/api");
    const axios = (await import("axios")).default;
    const fail = (status: number, error: string) => {
      const err: any = new Error("x");
      err.isAxiosError = true;
      err.response = { status, data: { error } };
      return err;
    };
    // Exercise the registered interceptor directly.
    const handler = (api.interceptors.response as any).handlers.find((h: any) => h?.rejected).rejected;
    await expect(handler(fail(500, "errors.server"))).rejects.toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    sessionStorage.clear();
    await expect(handler(fail(503, "errors.comingSoon"))).rejects.toBeTruthy();
    expect(reload).toHaveBeenCalledTimes(1);
    // Never a loop: a second 503 within a minute doesn't reload again.
    await expect(handler(fail(503, "errors.comingSoon"))).rejects.toBeTruthy();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(axios.isAxiosError(fail(503, "x"))).toBe(true);
  });
});
