import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import es from "./es/translation.json";

const ROOT = path.resolve(import.meta.dirname, "..");

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === "test" ? [] : files(p);
    return /\.tsx?$/.test(e.name) && !/\.spec\.tsx?$/.test(e.name) ? [p] : [];
  });
}

function lookup(key: string): unknown {
  return key.split(".").reduce<any>((o, k) => (o && typeof o === "object" ? o[k] : undefined), es);
}

/** A key exists as-is, or as i18next plural forms (key_one / key_other). */
function has(key: string): boolean {
  return lookup(key) !== undefined || (lookup(`${key}_one`) !== undefined && lookup(`${key}_other`) !== undefined);
}

function strings(o: unknown): string[] {
  if (typeof o === "string") return [o];
  if (Array.isArray(o)) return o.flatMap(strings);
  if (o && typeof o === "object") return Object.values(o).flatMap(strings);
  return [];
}

describe("i18n", () => {
  it("every literal t('key') / i18nKey used in client/ exists in es/translation.json", () => {
    const missing: string[] = [];
    for (const f of files(ROOT)) {
      const src = fs.readFileSync(f, "utf8");
      for (const m of src.matchAll(/\bt\(\s*"([a-zA-Z][\w.]*)"/g)) if (!has(m[1])) missing.push(`${path.relative(ROOT, f)}: ${m[1]}`);
      for (const m of src.matchAll(/i18nKey="([\w.]+)"/g)) if (!has(m[1])) missing.push(`${path.relative(ROOT, f)}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });

  it("every API error key has a translation", () => {
    const api = fs.readFileSync(path.resolve(ROOT, "../api/index.ts"), "utf8");
    const keys = new Set([...api.matchAll(/"((?:errors|validation)\.[a-zA-Z]+)"/g)].map((m) => m[1]));
    expect([...keys].filter((k) => !has(k))).toEqual([]);
  });

  it("no long dashes joining sentences in customer copy", () => {
    expect(strings(es).filter((s) => s.includes(" — "))).toEqual([]);
  });
});
