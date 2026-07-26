import { describe, expect, test } from "bun:test";
import { type FlagDefs, flagBool, flagList, flagString, parseArgs } from "../src/args";

const DEFS = {
  json: { type: "boolean" },
  force: { type: "boolean" },
  project: { type: "string", alias: "p" },
  workspace: { type: "string", alias: "W" },
  why: { type: "string", alias: "w" },
  link: { type: "string", multiple: true },
  excerpt: { type: "string" },
} as const satisfies FlagDefs;

function ok(argv: string[]) {
  const result = parseArgs(argv, DEFS);
  if (!result.ok) throw new Error(`expected success, got: ${result.error}`);
  return result;
}

function err(argv: string[]) {
  const result = parseArgs(argv, DEFS);
  if (result.ok) throw new Error("expected a parse error");
  return result.error;
}

describe("parseArgs", () => {
  test("separates positionals from flags", () => {
    const result = ok(["a title", "--json", "-p", "casara"]);
    expect(result.positionals).toEqual(["a title"]);
    expect(flagBool(result.values, "json")).toBe(true);
    expect(flagString(result.values, "project")).toBe("casara");
  });

  test("accepts --flag=value and -a=value", () => {
    const result = ok(["--project=casara", "-W=atlax"]);
    expect(flagString(result.values, "project")).toBe("casara");
    expect(flagString(result.values, "workspace")).toBe("atlax");
  });

  test("repeatable flags accumulate, non-repeatable are last-wins", () => {
    const result = ok(["--link", "PR#1", "--link=PR#2", "-p", "a", "-p", "b"]);
    expect(flagList(result.values, "link")).toEqual(["PR#1", "PR#2"]);
    expect(flagString(result.values, "project")).toBe("b");
  });

  test("short aliases are case-sensitive (-w why, -W workspace)", () => {
    const result = ok(["-w", "because", "-W", "atlax"]);
    expect(flagString(result.values, "why")).toBe("because");
    expect(flagString(result.values, "workspace")).toBe("atlax");
  });

  test("`-` is a value, not a flag (stdin marker)", () => {
    const result = ok(["DEC-1", "--excerpt", "-"]);
    expect(flagString(result.values, "excerpt")).toBe("-");
    expect(result.positionals).toEqual(["DEC-1"]);
  });

  test("`--` stops flag parsing", () => {
    const result = ok(["--json", "--", "--not-a-flag", "-p"]);
    expect(result.positionals).toEqual(["--not-a-flag", "-p"]);
    expect(flagBool(result.values, "json")).toBe(true);
  });

  test("booleans accept explicit true/false", () => {
    expect(flagBool(ok(["--json=false"]).values, "json")).toBe(false);
    expect(flagBool(ok(["--json=true"]).values, "json")).toBe(true);
  });

  test("rejects unknown flags", () => {
    expect(err(["--nope"])).toBe("unknown flag: --nope");
    expect(err(["-z"])).toBe("unknown flag: -z");
  });

  test("rejects a missing value instead of eating the next flag", () => {
    expect(err(["-p", "--json"])).toBe("flag -p requires a value");
    expect(err(["--project"])).toBe("flag --project requires a value");
  });

  test("rejects a value on a boolean flag", () => {
    expect(err(["--json=maybe"])).toBe("flag --json does not take a value");
  });

  test("accepts negative numbers as values", () => {
    expect(flagString(ok(["-p", "-1"]).values, "project")).toBe("-1");
  });

  test("empty argv parses to nothing", () => {
    const result = ok([]);
    expect(result.positionals).toEqual([]);
    expect(flagString(result.values, "project")).toBeUndefined();
    expect(flagBool(result.values, "json")).toBe(false);
    expect(flagList(result.values, "link")).toEqual([]);
  });
});
