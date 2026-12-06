/**
 * Digital books read online: admin upload + product links, purchase unlocks the book, one-use sign-in
 * link in the email, the PDF only ever leaves in ≤ 1 MB ranges to a reader with access, 3-device limit,
 * revoke / restore / reset devices, grant by email, and back-fill for past buyers.
 */
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { __testSetEbookStore, EBOOK_CHUNK, validateEbook, type EbookStore } from "./index";
import { confirmUrl, json, lastEmailTo, lastPaymentRef, setupTestApp, signIn } from "./testHelpers";

let ctx: ReturnType<typeof setupTestApp>;
let files: Map<string, Buffer>;
const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(EBOOK_CHUNK * 2 + 500, 7)]);
const contact = { first_name: "Ana", last_name: "López", phone: "5512345678" };

beforeEach(() => {
  ctx = setupTestApp();
  files = new Map();
  const store: EbookStore = {
    access: "private",
    uploadTicket: async () => ({ mode: "direct" }),
    putDirect: async (p, b) => void files.set(p, b),
    size: async (p) => files.get(p)?.length ?? null,
    readRange: async (p, a, b) => files.get(p)!.subarray(a, b + 1),
  };
  __testSetEbookStore(store);
});
afterEach(() => __testSetEbookStore(null));

const productId = (sku: string) => ctx.repo.state.products.find((p) => p.sku === sku)!.id;

/** Upload a PDF the way the admin page does (direct mode in tests) and create the book. */
async function createBook(admin: any, over: Record<string, unknown> = {}, body: Buffer = PDF) {
  const t = await json(admin, "post", "/api/admin/ebooks/upload-token", {});
  expect(t.body.mode).toBe("direct");
  const up = await admin.put(`/api${t.body.url}`).set("Content-Type", "application/pdf").send(body);
  expect(up.status).toBe(200);
  return json(admin, "post", "/api/admin/ebooks", { title: "Finanzas Felices", subtitle: "Edición digital", allow_download: false, active: true, product_ids: [productId("book-digital")], file_path: t.body.pathname, pages: 220, ...over });
}

async function buyDigital(email = "ana@example.com") {
  const agent = await signIn(ctx.app, email);
  await json(agent, "post", "/api/checkout", { sku: "book-digital", contact, accept_terms: true });
  const ref = lastPaymentRef(ctx.repo);
  ctx.payments.pay(ref);
  await agent.get(confirmUrl(ctx.repo, ref));
  return agent;
}
const readLink = (email: string) => /\/acceso\/([\w-]+)/.exec(lastEmailTo(email, "order_confirmation")!.html)![1];

describe("admin: books", () => {
  it("upload → create linked to a product; validation; slug unique; only owner/admin", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const r = await createBook(admin);
    expect(r.status).toBe(201);
    expect(r.body.ebook).toMatchObject({ slug: "finanzas-felices", title: "Finanzas Felices", has_file: true, bytes: PDF.length, pages: 220, product_ids: [productId("book-digital")], readers: 0 });
    expect(JSON.stringify(r.body)).not.toContain("ebooks/"); // the storage path never leaves the server
    expect((await createBook(admin)).status).toBe(409); // same slug
    expect((await createBook(admin, { title: "Otro" }, Buffer.from("no soy pdf"))).body.error).toBe("validation.pdf");
    expect((await json(admin, "post", "/api/admin/ebooks", { title: "Sin archivo", active: true, product_ids: [] })).body.error).toBe("validation.pdfRequired");
    expect((await json(admin, "post", "/api/admin/ebooks", { title: "Ruta mala", active: true, file_path: "../../etc/passwd" })).body.error).toBe("validation.pdf");
    expect((await json(admin, "post", "/api/admin/ebooks", { title: "Producto raro", active: false, product_ids: [9999] })).body.error).toBe("validation.product");
    expect((await json(admin, "put", "/api/admin/ebooks/upload?path=ebooks/x.pdf", {})).body.error).toBe("validation.pdf");
    const list = await admin.get("/api/admin/ebooks");
    expect(list.body.ebooks).toHaveLength(1);
    const content = await signIn(ctx.app, "blog@example.com", "admin", "content");
    expect((await content.get("/api/admin/ebooks")).status).toBe(403);
    // Edit keeps the file when none is sent.
    const upd = await json(admin, "put", `/api/admin/ebooks/${r.body.ebook.id}`, { title: "Finanzas Felices 2025", allow_download: true, active: true, product_ids: [] });
    expect(upd.body.ebook).toMatchObject({ title: "Finanzas Felices 2025", has_file: true, allow_download: true, product_ids: [] });
    expect((await json(admin, "put", "/api/admin/ebooks/9999", { title: "x" })).status).toBe(404);
  });

  it("validateEbook", () => {
    expect(validateEbook({ title: "" })).toEqual({ ok: false, error: "validation.titleRequired" });
    expect(validateEbook({ title: "Libro", cover_url: "javascript:x" })).toEqual({ ok: false, error: "validation.url" });
    expect(validateEbook({ title: "Libro Ñ", product_ids: [1, "2", 1, -3, "x"], pages: "12" })).toEqual({ ok: true, value: expect.objectContaining({ slug: "libro-n", product_ids: [1, 2], pages: 12, active: true, allow_download: false }) });
  });
});

describe("purchase → read online", () => {
  it("buying unlocks the book; the email has a one-use 'Leer mi libro' link (no download links)", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await createBook(admin);
    await buyDigital();
    const mail = lastEmailTo("ana@example.com", "order_confirmation")!;
    expect(mail.html).toContain("Leer mi libro");
    expect(mail.html).not.toContain("/api/downloads/");
    const token = readLink("ana@example.com");
    // A fresh browser: the link signs in and points at the book.
    const reader = request.agent(ctx.app);
    const r = await json(reader, "post", "/api/auth/link", { token });
    expect(r.status).toBe(200);
    expect(r.body.redirect).toBe("/cuenta/libros/finanzas-felices");
    expect((await json(request.agent(ctx.app), "post", "/api/auth/link", { token })).body.error).toBe("errors.linkExpired"); // one use
    expect((await json(request(ctx.app), "post", "/api/auth/link", { token: "x".repeat(40) })).status).toBe(400);
    const mine = await reader.get("/api/account/ebooks");
    expect(mine.body.ebooks).toEqual([expect.objectContaining({ slug: "finanzas-felices", title: "Finanzas Felices", last_page: 1 })]);
    const session = await reader.get("/api/account/ebooks/finanzas-felices");
    expect(session.body).toMatchObject({ bytes: PDF.length, chunk: EBOOK_CHUNK, watermark: "Ana López · ana@example.com", allow_download: false });
    expect(session.headers["cache-control"]).toBe("private, no-store");
  });

  it("orders show 'read online' instead of file downloads; old download links send buyers to Mis libros", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await ctx.repo.setSettings({ asset_pdf_url: "https://files.example.com/libro.pdf" });
    await createBook(admin);
    const reader = await buyDigital();
    const orders = (await reader.get("/api/me/orders")).body.orders;
    expect(orders[0]).toMatchObject({ downloads: [], ebooks: [{ slug: "finanzas-felices", title: "Finanzas Felices" }] });
    expect((await reader.get(`/api/me/orders/${orders[0].id}/download/pdf`)).status).toBe(404);
    // A download token issued before the book existed now opens the reader instead of the file.
    const token = "legacy-token-1234567890";
    await ctx.repo.createDownloadToken({ order_id: orders[0].id, token_hash: (await import("./index")).sha256(token), asset_key: "pdf", expires_at: new Date(Date.now() + 86400_000).toISOString(), max_downloads: 5 });
    const r = await request(ctx.app).get(`/api/downloads/${token}`);
    expect(r.status).toBe(302);
    expect(r.headers.location).toBe("/cuenta/libros");
  });

  it("the file only leaves in ≤ 1 MB ranges", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await createBook(admin);
    const reader = await buyDigital();
    expect((await reader.get("/api/account/ebooks/finanzas-felices/data")).status).toBe(416); // no range, no bytes
    const first = await reader.get("/api/account/ebooks/finanzas-felices/data").set("Range", "bytes=0-").buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
    expect(first.status).toBe(206);
    expect(first.headers["content-type"]).toBe("application/octet-stream");
    expect(first.headers["content-range"]).toBe(`bytes 0-${EBOOK_CHUNK - 1}/${PDF.length}`);
    expect((first.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect((first.body as Buffer).length).toBe(EBOOK_CHUNK);
    const huge = await reader.get("/api/account/ebooks/finanzas-felices/data").set("Range", `bytes=0-${PDF.length}`);
    expect(huge.headers["content-range"]).toBe(`bytes 0-${EBOOK_CHUNK - 1}/${PDF.length}`); // capped
    const tail = await reader.get("/api/account/ebooks/finanzas-felices/data").set("Range", `bytes=${PDF.length - 10}-${PDF.length + 50}`);
    expect(tail.headers["content-range"]).toBe(`bytes ${PDF.length - 10}-${PDF.length - 1}/${PDF.length}`);
    expect((await reader.get("/api/account/ebooks/finanzas-felices/data").set("Range", `bytes=${PDF.length}-`)).status).toBe(416);
    // Not a buyer / not signed in.
    const other = await signIn(ctx.app, "beto@example.com");
    expect((await other.get("/api/account/ebooks/finanzas-felices/data").set("Range", "bytes=0-10")).body.error).toBe("errors.noBookAccess");
    expect((await request(ctx.app).get("/api/account/ebooks/finanzas-felices/data").set("Range", "bytes=0-10")).status).toBe(401);
    expect((await reader.get("/api/account/ebooks/nada")).status).toBe(404);
  });

  it("3 devices; the 4th is refused until the admin resets them; revoke / restore", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const book = (await createBook(admin)).body.ebook;
    await buyDigital();
    const devices = [await signIn(ctx.app, "ana@example.com"), await signIn(ctx.app, "ana@example.com"), await signIn(ctx.app, "ana@example.com")];
    for (const d of devices) expect((await d.get("/api/account/ebooks/finanzas-felices")).status).toBe(200);
    const fourth = await signIn(ctx.app, "ana@example.com");
    expect((await fourth.get("/api/account/ebooks/finanzas-felices")).body.error).toBe("errors.deviceLimit");
    expect((await devices[0].get("/api/account/ebooks/finanzas-felices")).status).toBe(200); // a known device keeps working
    const readers = (await admin.get(`/api/admin/ebooks/${book.id}/readers`)).body.readers;
    expect(readers).toEqual([expect.objectContaining({ email: "ana@example.com", source: "purchase", devices: 3, revoked: false, order_number: expect.stringMatching(/^SM-/) })]);
    const aid = readers[0].access_id;
    await json(admin, "post", `/api/admin/ebooks/${book.id}/readers/${aid}/reset-devices`);
    expect((await fourth.get("/api/account/ebooks/finanzas-felices")).status).toBe(200);
    const revoked = await json(admin, "post", `/api/admin/ebooks/${book.id}/readers/${aid}/revoke`);
    expect(revoked.body.readers[0].revoked).toBe(true);
    expect((await fourth.get("/api/account/ebooks/finanzas-felices")).body.error).toBe("errors.noBookAccess");
    expect((await fourth.get("/api/account/ebooks")).body.ebooks).toEqual([]);
    await json(admin, "post", `/api/admin/ebooks/${book.id}/readers/${aid}/restore`);
    expect((await fourth.get("/api/account/ebooks/finanzas-felices")).status).toBe(200);
    expect((await json(admin, "post", `/api/admin/ebooks/${book.id}/readers/9999/revoke`)).status).toBe(404);
  });

  it("reading progress is remembered (and validated)", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await createBook(admin);
    const reader = await buyDigital();
    expect((await json(reader, "put", "/api/account/ebooks/finanzas-felices/progress", { page: 42 })).status).toBe(200);
    expect((await reader.get("/api/account/ebooks")).body.ebooks[0]).toMatchObject({ last_page: 42, last_read_at: expect.any(String) });
    expect((await json(reader, "put", "/api/account/ebooks/finanzas-felices/progress", { page: 999 })).body.error).toBe("validation.page");
    expect((await json(reader, "put", "/api/account/ebooks/finanzas-felices/progress", { page: 0 })).status).toBe(400);
  });

  it("an inactive book disappears for readers; without books the old download links still go out", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    await ctx.repo.setSettings({ asset_pdf_url: "https://files.example.com/libro.pdf" });
    await buyDigital("old@example.com");
    expect(lastEmailTo("old@example.com", "order_confirmation")!.html).toContain("/api/downloads/");
    const book = (await createBook(admin)).body;
    expect(book.granted).toBe(1); // past buyer back-filled
    const old = await signIn(ctx.app, "old@example.com");
    expect((await old.get("/api/account/ebooks")).body.ebooks).toHaveLength(1);
    await json(admin, "put", `/api/admin/ebooks/${book.ebook.id}`, { title: "Finanzas Felices", active: false, product_ids: [productId("book-digital")] });
    expect((await old.get("/api/account/ebooks")).body.ebooks).toEqual([]);
    expect((await old.get("/api/account/ebooks/finanzas-felices")).status).toBe(404);
  });
});

describe("admin: readers", () => {
  it("grant by email (creates the account, emails a read link); revoked readers aren't re-opened by later saves", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const book = (await createBook(admin)).body.ebook;
    const g = await json(admin, "post", `/api/admin/ebooks/${book.id}/readers`, { email: "Regalo@Example.com" });
    expect(g.status).toBe(201);
    expect(g.body.readers).toEqual([expect.objectContaining({ email: "regalo@example.com", source: "grant", order_number: null })]);
    const mail = lastEmailTo("regalo@example.com", "book_granted")!;
    expect(mail.subject).toBe("Tu libro digital: Finanzas Felices");
    expect(mail.html).toMatch(/\/acceso\/[\w-]+/);
    expect((await json(admin, "post", `/api/admin/ebooks/${book.id}/readers`, { email: "no-es-correo" })).body.error).toBe("validation.email");
    await json(admin, "post", `/api/admin/ebooks/${book.id}/readers`, { email: "silencio@example.com", notify: false });
    expect(lastEmailTo("silencio@example.com", "book_granted")).toBeUndefined();

    await buyDigital("ana@example.com");
    const aid = (await admin.get(`/api/admin/ebooks/${book.id}/readers`)).body.readers.find((x: any) => x.email === "ana@example.com").access_id;
    await json(admin, "post", `/api/admin/ebooks/${book.id}/readers/${aid}/revoke`);
    const again = await json(admin, "put", `/api/admin/ebooks/${book.id}`, { title: "Finanzas Felices", active: true, product_ids: [productId("book-digital"), productId("book-physical")] });
    expect(again.body.granted).toBe(0);
    expect((await admin.get(`/api/admin/ebooks/${book.id}/readers`)).body.readers.find((x: any) => x.email === "ana@example.com").revoked).toBe(true);
  });

  it("admin preview of the file uses the same ranges", async () => {
    const admin = await signIn(ctx.app, "silvia@example.com", "admin");
    const book = (await createBook(admin)).body.ebook;
    const r = await admin.get(`/api/admin/ebooks/${book.id}/data`).set("Range", "bytes=0-4");
    expect(r.status).toBe(206);
    expect(r.headers["content-range"]).toBe(`bytes 0-4/${PDF.length}`);
  });
});
