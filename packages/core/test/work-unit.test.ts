import { describe, expect, test } from "bun:test";
import { normalizeWorkUnit, workUnitFromBranch } from "../src/work-unit";

describe("normalizeWorkUnit — azure_devops", () => {
  test("takes the forms people paste", () => {
    for (const raw of [
      "284996",
      " 284996 ",
      "AB#284996",
      "ab#284996",
      "ado:284996",
      "#284996",
      "https://dev.azure.com/atlax/Orvian/_workitems/edit/284996",
      "https://dev.azure.com/atlax/Orvian/_workitems/edit/284996/?view=x",
    ]) {
      expect(normalizeWorkUnit("azure_devops", raw)).toBe("284996");
    }
  });

  test("rejects what is not a work item", () => {
    for (const raw of [
      "",
      "0",
      "0123",
      "PR#470",
      "login-rate-limit",
      "12345678901",
      "AB#",
      "https://dev.azure.com/atlax/Orvian/_workitems/edit/284996abc",
    ]) {
      expect(normalizeWorkUnit("azure_devops", raw)).toBeNull();
    }
  });
});

describe("normalizeWorkUnit — slug", () => {
  test("takes kebab-case as written, trimmed", () => {
    expect(normalizeWorkUnit("slug", " login-rate-limit ")).toBe("login-rate-limit");
    expect(normalizeWorkUnit("slug", "284996-login")).toBe("284996-login");
  });

  test("does not fix a slug behind the caller's back", () => {
    for (const raw of [
      "Login-Rate-Limit",
      "login_rate_limit",
      "login--rate",
      "-login",
      "a b",
      "",
    ]) {
      expect(normalizeWorkUnit("slug", raw)).toBeNull();
    }
    expect(normalizeWorkUnit("slug", "x".repeat(101))).toBeNull();
  });
});

describe("workUnitFromBranch", () => {
  test("slug projects take the last segment of a <type>/<slug> branch", () => {
    expect(workUnitFromBranch("slug", "feat/diseno-ticket-centrico")).toBe(
      "diseno-ticket-centrico",
    );
    expect(workUnitFromBranch("slug", "refs/heads/fix/privilegios-por-defecto")).toBe(
      "privilegios-por-defecto",
    );
  });

  test("Azure DevOps projects take the work item the slug starts with", () => {
    expect(workUnitFromBranch("azure_devops", "feat/284996-login-rate-limit")).toBe("284996");
    expect(workUnitFromBranch("azure_devops", "fix/284996")).toBe("284996");
    expect(workUnitFromBranch("azure_devops", "feat/login-rate-limit")).toBeNull();
  });

  test("integration branches are not units of work", () => {
    for (const branch of ["main", "dev", "HEAD", ""]) {
      expect(workUnitFromBranch("slug", branch)).toBeNull();
      expect(workUnitFromBranch("azure_devops", branch)).toBeNull();
    }
  });

  test("a branch whose last segment is not kebab-case gives nothing", () => {
    expect(workUnitFromBranch("slug", "feat/Login_Rate")).toBeNull();
  });

  test("only the harness branch types, one level deep, name a unit of work", () => {
    for (const branch of [
      "release/2026-12",
      "hotfix/3-typos",
      "user/main",
      "dependabot/npm_and_yarn/zod-4",
      "feat/nested/login-rate-limit",
    ]) {
      expect(workUnitFromBranch("slug", branch)).toBeNull();
      expect(workUnitFromBranch("azure_devops", branch)).toBeNull();
    }
    for (const type of ["feat", "fix", "chore", "docs", "refactor", "test", "perf"]) {
      expect(workUnitFromBranch("slug", `${type}/login-rate-limit`)).toBe("login-rate-limit");
    }
  });
});
