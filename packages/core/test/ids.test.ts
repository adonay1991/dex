import { describe, expect, test } from "bun:test";
import { decisionPath, decisionUuidPath, formatDecisionRef, parseDecisionRef } from "../src/ids";

describe("decision refs and permalinks", () => {
  test("format", () => {
    expect(formatDecisionRef(141)).toBe("DEC-141");
    expect(() => formatDecisionRef(0)).toThrow(RangeError);
    expect(() => formatDecisionRef(1.5)).toThrow(RangeError);
  });

  test("parse accepts human variants", () => {
    expect(parseDecisionRef("DEC-141")).toBe(141);
    expect(parseDecisionRef("dec-141")).toBe(141);
    expect(parseDecisionRef("#DEC-141")).toBe(141);
    expect(parseDecisionRef("  DEC-7 ")).toBe(7);
  });

  test("parse rejects junk", () => {
    expect(parseDecisionRef("DEC-")).toBeNull();
    expect(parseDecisionRef("DEC-0")).toBeNull();
    expect(parseDecisionRef("PR#470")).toBeNull();
    expect(parseDecisionRef("141")).toBeNull();
  });

  test("roundtrip", () => {
    for (const n of [1, 42, 9999]) {
      expect(parseDecisionRef(formatDecisionRef(n))).toBe(n);
    }
  });

  test("permalinks", () => {
    expect(decisionPath("atlax", 141)).toBe("/atlax/d/DEC-141");
    expect(decisionUuidPath("0b0b2c76-1111-2222-3333-444455556666")).toBe(
      "/d/0b0b2c76-1111-2222-3333-444455556666",
    );
  });
});
