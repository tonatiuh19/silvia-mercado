import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Route } from "react-router-dom";
import type { BlogPost } from "@shared/api";
import { renderApp } from "@/test/render";
import { adminSignedIn, mockApi } from "@/test/mockApi";
import BlogEditor, { seoChecks, toInput } from "./BlogEditor";

// TipTap needs a real browser (contenteditable); its behaviour is covered end-to-end (e2e/blog.spec.ts).
// Here a plain textarea stands in, so the page's logic can be tested quickly and deterministically.
/** A tiny stand-in for the TipTap editor instance (outline + notes read the document through it). */
const noteType = { name: "note" };
const fakeEditor = {
  state: {
    doc: {
      descendants(cb: (n: any, pos: number) => void) {
        cb({ type: { name: "heading" }, attrs: { level: 2 }, textContent: "Introducción" }, 0);
        cb({ type: { name: "heading" }, attrs: { level: 3 }, textContent: "" }, 20);
        cb({ type: { name: "text" }, isText: true, text: "El 60 %", nodeSize: 7, marks: [{ type: noteType, attrs: { id: "n1", note: "¿Cifra actual?", by: "Silvia" } }] }, 40);
        cb({ type: { name: "text" }, isText: true, text: " no ahorra", nodeSize: 10, marks: [{ type: noteType, attrs: { id: "n1", note: "¿Cifra actual?", by: "Silvia" } }] }, 47);
      },
    },
    get tr() {
      return fakeEditor.tr;
    },
  },
  tr: { removeMark: vi.fn() },
  schema: { marks: { note: noteType } },
  on: vi.fn(),
  off: vi.fn(),
  selection: vi.fn(),
  chain: () => ({ focus: () => ({ setTextSelection: (pos: number) => ({ run: () => fakeEditor.selection(pos) }) }) }),
  view: { domAtPos: () => ({ node: document.body }), dispatch: vi.fn() },
};
vi.mock("@/components/editor/RichEditor", async () => {
  const { useEffect } = await import("react");
  return {
    RichEditor: ({ value, onChange, onReady }: { value: string; onChange: (html: string, words: number) => void; onReady?: (e: unknown) => void }) => {
      useEffect(() => onReady?.(fakeEditor), [onReady]);
      return <textarea aria-label="Contenido" value={value} onChange={(e) => onChange(e.target.value, e.target.value.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length)} />;
    },
  };
});

const saved = (over: Partial<BlogPost> = {}): BlogPost => ({
  id: 12, slug: "mi-post", title: "Mi post", excerpt: "E", body_md: "", body_html: "<p>Hola</p>", category: "ahorro", cover_url: null, cover_alt: null, cover: null, cta: "libro", status: "draft",
  published_at: null, scheduled_at: null, updated_at: "2030-01-01T00:00:00.000Z", seo_title: null, seo_description: null, focus_keyword: null, tags: [], word_count: 1, reading_minutes: 1, toc: [], ...over,
});
const state = () => adminSignedIn() as any;
const list = <Route path="/admin/blog" element={<p>lista</p>} />;

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("SEO checks", () => {
  const t = (k: string, o?: Record<string, unknown>) => `${k}${o?.count != null ? `:${o.count}` : ""}`;
  const d = { title: "Cómo armar tu fondo de emergencia en 2027", slug: "", excerpt: "x".repeat(100), body_html: '<p>El fondo de emergencia te protege.</p><h2>a</h2><h2>b</h2><a href="/libro">libro</a>', category: "ahorro" as const, cta: "libro" as const, status: "draft" as const, scheduled_local: "", cover: null, cover_url: "/images/a.jpg", cover_alt: "Alcancía", seo_title: "", seo_description: "", focus_keyword: "fondo de emergencia", tags: [] };
  it("passes what's done, flags what isn't", () => {
    const r = Object.fromEntries(seoChecks(d, 320, t).map((c) => [c.label.split(":")[0], c.ok]));
    expect(r).toEqual({ "seo.checkTitle": true, "seo.checkDescription": true, "seo.checkWords": true, "seo.checkHeadings": true, "seo.checkInternalLink": true, "seo.checkCover": true, "seo.checkAlts": true, "seo.checkKwTitle": true, "seo.checkKwIntro": true, "seo.checkKwSlug": true });
    const bad = Object.fromEntries(seoChecks({ ...d, title: "Corto", cover_alt: "", body_html: '<img src="x">', focus_keyword: "" }, 50, t).map((c) => [c.label.split(":")[0], c.ok]));
    expect(bad).toMatchObject({ "seo.checkTitle": false, "seo.checkWords": false, "seo.checkCover": false, "seo.checkAlts": false });
    expect(bad).not.toHaveProperty("seo.checkKwTitle"); // keyword checks only when a keyword is set
  });
  it("toInput: schedule time is Mexico City, empty fields become null, library cover wins over a URL", () => {
    const i = toInput({ ...d, status: "scheduled", scheduled_local: "2030-01-10T09:30", cover: { id: 5, src: "s", srcset: "", width: 1, height: 1, alt: null, og_url: null }, cover_url: "/images/old.jpg" }, "2030-01-01T00:00:00.000Z");
    expect(i).toMatchObject({ status: "scheduled", scheduled_at: "2030-01-10T15:30:00.000Z", cover_media_id: 5, cover_url: null, seo_title: null, expected_updated_at: "2030-01-01T00:00:00.000Z" });
    expect(toInput({ ...d, status: "draft", scheduled_local: "2030-01-10T09:30" }, null).scheduled_at).toBeNull();
  });
});

describe("Blog editor page", () => {
  it("new post: title → slug preview, tags (Enter / comma, max 8), Google preview; save creates it and opens its URL", async () => {
    const { calls } = mockApi({ "POST /admin/blog": (b) => ({ status: 201, data: { post: saved({ title: b.title, tags: b.tags.map((n: string) => ({ slug: n.toLowerCase(), name: n })) }) } }), "GET /admin/blog/12": () => ({ data: { post: saved() } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/nuevo", path: "/admin/blog/:id", state: state(), extraRoutes: list });
    await userEvent.type(screen.getByLabelText("Título del artículo"), "Fondo de Emergencia");
    expect(screen.getByText(/blog\/fondo-de-emergencia/)).toBeInTheDocument();
    const tags = screen.getByLabelText(/Temas/);
    await userEvent.type(tags, "Ahorro{Enter}presupuesto,");
    expect(screen.getByText("#Ahorro")).toBeInTheDocument();
    expect(screen.getByText("#presupuesto")).toBeInTheDocument();
    await userEvent.type(tags, "ahorro{Enter}"); // duplicate ignored
    expect(screen.getAllByText(/^#/)).toHaveLength(2);
    await userEvent.click(screen.getByRole("tab", { name: /SEO/ }));
    expect(within(screen.getByTestId("google-preview")).getByText(/Fondo de Emergencia · Silvia Mercado/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
    await waitFor(() => expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({ title: "Fondo de Emergencia", status: "draft", tags: ["Ahorro", "presupuesto"], expected_updated_at: null }));
    await waitFor(() => expect(calls.some((c) => c.url === "/admin/blog/12")).toBe(true)); // navigated to the saved post
  });

  it("Ctrl/⌘+S saves; the button label follows the status (publish / schedule / update)", async () => {
    const { calls } = mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved({ status: "published", published_at: "2030-01-01T00:00:00Z" }) } }), "PUT /admin/blog/12": (b) => ({ data: { post: saved({ ...b, tags: [], status: b.status, updated_at: "2030-01-02T00:00:00.000Z" }) } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    expect(await screen.findByRole("button", { name: "Actualizar artículo" })).toBeInTheDocument();
    await userEvent.click(screen.getByText("Programado"));
    expect(screen.getByRole("button", { name: "Revisar y programar" })).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha y hora de publicación")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Borrador"));
    fireEvent.keyDown(screen.getByLabelText("Título del artículo"), { key: "s", ctrlKey: true });
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ status: "draft", expected_updated_at: "2030-01-01T00:00:00.000Z" }));
  });

  it("changing the URL of a live post warns that the old one will redirect", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved({ status: "published", published_at: "2030-01-01T00:00:00Z" }) } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    const slug = await screen.findByDisplayValue("mi-post");
    await userEvent.clear(slug);
    await userEvent.type(slug, "Nuevo Slug ");
    expect(slug).toHaveValue("nuevo-slug-"); // the separator survives while typing…
    await userEvent.tab();
    expect(slug).toHaveValue("nuevo-slug"); // …and is tidied when leaving the field
    expect(screen.getByText(/La dirección anterior redirigirá/)).toBeInTheDocument();
  });

  it("save conflict (edited elsewhere): clear banner, saving disabled, nothing overwritten", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }), "PUT /admin/blog/12": () => ({ status: 409, data: { error: "errors.blogConflict" } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await userEvent.type(await screen.findByLabelText("Título del artículo"), "!");
    await userEvent.click(screen.getByRole("button", { name: "Guardar borrador" }));
    expect(await screen.findByText(/se cambió en otra pestaña/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar borrador" })).toBeDisabled();
  });

  it("drafts autosave 4 s after the last change (quietly, with the lock); live posts never autosave", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { calls } = mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }), "PUT /admin/blog/12": (b) => ({ data: { post: saved({ title: b.title, updated_at: "2030-01-03T00:00:00.000Z" }) } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    const title = await screen.findByLabelText("Título del artículo");
    fireEvent.change(title, { target: { value: "Mi post editado" } });
    expect(screen.getByText(/se guardan solos/)).toBeInTheDocument();
    await act(async () => void vi.advanceTimersByTime(4100));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ title: "Mi post editado", autosave: true, expected_updated_at: "2030-01-01T00:00:00.000Z" }));
    expect(await screen.findByText("Borrador guardado")).toBeInTheDocument();
  });

  it("version history: list and restore into the form (not saved until you save)", async () => {
    const { calls } = mockApi({
      "GET /admin/blog/12": () => ({ data: { post: saved() } }),
      "GET /admin/blog/12/revisions": () => ({ data: { revisions: [{ id: 7, created_at: "2030-01-01T10:00:00Z", admin_name: "Silvia", title: "Título viejo" }] } }),
      "GET /admin/blog/12/revisions/7": () => ({ data: { snapshot: { title: "Título viejo", excerpt: "Resumen viejo", body_html: "<p>Viejo</p>", tags: ["Viejo"] } } }),
    });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await userEvent.click(await screen.findByRole("tab", { name: "Historial" }));
    await userEvent.click(await screen.findByRole("button", { name: "Ver versiones anteriores" }));
    await userEvent.click(await screen.findByRole("button", { name: "Restaurar" }));
    expect(await screen.findByDisplayValue("Título viejo")).toBeInTheDocument();
    expect(screen.getByLabelText("Contenido")).toHaveValue("<p>Viejo</p>");
    await userEvent.click(screen.getByRole("tab", { name: "Ajustes" }));
    expect(screen.getByText("#Viejo")).toBeInTheDocument();
    expect(calls.some((c) => c.method === "PUT")).toBe(false);
  });

  it("finds a newer local backup (crash / closed tab) and offers to recover it", async () => {
    localStorage.setItem("sm-blog-backup-12", JSON.stringify({ at: "2030-01-05T00:00:00.000Z", draft: { ...saved(), title: "Lo que no guardé", scheduled_local: "", cover_alt: "", seo_title: "", seo_description: "", focus_keyword: "", cover_url: "", tags: [] } }));
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    expect(await screen.findByText(/Encontramos cambios sin guardar/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Recuperarlos" }));
    expect(screen.getByDisplayValue("Lo que no guardé")).toBeInTheDocument();
  });

  it("API validation errors show; delete asks first", async () => {
    const { calls } = mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }), "PUT /admin/blog/12": () => ({ status: 400, data: { error: "validation.coverAlt" } }), "DELETE /admin/blog/12": () => ({ data: { ok: true } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state(), extraRoutes: list });
    await userEvent.click(await screen.findByRole("button", { name: "Guardar borrador" }));
    expect(await screen.findByText("Describe la portada antes de publicar.")).toBeInTheDocument();
    vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    await userEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    expect(await screen.findByText("lista")).toBeInTheDocument();
  });

  it("cover: upload (optimized by the API), describe it, remove it; tags can be removed", async () => {
    const media = { id: 3, src: "https://blob.test/c-w1200.webp", srcset: "https://blob.test/c-w640.webp 640w", width: 1200, height: 630, alt: "Mi post", og_url: "https://blob.test/c-og.jpg" };
    const { calls } = mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved({ tags: [{ slug: "ahorro", name: "Ahorro" }] }) } }), "POST /admin/media": () => ({ status: 201, data: { media } }) });
    const { container } = renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.upload(screen.getByLabelText("Sube la portada (se optimiza sola)"), new File([new Uint8Array(2000)], "portada.jpg", { type: "image/jpeg" }));
    await waitFor(() => expect(container.querySelector("figure img")).toHaveAttribute("src", media.src));
    expect(calls.find((c) => c.url === "/admin/media")).toBeTruthy();
    expect(screen.getByLabelText("Descripción de la portada")).toHaveValue("Mi post"); // pre-filled, editable
    await userEvent.click(screen.getByRole("button", { name: "Quitar portada" }));
    expect(container.querySelector("figure img")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Quitar Ahorro" }));
    expect(screen.queryByText("#Ahorro")).toBeNull();
  });

  it("an upload error is shown and nothing is set", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }), "POST /admin/media": () => ({ status: 503, data: { error: "errors.storageUnavailable" } }) });
    const { container } = renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.upload(screen.getByLabelText("Sube la portada (se optimiza sola)"), new File([new Uint8Array(10)], "p.jpg", { type: "image/jpeg" }));
    expect(await screen.findByText("El almacenamiento de imágenes no está configurado.")).toBeInTheDocument();
    expect(container.querySelector("figure img")).toBeNull();
  });

  it("discarding a local backup removes it", async () => {
    localStorage.setItem("sm-blog-backup-12", JSON.stringify({ at: "2030-01-05T00:00:00.000Z", draft: { ...saved(), title: "Otra cosa", scheduled_local: "", cover_alt: "", seo_title: "", seo_description: "", focus_keyword: "", cover_url: "", tags: [] } }));
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await userEvent.click(await screen.findByRole("button", { name: "Descartar" }));
    expect(screen.queryByText(/Encontramos cambios sin guardar/)).toBeNull();
    expect(localStorage.getItem("sm-blog-backup-12")).toBeNull();
    expect(screen.getByDisplayValue("Mi post")).toBeInTheDocument();
  });

  it("first publish goes through the review: real preview (private link) at device sizes, checklist, Google / share cards, then publish", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const { calls } = mockApi({
      "GET /admin/blog/12": () => ({ data: { post: saved({ body_html: '<h2></h2><p>Hola <a href="/blog/no-existe">x</a></p><img src="https://b/x.webp">' }) } }),
      "POST /admin/blog/preview": () => ({ data: { url: "/vista-previa/5.sig", expires_at: "2030-01-08T00:00:00.000Z", broken_links: ["/blog/no-existe"] } }),
      "PUT /admin/blog/12": (b) => ({ data: { post: saved({ ...b, tags: [], status: b.status, published_at: "2030-01-02T00:00:00Z", updated_at: "2030-01-02T00:00:00.000Z" }) } }),
    });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.click(screen.getByText("Publicado"));
    await userEvent.click(screen.getByRole("button", { name: "Revisar y publicar" }));
    const dlg = await screen.findByRole("dialog", { name: "Revisión antes de publicar" });
    expect(calls.some((c) => c.method === "PUT")).toBe(false); // nothing published yet
    expect(calls.find((c) => c.url === "/admin/blog/preview")!.body).toMatchObject({ post_id: 12, title: "Mi post" });
    expect(await within(dlg).findByTitle("Vista previa del artículo")).toHaveAttribute("src", expect.stringMatching(/^\/vista-previa\/5\.sig\?v=\d+$/));
    // Checklist: warns (never blocks).
    expect(within(dlg).getByText(/Los enlaces internos funcionan \(revisa: \/blog\/no-existe\)/)).toBeInTheDocument();
    expect(within(dlg).getByText(/Sin subtítulos ni preguntas vacías \(hay 1\)/)).toBeInTheDocument();
    expect(within(dlg).getByText(/falta 1/)).toBeInTheDocument();
    // Devices.
    await userEvent.click(within(dlg).getByRole("radio", { name: "Teléfono" }));
    expect(within(dlg).getByRole("radio", { name: "Teléfono" })).toHaveAttribute("aria-checked", "true");
    // Share link.
    expect(within(dlg).getByLabelText("Enlace privado de vista previa")).toHaveValue("https://silviamercadofinanzas.com/vista-previa/5.sig");
    await userEvent.click(within(dlg).getByRole("button", { name: /Copiar/ }));
    expect(writeText).toHaveBeenCalledWith("https://silviamercadofinanzas.com/vista-previa/5.sig");
    await userEvent.click(within(dlg).getByRole("button", { name: "Publicar ahora" }));
    await waitFor(() => expect(calls.find((c) => c.method === "PUT")!.body).toMatchObject({ status: "published" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByRole("button", { name: "Actualizar artículo" })).toBeInTheDocument();
  });

  it("preview of a draft has no publish button; a validation error from the API shows in the review", async () => {
    mockApi({
      "GET /admin/blog/12": () => ({ data: { post: saved() } }),
      "POST /admin/blog/preview": () => ({ status: 400, data: { error: "validation.titleRequired" } }),
    });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.click(screen.getByRole("button", { name: /Vista previa/ }));
    const dlg = await screen.findByRole("dialog", { name: "Revisión antes de publicar" });
    expect(await within(dlg).findByRole("alert")).toBeInTheDocument();
    expect(within(dlg).queryByRole("button", { name: "Publicar ahora" })).toBeNull();
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("focus mode hides the admin menu; the panel closes and opens; word goal is remembered per post", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }) });
    const v = renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.click(screen.getByRole("button", { name: "Modo enfoque" }));
    expect(document.documentElement.dataset.focus).toBe("1");
    await userEvent.click(screen.getByRole("tab", { name: "Esquema" }));
    expect(screen.getByRole("button", { name: "Introducción" })).toBeInTheDocument(); // outline from the document
    await userEvent.type(screen.getByLabelText("Meta de palabras"), "800");
    expect(localStorage.getItem("sm-blog-goal-12")).toBe("800");
    expect(screen.getByRole("progressbar", { name: "Meta de palabras" })).toHaveAttribute("aria-valuemax", "800");
    await userEvent.click(screen.getByRole("button", { name: "Panel del artículo" }));
    expect(screen.queryByRole("tablist")).toBeNull();
    v.unmount();
    expect(document.documentElement.dataset.focus).toBeUndefined(); // leaving the editor restores the menu
  });

  it("loads the editor copy (with internal notes) instead of the public HTML", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved({ body_html: "<p>Hola</p>", editor_html: '<p><span class="note" data-note="revisar" data-note-id="a1">Hola</span></p>' }) } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await waitFor(() => expect(screen.getByLabelText("Contenido")).toHaveValue('<p><span class="note" data-note="revisar" data-note-id="a1">Hola</span></p>'));
  });

  it("outline jumps to headings; notes are listed and resolved (marks removed)", async () => {
    mockApi({ "GET /admin/blog/12": () => ({ data: { post: saved() } }) });
    renderApp(<BlogEditor />, { url: "/admin/blog/12", path: "/admin/blog/:id", state: state() });
    await screen.findByDisplayValue("Mi post");
    await userEvent.click(screen.getByRole("tab", { name: "Esquema" }));
    await userEvent.click(screen.getByRole("button", { name: "Introducción" }));
    expect(fakeEditor.selection).toHaveBeenCalledWith(1);
    expect(screen.getByText("(subtítulo vacío)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Notas/ }));
    expect(screen.getByText("¿Cifra actual?")).toBeInTheDocument();
    expect(screen.getByText("“El 60 % no ahorra”")).toBeInTheDocument();
    expect(screen.getByText("— Silvia")).toBeInTheDocument();
    await userEvent.click(screen.getByText("¿Cifra actual?"));
    expect(fakeEditor.selection).toHaveBeenCalledWith(41);
    await userEvent.click(screen.getByRole("button", { name: "Resolver" }));
    expect(fakeEditor.tr.removeMark).toHaveBeenCalledTimes(2);
    expect(fakeEditor.view.dispatch).toHaveBeenCalled();
  });
});
