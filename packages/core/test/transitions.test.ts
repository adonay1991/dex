import { describe, expect, test } from "bun:test";
import {
  appendableEventTypes,
  isTerminal,
  isTransitional,
  type ProjectableEvent,
  recomputeStatus,
} from "../src/transitions";

// These tests double as the behavioral spec for the SQL `recompute_decision_status`
// function: any divergence between this file and the migration is a bug.

let autoSeq = 0;
function ev(
  partial: Partial<ProjectableEvent> & Pick<ProjectableEvent, "eventType">,
): ProjectableEvent {
  autoSeq += 1;
  return {
    id: partial.id ?? `evt-${autoSeq}`,
    eventType: partial.eventType,
    occurredAt: partial.occurredAt ?? `2026-01-01T00:00:0${autoSeq % 10}Z`,
    recordedAt: partial.recordedAt ?? partial.occurredAt ?? `2026-01-01T00:00:0${autoSeq % 10}Z`,
    seq: partial.seq ?? autoSeq,
    retractsEventId: partial.retractsEventId ?? null,
  };
}

describe("recomputeStatus — casara real cases (DESIGN §1)", () => {
  test("case 1 · leads idempotency: retroactive decided → consequence → challenged → superseded", () => {
    // Registered on 2026-07-23, backdated to March. Full lifecycle of the original
    // decision "Drop unique(campaignId, contactId) on leads".
    const events: ProjectableEvent[] = [
      ev({
        eventType: "decided",
        occurredAt: "2026-03-04T10:00:00Z",
        recordedAt: "2026-07-23T09:00:00Z",
        seq: 1,
      }),
      ev({
        eventType: "consequence_observed",
        occurredAt: "2026-07-23T09:05:00Z",
        recordedAt: "2026-07-23T09:05:00Z",
        seq: 2,
      }),
      ev({
        eventType: "challenged",
        occurredAt: "2026-07-23T09:10:00Z",
        recordedAt: "2026-07-23T09:10:00Z",
        seq: 3,
      }),
      ev({
        eventType: "superseded",
        occurredAt: "2026-07-23T09:57:00Z",
        recordedAt: "2026-07-23T09:57:00Z",
        seq: 4,
      }),
    ];
    expect(recomputeStatus(events)).toBe("superseded");
    // Posthumous consequences remain recordable, nothing else transitions.
    expect(appendableEventTypes("superseded")).toContain("consequence_observed");
    expect(appendableEventTypes("superseded")).not.toContain("decided");
  });

  test("case 2 · wave identity: fully retroactive registration in one sitting", () => {
    const events: ProjectableEvent[] = [
      ev({
        eventType: "decided",
        occurredAt: "2026-04-10T00:00:00Z",
        recordedAt: "2026-07-24T12:00:00Z",
        seq: 1,
      }),
      ev({
        eventType: "consequence_observed",
        occurredAt: "2026-07-24T08:00:00Z",
        recordedAt: "2026-07-24T12:01:00Z",
        seq: 2,
      }),
      ev({
        eventType: "challenged",
        occurredAt: "2026-07-24T09:00:00Z",
        recordedAt: "2026-07-24T12:02:00Z",
        seq: 3,
      }),
      ev({
        eventType: "superseded",
        occurredAt: "2026-07-24T10:28:00Z",
        recordedAt: "2026-07-24T12:03:00Z",
        seq: 4,
      }),
    ];
    expect(recomputeStatus(events)).toBe("superseded");
  });

  test("case 3 · CAMPAIGN_DAY_ENDED workaround: decided; review_due does NOT auto-challenge", () => {
    const events: ProjectableEvent[] = [
      ev({ eventType: "decided", occurredAt: "2026-07-22T11:45:00Z", seq: 1 }),
      ev({ eventType: "clarified", occurredAt: "2026-07-22T12:00:00Z", seq: 2 }),
      // System event when review_by expires — an overlay trigger, never a transition
      // (contract fix: `challenged` is reserved for humans).
      ev({ eventType: "review_due", occurredAt: "2026-09-01T00:00:00Z", seq: 3 }),
    ];
    expect(recomputeStatus(events)).toBe("decided");
  });
});

describe("recomputeStatus — backdating (critique fix: order by occurredAt, not insertion)", () => {
  test("historical challenged inserted AFTER a later reaffirmed projects `decided`", () => {
    // Real-world order: challenged (April) → reaffirmed (June).
    // Insertion order: reaffirmed first (June, live), challenged later (July, from an old chat).
    const events: ProjectableEvent[] = [
      ev({
        eventType: "decided",
        occurredAt: "2026-01-10T00:00:00Z",
        recordedAt: "2026-01-10T00:00:00Z",
        seq: 1,
      }),
      ev({
        eventType: "reaffirmed",
        occurredAt: "2026-06-15T00:00:00Z",
        recordedAt: "2026-06-15T00:00:00Z",
        seq: 2,
      }),
      ev({
        eventType: "challenged",
        occurredAt: "2026-04-02T00:00:00Z",
        recordedAt: "2026-07-25T00:00:00Z",
        seq: 3,
      }),
    ];
    expect(recomputeStatus(events)).toBe("decided");
  });

  test("tie on occurredAt breaks by recordedAt, then seq", () => {
    const t = "2026-05-01T09:00:00Z";
    const events: ProjectableEvent[] = [
      ev({ eventType: "decided", occurredAt: t, recordedAt: "2026-05-01T09:00:01Z", seq: 1 }),
      ev({ eventType: "challenged", occurredAt: t, recordedAt: "2026-05-01T09:00:02Z", seq: 2 }),
    ];
    expect(recomputeStatus(events)).toBe("challenged");
  });

  test("mixed UTC offsets order by INSTANT, matching timestamptz semantics in SQL", () => {
    // "13:45+02:00" is 11:45Z — chronologically BEFORE "11:50Z" although the string
    // sorts after it. The projection must say "reverted" (the true latest event).
    const events: ProjectableEvent[] = [
      ev({
        eventType: "decided",
        occurredAt: "2026-07-22T13:45:00+02:00",
        recordedAt: "2026-07-22T13:45:00+02:00",
        seq: 1,
      }),
      ev({
        eventType: "reverted",
        occurredAt: "2026-07-22T11:50:00Z",
        recordedAt: "2026-07-22T11:50:00Z",
        seq: 2,
      }),
    ];
    expect(recomputeStatus(events)).toBe("reverted");
  });
});

describe("recomputeStatus — merged short-circuit (§4.4: applied by RPC, never derived)", () => {
  test("merged wins over any event history, including posthumous appends", () => {
    const events: ProjectableEvent[] = [
      ev({ eventType: "decided", occurredAt: "2026-07-01T00:00:00Z", seq: 1 }),
      ev({ eventType: "noted", occurredAt: "2026-07-10T00:00:00Z", seq: 2 }),
    ];
    expect(recomputeStatus(events, { merged: true })).toBe("merged");
    expect(recomputeStatus([], { merged: true })).toBe("merged");
  });
});

describe("recomputeStatus — retraction (agents make mistakes daily)", () => {
  test("a retracted `reverted` no longer projects; status returns to decided", () => {
    const events: ProjectableEvent[] = [
      ev({ id: "e1", eventType: "decided", occurredAt: "2026-07-01T00:00:00Z", seq: 1 }),
      // Hallucinated by an agent:
      ev({ id: "e2", eventType: "reverted", occurredAt: "2026-07-02T00:00:00Z", seq: 2 }),
      // Human correction — an act of record, not an edit:
      ev({
        id: "e3",
        eventType: "retracted",
        occurredAt: "2026-07-02T01:00:00Z",
        seq: 3,
        retractsEventId: "e2",
      }),
    ];
    expect(recomputeStatus(events)).toBe("decided");
  });

  test("retracting a retraction reinstates the original event (append-only undo of undo)", () => {
    const events: ProjectableEvent[] = [
      ev({ id: "e1", eventType: "decided", occurredAt: "2026-07-01T00:00:00Z", seq: 1 }),
      ev({ id: "e2", eventType: "reverted", occurredAt: "2026-07-02T00:00:00Z", seq: 2 }),
      // Agent retracts the reverted by mistake…
      ev({
        id: "e3",
        eventType: "retracted",
        occurredAt: "2026-07-02T01:00:00Z",
        seq: 3,
        retractsEventId: "e2",
      }),
      // …and a human undoes the bad retraction: e2 counts again.
      ev({
        id: "e4",
        eventType: "retracted",
        occurredAt: "2026-07-02T02:00:00Z",
        seq: 4,
        retractsEventId: "e3",
      }),
    ];
    expect(recomputeStatus(events)).toBe("reverted");
  });

  test("retracting a non-transitional event changes nothing", () => {
    const events: ProjectableEvent[] = [
      ev({ id: "a", eventType: "decided", occurredAt: "2026-07-01T00:00:00Z", seq: 1 }),
      ev({ id: "b", eventType: "noted", occurredAt: "2026-07-02T00:00:00Z", seq: 2 }),
      ev({
        id: "c",
        eventType: "retracted",
        occurredAt: "2026-07-03T00:00:00Z",
        seq: 3,
        retractsEventId: "b",
      }),
    ];
    expect(recomputeStatus(events)).toBe("decided");
  });
});

describe("basics", () => {
  test("no transitional events → draft", () => {
    expect(recomputeStatus([])).toBe("draft");
    expect(recomputeStatus([ev({ eventType: "noted" })])).toBe("draft");
  });

  test("proposed → draft; decided fast-path → decided", () => {
    expect(recomputeStatus([ev({ eventType: "proposed" })])).toBe("draft");
    expect(recomputeStatus([ev({ eventType: "decided" })])).toBe("decided");
  });

  test("transitional/terminal classification is consistent with the contract", () => {
    expect(isTransitional("decided")).toBe(true);
    expect(isTransitional("review_due")).toBe(false);
    expect(isTransitional("consequence_observed")).toBe(false);
    expect(isTerminal("merged")).toBe(true);
    expect(isTerminal("challenged")).toBe(false);
  });
});
