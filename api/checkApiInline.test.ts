import { describe, expect, it } from "vitest";
import { checkApiIndexInline } from "../scripts/check-api-inline";

describe("api/index.ts stays a Vercel-safe monolith", () => {
  it("has no relative runtime imports", () => {
    const r = checkApiIndexInline();
    expect(r.ok, r.report).toBe(true);
  });
});
