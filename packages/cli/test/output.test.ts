import { describe, expect, test } from "bun:test";
import {
  buildJsonError,
  buildJsonOk,
  colorsEnabled,
  formatTable,
  isoDate,
  paintStatus,
  relativeAge,
  truncate,
} from "../src/output";

describe("json envelope", () => {
  test("success carries schema_version and data", () => {
    expect(buildJsonOk({ ref: "DEC-1" })).toEqual({
      schema_version: 1,
      ok: true,
      data: { ref: "DEC-1" },
    });
  });

  test("failure carries a stable code and merges extras", () => {
    const envelope = buildJsonError("duplicate_suspected", "Similar decision exists", {
      duplicate: { ref: "DEC-3" },
    });
    expect(envelope.ok).toBe(false);
    expect(envelope.error.code).toBe("duplicate_suspected");
    expect(envelope.error.duplicate).toEqual({ ref: "DEC-3" });
  });

  test("serializes to a single line", () => {
    const line = JSON.stringify(buildJsonOk({ title: "multi\nline" }));
    expect(line.includes("\n")).toBe(false);
    expect(JSON.parse(line).data.title).toBe("multi\nline");
  });
});

describe("colors", () => {
  test("NO_COLOR wins over a TTY", () => {
    expect(colorsEnabled({ NO_COLOR: "1" }, true)).toBe(false);
    expect(colorsEnabled({}, true)).toBe(true);
    expect(colorsEnabled({}, false)).toBe(false);
  });

  test("status text is printed with or without color", () => {
    expect(paintStatus(false, "decided")).toBe("decided");
    expect(paintStatus(true, "decided")).toContain("decided");
    expect(paintStatus(true, "decided").startsWith("\u001b[")).toBe(true);
  });
});

describe("table", () => {
  test("aligns columns and keeps the header", () => {
    const lines = formatTable(
      [{ header: "REF" }, { header: "TITLE" }],
      [
        ["DEC-1", "short"],
        ["DEC-100", "another one"],
      ],
    );
    expect(lines[0]).toBe("REF      TITLE");
    expect(lines[1]).toBe("DEC-1    short");
    expect(lines[2]).toBe("DEC-100  another one");
  });

  test("truncates to the column cap", () => {
    const lines = formatTable([{ header: "T", max: 6 }], [["abcdefghij"]]);
    expect(lines[1]).toBe("abcde…");
  });

  test("decoration runs after layout so ANSI never skews widths", () => {
    const lines = formatTable(
      [{ header: "STATUS" }, { header: "REF" }],
      [["draft", "DEC-1"]],
      (cell, column) => (column === 0 ? `<${cell}>` : cell),
    );
    expect(lines[1]).toBe("<draft >  DEC-1");
  });
});

describe("text helpers", () => {
  test("relativeAge buckets", () => {
    const now = Date.parse("2026-07-25T12:00:00Z");
    expect(relativeAge("2026-07-25T11:59:30Z", now)).toBe("now");
    expect(relativeAge("2026-07-25T09:00:00Z", now)).toBe("3h");
    expect(relativeAge("2026-07-20T12:00:00Z", now)).toBe("5d");
    expect(relativeAge("2026-04-25T12:00:00Z", now)).toBe("3mo");
    expect(relativeAge("2024-07-25T12:00:00Z", now)).toBe("2y");
    expect(relativeAge(null, now)).toBe("-");
    expect(relativeAge("not a date", now)).toBe("-");
  });

  test("truncate collapses whitespace", () => {
    expect(truncate("a   b\nc", 40)).toBe("a b c");
  });

  test("isoDate keeps the day", () => {
    expect(isoDate("2026-07-23T12:00:00Z")).toBe("2026-07-23");
    expect(isoDate(null)).toBe("");
  });
});
