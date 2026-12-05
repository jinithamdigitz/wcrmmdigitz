import { describe, expect, it } from "vitest";
import { parseFiniteNumber } from "./type-guards";

describe("parseFiniteNumber", () => {
  it("parses MySQL DECIMAL strings and numbers", () => {
    expect(parseFiniteNumber("555.00")).toBe(555);
    expect(parseFiniteNumber("9999999999.99")).toBe(9999999999.99);
    expect(parseFiniteNumber(12.5)).toBe(12.5);
  });

  it("rejects empty and non-finite values", () => {
    expect(parseFiniteNumber("")).toBeNull();
    expect(parseFiniteNumber("   ")).toBeNull();
    expect(parseFiniteNumber("not-a-number")).toBeNull();
    expect(parseFiniteNumber(Number.POSITIVE_INFINITY)).toBeNull();
    expect(parseFiniteNumber(null)).toBeNull();
  });
});
