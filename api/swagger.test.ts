import fs from "fs";
import path from "path";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";

const dir = import.meta.dirname;

describe("api/swagger.yaml", () => {
  it("is valid YAML and documents every route in api/index.ts (and nothing else)", () => {
    const doc = parse(fs.readFileSync(path.join(dir, "swagger.yaml"), "utf8"));
    const src = fs.readFileSync(path.join(dir, "index.ts"), "utf8");
    const routes = new Set([...src.matchAll(/app\.(?:get|post|put|patch|delete)\(\s*"([^"]+)"/g)].map((m) => m[1].replace(/:([a-zA-Z]+)/g, "{$1}")));
    const documented = new Set(Object.keys(doc.paths));
    expect([...routes].filter((r) => !documented.has(r))).toEqual([]);
    expect([...documented].filter((r) => !routes.has(r))).toEqual([]);
  });
});
