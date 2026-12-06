/** vercel.json must serve every kind of file the build emits as a static file (not fall through to the API). */
import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

const routes = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "vercel.json"), "utf8")).routes as Array<{ src: string; dest?: string }>;
const staticRoute = routes.find((r) => r.dest === "/$1")!;

describe("vercel.json static files", () => {
  it.each(["assets/index-abc.js", "assets/pdf.worker.min-CIqJB0yW.mjs", "assets/index-abc.css", "images/a.webp", "robots.txt", "fonts/x.woff2"])("%s is served as a file", (p) => {
    expect(new RegExp(`^${staticRoute.src}$`).test(`/${p}`)).toBe(true);
  });

  it("every file type in the built assets is covered", () => {
    const dir = path.join(__dirname, "..", "dist", "assets");
    if (!fs.existsSync(dir)) return; // no build in this run
    for (const f of fs.readdirSync(dir)) expect(new RegExp(`^${staticRoute.src}$`).test(`/assets/${f}`), f).toBe(true);
  });
});
