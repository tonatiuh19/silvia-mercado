import { describe, expect, it } from "vitest";
import { isValidRfc, normalizeMxPhone } from "../../api/index";
import { contactSchema, invoiceSchema, phoneField, rfcField } from "./validation";

describe("client validation mirrors the API", () => {
  const phones = ["5512345678", "+52 55 1234 5678", "521 55 1234 5678", "12345", "0512345678", ""];
  it.each(phones)("phone %s", (p) => {
    expect(phoneField.isValidSync(p)).toBe(normalizeMxPhone(p) !== null);
  });
  const rfcs = ["GOMT800101AB1", "ABC010101AB1", "GOMT801301AB1", "XX", "gomt800101ab1"];
  it.each(rfcs)("rfc %s", (r) => {
    expect(rfcField.isValidSync(r)).toBe(isValidRfc(r));
  });
  it("schemas report i18n keys", async () => {
    await expect(contactSchema.validate({ first_name: "", last_name: "x", phone: "5512345678" })).rejects.toThrow("validation.required");
    await expect(invoiceSchema.validateAt("postal_code", { postal_code: "1" })).rejects.toThrow("validation.postalCode");
  });
});
