import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Ebook, EbookReader } from "@shared/api";
import { renderApp } from "@/test/render";
import { SITE, adminSignedIn, mockApi, siteState } from "@/test/mockApi";
import CuentaLibros from "./cuenta/Libros";
import CuentaLector from "./cuenta/Lector";
import Acceso from "./Acceso";
import AdminLibros, { AdminLibroLector } from "./admin/Libros";
import CuentaPedidos from "./cuenta/Pedidos";
import { order } from "@/test/mockApi";

// pdf.js needs a real browser (canvas + worker): covered end-to-end in e2e/ebooks.spec.ts.
vi.mock("@/components/reader/BookReader", () => ({
  BookReader: (p: { title: string; dataUrl: string; watermark: string; initialPage: number; allowDownload: boolean; onPage?: (n: number) => void }) => (
    <div data-testid="reader" data-url={p.dataUrl} data-page={p.initialPage} data-download={String(p.allowDownload)}>
      {p.title} · {p.watermark}
      <button type="button" onClick={() => p.onPage?.(12)}>ir</button>
    </div>
  ),
}));
vi.mock("@/lib/pdfRange", () => ({ countPages: vi.fn().mockResolvedValue(220) }));
afterEach(() => vi.restoreAllMocks());

const book = (over: Partial<Ebook> = {}): Ebook => ({ id: 3, slug: "finanzas-felices", title: "Finanzas Felices", subtitle: null, cover_url: null, pages: 220, bytes: 24_000_000, has_file: true, allow_download: false, active: true, product_ids: [1], readers: 2, updated_at: "2030-01-01T00:00:00Z", ...over });
const reader = (over: Partial<EbookReader> = {}): EbookReader => ({ access_id: 9, user_id: 7, email: "ana@example.com", name: "Ana López", source: "purchase", order_number: "SM-ABC123", created_at: "2030-01-01T00:00:00Z", last_read_at: "2030-01-02T00:00:00Z", last_page: 40, devices: 3, revoked: false, ...over });

describe("Mis libros", () => {
  it("lists books with progress; empty state invites to the shop", async () => {
    mockApi({ "GET /account/ebooks": () => ({ data: { ebooks: [{ slug: "finanzas-felices", title: "Finanzas Felices", subtitle: "Edición 2025", cover_url: null, pages: 200, allow_download: false, last_page: 50, last_read_at: "2030-01-02T00:00:00Z" }] } }) });
    const v = renderApp(<CuentaLibros />);
    expect(await screen.findByRole("link", { name: /Finanzas Felices/ })).toHaveAttribute("href", "/cuenta/libros/finanzas-felices");
    expect(screen.getByText(/Página 50 de 200/)).toBeInTheDocument();
    expect(screen.getByText(/Seguir leyendo/)).toBeInTheDocument();
    v.unmount();
    mockApi({ "GET /account/ebooks": () => ({ data: { ebooks: [] } }) });
    renderApp(<CuentaLibros />);
    expect(await screen.findByText("Aún no tienes libros digitales.")).toBeInTheDocument();
  });

  it("the reader opens at the last page with the buyer's stamp; progress is saved", async () => {
    const { calls } = mockApi({
      "GET /account/ebooks/finanzas-felices": () => ({ data: { slug: "finanzas-felices", title: "Finanzas Felices", subtitle: null, cover_url: null, pages: 200, allow_download: true, last_page: 50, last_read_at: null, bytes: 1000, chunk: 500, watermark: "Ana López · ana@example.com" } }),
      "PUT /account/ebooks/finanzas-felices/progress": () => ({ data: { ok: true } }),
    });
    renderApp(<CuentaLector />, { url: "/cuenta/libros/finanzas-felices", path: "/cuenta/libros/:slug" });
    const r = await screen.findByTestId("reader");
    expect(r).toHaveAttribute("data-url", "/api/account/ebooks/finanzas-felices/data");
    expect(r).toHaveAttribute("data-page", "50");
    expect(r).toHaveAttribute("data-download", "true");
    expect(r).toHaveTextContent("Ana López · ana@example.com");
    await userEvent.click(screen.getByRole("button", { name: "ir" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toEqual({ page: 12 }));
  });

  it("device limit explains what to do", async () => {
    mockApi({ "GET /account/ebooks/:slug": () => ({ status: 403, data: { error: "errors.deviceLimit" } }) });
    renderApp(<CuentaLector />, { url: "/cuenta/libros/x", path: "/cuenta/libros/:slug" });
    expect(await screen.findByText("Llegaste al límite de 3 dispositivos para este libro.")).toBeInTheDocument();
    expect(screen.getByText(/liberamos uno/)).toBeInTheDocument();
  });
});

describe("Email link (/acceso/:token)", () => {
  it("redeems the link once and opens the book", async () => {
    const assign = vi.fn();
    Object.defineProperty(window, "location", { value: { ...window.location, assign }, configurable: true });
    const { calls } = mockApi({ "POST /auth/link": () => ({ data: { redirect: "/cuenta/libros/finanzas-felices" } }) });
    renderApp(<Acceso />, { url: "/acceso/tok123", path: "/acceso/:token" });
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/cuenta/libros/finanzas-felices"));
    expect(calls.filter((c) => c.url === "/auth/link")).toHaveLength(1);
    expect(calls[0].body).toEqual({ token: "tok123" });
  });

  it("a used / expired link offers to sign in", async () => {
    mockApi({ "POST /auth/link": () => ({ status: 400, data: { error: "errors.linkExpired" } }) });
    renderApp(<Acceso />, { url: "/acceso/x", path: "/acceso/:token" });
    expect(await screen.findByText("Este enlace ya se usó o venció")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Entrar con mi correo" })).toHaveAttribute("href", "/entrar?next=/cuenta/libros");
  });
});

describe("Admin: Libros digitales", () => {
  it("lists books; new book: upload the PDF (pages counted), link products, save; past buyers notice", async () => {
    let list = [book()];
    const { calls } = mockApi({
      "GET /admin/ebooks": () => ({ data: { ebooks: list } }),
      "POST /admin/ebooks/upload-token": () => ({ data: { mode: "direct", pathname: "ebooks/abcdefghijklmnopqrstuv.pdf", url: "/admin/ebooks/upload?path=ebooks%2Fabcdefghijklmnopqrstuv.pdf" } }),
      "PUT /admin/ebooks/upload": () => ({ data: { ok: true } }),
      "POST /admin/ebooks": (b) => {
        list = [...list, book({ id: 4, title: b.title, slug: "nuevo" })];
        return { status: 201, data: { ebook: list[1], granted: 3 } };
      },
    });
    renderApp(<AdminLibros />, { state: { ...adminSignedIn(), ...siteState() } as any });
    expect(await screen.findByText("Finanzas Felices")).toBeInTheDocument();
    expect(screen.getByText(/Lo desbloquea: /)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Vista previa/ })).toHaveAttribute("href", "/admin/libros/3/leer");
    await userEvent.click(screen.getByRole("button", { name: /Nuevo libro/ }));
    const dlg = screen.getByRole("dialog", { name: "Nuevo libro" });
    await userEvent.upload(within(dlg).getByLabelText("Sube el PDF del libro"), new File(["%PDF-1.7"], "Mi_libro_nuevo.pdf", { type: "application/pdf" }));
    expect(await within(dlg).findByText("Mi_libro_nuevo.pdf")).toBeInTheDocument();
    expect(within(dlg).getByLabelText("Título")).toHaveValue("Mi libro nuevo");
    await userEvent.click(within(dlg).getByLabelText(SITE.products[0].name));
    await userEvent.click(within(dlg).getByLabelText(/Permitir descarga/));
    await userEvent.click(within(dlg).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url === "/admin/ebooks")!.body).toMatchObject({ title: "Mi libro nuevo", file_path: "ebooks/abcdefghijklmnopqrstuv.pdf", pages: 220, allow_download: true, active: true, product_ids: [SITE.products[0].id] }));
    expect(calls.find((c) => c.method === "PUT" && c.url === "/admin/ebooks/upload")).toBeTruthy();
    expect(await screen.findByText(/3 compradoras anteriores ya tienen acceso/)).toBeInTheDocument();
  });

  it("a non-PDF is refused; API errors show in the form", async () => {
    mockApi({ "GET /admin/ebooks": () => ({ data: { ebooks: [book()] } }), "PUT /admin/ebooks/3": () => ({ status: 409, data: { error: "errors.slugTaken" } }) });
    renderApp(<AdminLibros />, { state: { ...adminSignedIn(), ...siteState() } as any });
    await userEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const dlg = screen.getByRole("dialog", { name: "Editar libro" });
    fireEvent.change(within(dlg).getByLabelText("Sube el PDF del libro"), { target: { files: [new File(["x"], "foto.jpg", { type: "image/jpeg" })] } });
    expect(await within(dlg).findByText("Sube un archivo PDF válido.")).toBeInTheDocument();
    await userEvent.click(within(dlg).getByRole("button", { name: "Guardar" }));
    expect(await within(dlg).findByText(/dirección ya está en uso|ya existe|en uso/i)).toBeInTheDocument();
  });

  it("readers: search, grant by email, reset devices, revoke (asks first) and restore", async () => {
    let rows = [reader(), reader({ access_id: 10, email: "beto@example.com", name: "", source: "grant", order_number: null, last_read_at: null, devices: 0 })];
    const { calls } = mockApi({
      "GET /admin/ebooks": () => ({ data: { ebooks: [book()] } }),
      "GET /admin/ebooks/3/readers": () => ({ data: { readers: rows } }),
      "POST /admin/ebooks/3/readers": (b) => ((rows = [reader({ access_id: 11, email: b.email, source: "grant" }), ...rows]), { status: 201, data: { readers: rows } }),
      "POST /admin/ebooks/3/readers/9/reset-devices": () => ((rows = rows.map((r) => (r.access_id === 9 ? { ...r, devices: 0 } : r))), { data: { readers: rows } }),
      "POST /admin/ebooks/3/readers/9/revoke": () => ((rows = rows.map((r) => (r.access_id === 9 ? { ...r, revoked: true } : r))), { data: { readers: rows } }),
      "POST /admin/ebooks/3/readers/9/restore": () => ((rows = rows.map((r) => (r.access_id === 9 ? { ...r, revoked: false } : r))), { data: { readers: rows } }),
    });
    renderApp(<AdminLibros />, { state: { ...adminSignedIn(), ...siteState() } as any });
    await userEvent.click(await screen.findByRole("button", { name: /2 lectores/ }));
    const dlg = screen.getByRole("dialog", { name: "Lectores de Finanzas Felices" });
    expect(await within(dlg).findByText("Ana López")).toBeInTheDocument();
    expect(within(dlg).getByText(/compra SM-ABC123 · pág. 40/)).toBeInTheDocument();
    expect(within(dlg).getByText(/acceso manual · aún no lo abre/)).toBeInTheDocument();
    await userEvent.type(within(dlg).getByLabelText("Buscar por correo, nombre o pedido…"), "beto");
    expect(within(dlg).queryByText("Ana López")).toBeNull();
    await userEvent.clear(within(dlg).getByLabelText("Buscar por correo, nombre o pedido…"));
    await userEvent.type(within(dlg).getByLabelText("Dar acceso por correo"), "regalo@example.com");
    await userEvent.click(within(dlg).getByRole("button", { name: "Dar acceso" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST" && c.url === "/admin/ebooks/3/readers")!.body).toEqual({ email: "regalo@example.com", notify: true }));
    const ana = within(dlg).getAllByRole("listitem").find((li) => li.textContent?.includes("ana@example.com"))!;
    await userEvent.click(within(ana).getByRole("button", { name: /Reiniciar dispositivos/ }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe("/admin/ebooks/3/readers/9/reset-devices"));
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    const ana2 = () => within(dlg).getAllByRole("listitem").find((li) => li.textContent?.includes("ana@example.com"))!;
    await userEvent.click(within(ana2()).getByRole("button", { name: "Quitar acceso" }));
    expect(calls.some((c) => c.url.endsWith("/revoke"))).toBe(false);
    await userEvent.click(within(ana2()).getByRole("button", { name: "Quitar acceso" }));
    expect(await within(ana2()).findByText("Sin acceso")).toBeInTheDocument();
    await userEvent.click(within(ana2()).getByRole("button", { name: "Devolver acceso" }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe("/admin/ebooks/3/readers/9/restore"));
  });

  it("admin preview opens the reader on the admin data endpoint", async () => {
    mockApi({ "GET /admin/ebooks": () => ({ data: { ebooks: [book()] } }) });
    renderApp(<AdminLibroLector />, { url: "/admin/libros/3/leer", path: "/admin/libros/:id/leer", state: adminSignedIn() as any });
    expect(await screen.findByTestId("reader")).toHaveAttribute("data-url", "/api/admin/ebooks/3/data");
  });
});

describe("more book paths", () => {
  it("Mis pedidos links a bought book to the reader (no file downloads)", async () => {
    mockApi({ "GET /me/orders": () => ({ data: { orders: [order({ downloads: [], ebooks: [{ slug: "finanzas-felices", title: "Finanzas Felices" }] })] } }) });
    renderApp(<CuentaPedidos />);
    expect(await screen.findByRole("link", { name: /Leer Finanzas Felices/ })).toHaveAttribute("href", "/cuenta/libros/finanzas-felices");
  });

  it("admin: cover upload sets the cover; list errors show", async () => {
    const media = { id: 1, src: "https://blob.test/c-w1200.webp", srcset: "", width: 1200, height: 1600, alt: "x", og_url: null };
    const { calls } = mockApi({ "GET /admin/ebooks": () => ({ data: { ebooks: [book()], storage: "public" } }), "POST /admin/media": () => ({ status: 201, data: { media } }), "PUT /admin/ebooks/3": () => ({ data: { ebook: book(), granted: 0 } }) });
    renderApp(<AdminLibros />, { state: { ...adminSignedIn(), ...siteState() } as any });
    expect(await screen.findByText(/almacenamiento público/)).toBeInTheDocument();
    await userEvent.click(await screen.findByRole("button", { name: "Editar" }));
    const dlg = screen.getByRole("dialog", { name: "Editar libro" });
    await userEvent.upload(within(dlg).getByLabelText("Subir portada"), new File([new Uint8Array(50)], "portada.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(dlg.querySelector('img[src="https://blob.test/c-w1200.webp"]')).not.toBeNull());
    await userEvent.click(within(dlg).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ cover_url: media.src }));
    expect(await screen.findByText("Libro guardado.")).toBeInTheDocument();
  });

  it("list / reader errors", async () => {
    mockApi({ "GET /admin/ebooks": () => ({ status: 500, data: { error: "errors.server" } }), "GET /account/ebooks": () => ({ status: 500, data: { error: "errors.server" } }), "GET /account/ebooks/:slug": () => ({ status: 500, data: { error: "errors.server" } }) });
    const a = renderApp(<AdminLibros />, { state: { ...adminSignedIn(), ...siteState() } as any });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    a.unmount();
    const b = renderApp(<CuentaLibros />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    b.unmount();
    renderApp(<CuentaLector />, { url: "/cuenta/libros/x", path: "/cuenta/libros/:slug" });
    expect(await screen.findByText("No pudimos abrir el libro. Intenta de nuevo.")).toBeInTheDocument();
    mockApi({ "GET /admin/ebooks": () => ({ data: { ebooks: [] } }) });
  });

  it("admin preview of a missing book", async () => {
    mockApi({ "GET /admin/ebooks": () => ({ data: { ebooks: [] } }) });
    renderApp(<AdminLibroLector />, { url: "/admin/libros/3/leer", path: "/admin/libros/:id/leer", state: adminSignedIn() as any });
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });
});
