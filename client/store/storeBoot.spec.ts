import { describe, expect, it } from "vitest";
import { makeStore } from "./index";

describe("store", () => {
  it("boots (every slice's reducer builds without duplicate cases)", () => {
    const store = makeStore();
    expect(Object.keys(store.getState()).sort()).toEqual(["account", "admin", "auth", "checkout", "forms", "grid", "manage", "site"]);
  });
});
