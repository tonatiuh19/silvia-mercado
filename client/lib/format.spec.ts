import { describe, expect, it } from "vitest";
import { formatMXN as apiFormatMXN } from "../../api/index";
import { addDays, dayParts, formatMXN, localInputToIso, whatsappUrl } from "./format";

describe("format", () => {
  it("formats MXN exactly like the API (emails and site must match)", () => {
    for (const c of [0, 1000, 2900, 2950, 199700, 1234567]) expect(formatMXN(c)).toBe(apiFormatMXN(c));
  });
  it("date helpers", () => {
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(dayParts("2027-03-10")).toMatchObject({ day: "10" });
    expect(localInputToIso("2027-03-10T10:00")).toBe("2027-03-10T16:00:00.000Z");
  });
  it("builds WhatsApp links", () => {
    expect(whatsappUrl("+52 1 55 1234 5678", "Hola")).toBe("https://wa.me/5215512345678?text=Hola");
  });
});
