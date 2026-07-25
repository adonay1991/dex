import { describe, expect, test } from "bun:test";
import { parseEvidenceRef } from "../src/evidence";

describe("parseEvidenceRef", () => {
  test("GitHub PR URL", () => {
    expect(parseEvidenceRef("https://github.com/A360-AI-Platform/casara/pull/470")).toEqual({
      kind: "pull_request",
      provider: "github",
      externalRef: "A360-AI-Platform/casara#470",
      url: "https://github.com/A360-AI-Platform/casara/pull/470",
    });
  });

  test("GitHub commit URL", () => {
    const r = parseEvidenceRef("https://github.com/org/repo/commit/163147bacd12");
    expect(r?.kind).toBe("commit");
    expect(r?.provider).toBe("github");
    expect(r?.externalRef).toBe("163147bacd12");
  });

  test("short PR refs need project context", () => {
    for (const input of ["PR#470", "pr:470", "#470"]) {
      const r = parseEvidenceRef(input);
      expect(r?.kind).toBe("pull_request");
      expect(r?.externalRef).toBe("#470");
      expect(r?.needsProjectContext).toBe(true);
    }
  });

  test("Azure DevOps work item — short and URL forms", () => {
    expect(parseEvidenceRef("AB#267417")).toMatchObject({
      kind: "work_item",
      provider: "azure_devops",
      externalRef: "267417",
    });
    expect(parseEvidenceRef("ado:267417")?.externalRef).toBe("267417");
    const url = parseEvidenceRef("https://dev.azure.com/atlax/Casara/_workitems/edit/267417");
    expect(url?.kind).toBe("work_item");
    expect(url?.externalRef).toBe("267417");
  });

  test("Azure DevOps PR URL", () => {
    const r = parseEvidenceRef("https://dev.azure.com/atlax/Casara/_git/casara/pullrequest/88");
    expect(r?.kind).toBe("pull_request");
    expect(r?.provider).toBe("azure_devops");
    expect(r?.externalRef).toBe("88");
  });

  test("bare SHA resolves as commit against project repo", () => {
    const r = parseEvidenceRef("163147b");
    expect(r).toMatchObject({ kind: "commit", externalRef: "163147b", needsProjectContext: true });
    // Too short to be a SHA:
    expect(parseEvidenceRef("163147")?.kind).not.toBe("commit");
  });

  test("meeting ref carries its date", () => {
    expect(parseEvidenceRef("meeting:2026-07-22")).toEqual({
      kind: "meeting",
      occurredAt: "2026-07-22",
    });
  });

  test("generic URL falls back to kind url", () => {
    expect(parseEvidenceRef("https://example.com/doc")?.kind).toBe("url");
  });

  test("all-digit strings are ambiguous and rejected (require AB#/PR#/# prefix)", () => {
    // A 7-digit ADO work item id must NOT silently become a commit SHA.
    expect(parseEvidenceRef("2674170")).toBeNull();
    expect(parseEvidenceRef("470")).toBeNull();
  });

  test("impossible meeting dates are rejected", () => {
    expect(parseEvidenceRef("meeting:2026-13-99")).toBeNull();
    expect(parseEvidenceRef("meeting:2026-02-31")).toBeNull();
  });

  test("unparseable input returns null", () => {
    expect(parseEvidenceRef("")).toBeNull();
    expect(parseEvidenceRef("just some words")).toBeNull();
  });
});
