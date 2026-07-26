import { describe, expect, test } from "bun:test";
import {
  decisionCreateInputSchema,
  eventAppendInputSchema,
  extractionResultSchema,
} from "../src/schemas";

describe("decisionCreateInputSchema", () => {
  test("minimal capture is just a title (anti-friction floor); defaults to draft", () => {
    const r = decisionCreateInputSchema.safeParse({ title: "Restore same-campaign idempotency" });
    expect(r.success).toBe(true);
    if (r.success) {
      expect(r.data.decisionType).toBe("other");
      // Safe default for the channel that omits it (agents, §4.8); human fast paths
      // pass "decided" explicitly.
      expect(r.data.initialStatus).toBe("draft");
      expect(r.data.tags).toEqual([]);
    }
  });

  test("workaround without reviewBy is rejected (contract CHECK)", () => {
    const r = decisionCreateInputSchema.safeParse({
      title: "Switch 6 pro automations to TASK_FINISHED",
      decisionType: "workaround",
    });
    expect(r.success).toBe(false);
  });

  test("workaround with reviewBy passes", () => {
    const r = decisionCreateInputSchema.safeParse({
      title: "Switch 6 pro automations to TASK_FINISHED",
      decisionType: "workaround",
      reviewBy: "2026-09-01",
    });
    expect(r.success).toBe(true);
  });

  test("title bounds enforced", () => {
    expect(decisionCreateInputSchema.safeParse({ title: "ab" }).success).toBe(false);
    expect(decisionCreateInputSchema.safeParse({ title: "x".repeat(201) }).success).toBe(false);
  });
});

describe("eventAppendInputSchema", () => {
  test("system-only event types are not user-appendable", () => {
    expect(eventAppendInputSchema.safeParse({ eventType: "review_due" }).success).toBe(false);
    expect(eventAppendInputSchema.safeParse({ eventType: "superseded" }).success).toBe(false);
    expect(
      eventAppendInputSchema.safeParse({ eventType: "consequence_observed", body: "it broke" })
        .success,
    ).toBe(true);
  });

  test("an annotation with nothing written in it is not an entry", () => {
    // The log is append-only: a blank note cannot be taken back, so it is refused up front.
    for (const eventType of ["clarified", "noted", "implemented", "consequence_observed"]) {
      expect(eventAppendInputSchema.safeParse({ eventType }).success).toBe(false);
      expect(eventAppendInputSchema.safeParse({ eventType, body: "   " }).success).toBe(false);
      expect(eventAppendInputSchema.safeParse({ eventType, body: "something" }).success).toBe(true);
    }
  });

  test("a transition needs no body: deciding says it by happening", () => {
    for (const eventType of ["proposed", "decided", "challenged", "reaffirmed", "reverted"]) {
      expect(eventAppendInputSchema.safeParse({ eventType }).success).toBe(true);
    }
  });

  test("retracted requires a target event id", () => {
    expect(eventAppendInputSchema.safeParse({ eventType: "retracted" }).success).toBe(false);
    expect(
      eventAppendInputSchema.safeParse({
        eventType: "retracted",
        retractsEventId: "0b0b2c76-1111-4222-a333-444455556666",
      }).success,
    ).toBe(true);
  });

  test("review_extended requires the new reviewBy date", () => {
    expect(eventAppendInputSchema.safeParse({ eventType: "review_extended" }).success).toBe(false);
    expect(
      eventAppendInputSchema.safeParse({ eventType: "review_extended", reviewBy: "2026-10-01" })
        .success,
    ).toBe(true);
  });
});

describe("extractionResultSchema (shared with the dex-extract skill)", () => {
  test("accepts a realistic candidate", () => {
    const r = extractionResultSchema.safeParse({
      candidates: [
        {
          statement:
            "Switch the 6 production automations to TASK_FINISHED as a temporary workaround",
          status: "decided",
          decisionType: "workaround",
          contextSummary: "CAMPAIGN_DAY_ENDED never fires in any environment",
          rationale: "per-task completion wins the race against the Phase 5b sweep",
          alternatives: [],
          participants: [{ name: "Francisco", roleHint: "PO" }],
          occurredAtHint: "2026-07-22",
          involvesThirdParty: null,
          reviewHint: "revisit in ~2 weeks",
          supportingQuotes: [{ speaker: "Adonay", text: "switch the 6 prod automations for now" }],
          suggestedTags: ["automations"],
          confidence: 0.86,
        },
      ],
      openQuestions: [],
    });
    expect(r.success).toBe(true);
  });

  test("confidence outside 0–1 is rejected", () => {
    const r = extractionResultSchema.safeParse({
      candidates: [
        {
          statement: "x",
          status: "decided",
          decisionType: "other",
          contextSummary: "",
          rationale: null,
          alternatives: [],
          participants: [],
          occurredAtHint: null,
          involvesThirdParty: null,
          reviewHint: null,
          supportingQuotes: [],
          suggestedTags: [],
          confidence: 1.2,
        },
      ],
      openQuestions: [],
    });
    expect(r.success).toBe(false);
  });
});
