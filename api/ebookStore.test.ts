/**
 * The real book storage (Vercel Blob SDK mocked): private store when EBOOKS_BLOB_READ_WRITE_TOKEN is set,
 * otherwise the public media store with a secret path; ranges, sizes, upload tickets, not-configured.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls: Array<{ fn: string; args: unknown[] }> = [];
vi.mock("@vercel/blob", async (orig) => ({
  ...(await orig<typeof import("@vercel/blob")>()),
  head: vi.fn(async (...args: unknown[]) => (calls.push({ fn: "head", args }), String(args[0]).includes("missing") ? Promise.reject(new Error("404")) : { size: 2048 })),
  get: vi.fn(async (...args: unknown[]) => {
    calls.push({ fn: "get", args });
    const whole = Buffer.from("%PDF-0123456789");
    return { statusCode: 200, stream: new Response(whole).body, headers: new Headers(), blob: {} };
  }),
}));
vi.mock("@vercel/blob/client", () => ({ generateClientTokenFromReadWriteToken: vi.fn(async (o: unknown) => (calls.push({ fn: "token", args: [o] }), "client-token")) }));

const { __testSetEbookStore } = await import("./index");
const { setupTestApp, signIn } = await import("./testHelpers");

const env = { ...process.env };
beforeEach(() => {
  calls.length = 0;
  __testSetEbookStore(null);
});
afterEach(() => {
  process.env = { ...env };
});

async function admin() {
  const { app } = setupTestApp();
  return { app, agent: await signIn(app, "silvia@example.com", "admin") };
}

describe("book storage (Vercel Blob)", () => {
  it("private store when EBOOKS_BLOB_READ_WRITE_TOKEN is set: private client upload, private reads", async () => {
    process.env.EBOOKS_BLOB_READ_WRITE_TOKEN = "priv";
    process.env.BLOB_READ_WRITE_TOKEN = "pub";
    const { agent } = await admin();
    expect((await agent.get("/api/admin/ebooks")).body.storage).toBe("private");
    const t = await agent.post("/api/admin/ebooks/upload-token").set("Content-Type", "application/json").send({});
    expect(t.body).toMatchObject({ mode: "blob", token: "client-token", access: "private", pathname: expect.stringMatching(/^ebooks\/[\w-]{32}\.pdf$/) });
    expect(calls.find((c) => c.fn === "token")!.args[0]).toMatchObject({ token: "priv", allowedContentTypes: ["application/pdf"], addRandomSuffix: false });
    const save = await agent.post("/api/admin/ebooks").set("Content-Type", "application/json").send({ title: "Libro", active: true, product_ids: [], file_path: t.body.pathname });
    expect(save.status).toBe(201);
    expect(save.body.ebook.bytes).toBe(2048);
    const get = calls.find((c) => c.fn === "get")!;
    expect(get.args[1]).toMatchObject({ access: "private", token: "priv", headers: { Range: "bytes=0-4" } });
    // A store that ignored Range: only the asked bytes go out.
    const r = await agent.get(`/api/admin/ebooks/${save.body.ebook.id}/data`).set("Range", "bytes=5-8");
    expect(r.status).toBe(206);
    expect(r.headers["content-length"]).toBe("4");
    // Direct upload isn't a thing with real storage; a missing file can't be saved.
    expect((await agent.put(`/api/admin/ebooks/upload?path=${t.body.pathname}`).set("Content-Type", "application/pdf").send(Buffer.from("%PDF-"))).body.error).toBe("errors.uploadMode");
    expect((await agent.post("/api/admin/ebooks").set("Content-Type", "application/json").send({ title: "Otro", active: true, file_path: "ebooks/missingmissingmissingmissing.pdf" })).body.error).toBe("validation.pdf");
  });

  it("falls back to the public media store (secret path); no token at all → not configured", async () => {
    delete process.env.EBOOKS_BLOB_READ_WRITE_TOKEN;
    delete process.env.BLOB_SECRET_READ_WRITE_TOKEN;
    process.env.BLOB_READ_WRITE_TOKEN = "pub";
    const { agent } = await admin();
    expect((await agent.get("/api/admin/ebooks")).body.storage).toBe("public");
    expect((await agent.post("/api/admin/ebooks/upload-token").set("Content-Type", "application/json").send({})).body.access).toBe("public");
    delete process.env.BLOB_READ_WRITE_TOKEN;
    expect((await agent.get("/api/admin/ebooks")).body.storage).toBe("missing");
    expect((await agent.post("/api/admin/ebooks/upload-token").set("Content-Type", "application/json").send({})).status).toBe(503);
    process.env.BLOB_SECRET_READ_WRITE_TOKEN = "secret-store";
    expect((await agent.get("/api/admin/ebooks")).body.storage).toBe("private"); // Vercel's name for a store connected with the BLOB_SECRET prefix
    delete process.env.BLOB_SECRET_READ_WRITE_TOKEN;
    process.env.BLOB_READ_WRITE_TOKEN = "SENSITIVE_VALUE";
    expect((await agent.get("/api/admin/ebooks")).body.storage).toBe("missing");
  });
});
