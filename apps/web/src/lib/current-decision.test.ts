import { describe, expect, test } from "bun:test";
import type { DecisionStatus } from "@dex/core";
import { type Db, type DecisionRow, resolveCurrentDecision } from "./decisions";

/**
 * The banner that takes a reader from an old permalink to the decision in force. Two ways
 * it used to lie, both reproduced here:
 *
 *  - it only followed the `supersedes` relation when the record was exactly `superseded`,
 *    while `supersede_decision` records lineage towards ANY terminal record without
 *    re-transitioning it — so a `reverted` record with a live successor said "nothing
 *    replaces it" two inches above a relations rail naming that successor;
 *  - it labelled the end of the chain with the verb of the first hop, claiming a relation
 *    that was never written ("superseded by" the record it was merged into, two hops away).
 */

let nextId = 0;
function decision(status: DecisionStatus, over: Partial<DecisionRow> = {}): DecisionRow {
  nextId += 1;
  return {
    id: `id-${nextId}`,
    number: nextId,
    title: `Decision ${nextId}`,
    status,
    merged_into_id: null,
    ...over,
  } as DecisionRow;
}

interface Supersedes {
  from: string;
  to: string;
}

/** Records which query shapes were issued, so an ordering guarantee can be asserted. */
interface FakeDb {
  db: Db;
  relationQueryOrdered: () => boolean;
}

function fakeDb(rows: DecisionRow[], relations: Supersedes[]): FakeDb {
  let ordered = false;
  const db = {
    from(table: string) {
      const filters: Record<string, string> = {};
      const builder = {
        select: () => builder,
        eq: (column: string, value: string) => {
          filters[column] = value;
          return builder;
        },
        order: () => {
          ordered = true;
          return builder;
        },
        limit: () => builder,
        maybeSingle: async () => {
          if (table === "decision") {
            return { data: rows.find((row) => row.id === filters.id) ?? null };
          }
          const hit = relations
            .filter((relation) => relation.to === filters.to_decision_id)
            .sort((a, b) => a.from.localeCompare(b.from))[0];
          return { data: hit ? { from_decision_id: hit.from } : null };
        },
      };
      return builder;
    },
  };
  return { db: db as unknown as Db, relationQueryOrdered: () => ordered };
}

describe("resolveCurrentDecision", () => {
  test("follows a supersedes relation recorded against a reverted decision", async () => {
    const reverted = decision("reverted");
    const successor = decision("decided");
    const { db } = fakeDb(
      [reverted, successor],
      [{ from: successor.id, to: reverted.id }], // lineage without re-transition (§4.6)
    );

    const current = await resolveCurrentDecision(db, reverted);

    expect(current).toEqual({
      kind: "current",
      number: successor.number,
      title: successor.title,
      status: "decided",
      via: { number: successor.number, how: "superseded" },
      hops: 1,
    });
  });

  test("names the recorded hop, not the end of the chain, when they differ", async () => {
    const first = decision("superseded");
    const middle = decision("merged");
    const live = decision("decided");
    middle.merged_into_id = live.id;
    const { db } = fakeDb([first, middle, live], [{ from: middle.id, to: first.id }]);

    const current = await resolveCurrentDecision(db, first);

    expect(current?.kind).toBe("current");
    expect(current?.number).toBe(live.number); // where the reader must end up
    expect(current?.via).toEqual({ number: middle.number, how: "superseded" }); // what the log says
    expect(current?.hops).toBe(2);
  });

  test("a single merge hop is labelled as a merge", async () => {
    const duplicate = decision("merged");
    const survivor = decision("decided");
    duplicate.merged_into_id = survivor.id;
    const { db } = fakeDb([duplicate, survivor], []);

    const current = await resolveCurrentDecision(db, duplicate);

    expect(current?.via).toEqual({ number: survivor.number, how: "merged" });
    expect(current?.hops).toBe(1);
  });

  test("nothing pointing forward stays null, so the fallback copy is honest", async () => {
    const reverted = decision("reverted");
    const { db } = fakeDb([reverted], []);

    expect(await resolveCurrentDecision(db, reverted)).toBe(null);
  });

  test("a chain that ends terminal reports the dead end", async () => {
    const first = decision("superseded");
    const dead = decision("reverted");
    const { db } = fakeDb([first, dead], [{ from: dead.id, to: first.id }]);

    const current = await resolveCurrentDecision(db, first);

    expect(current?.kind).toBe("dead_end");
    expect(current?.number).toBe(dead.number);
  });

  test("the successor lookup is ordered, so two successors cannot flip between loads", async () => {
    const superseded = decision("superseded");
    const a = decision("decided");
    const b = decision("decided");
    const { db, relationQueryOrdered } = fakeDb(
      [superseded, a, b],
      [
        { from: b.id, to: superseded.id },
        { from: a.id, to: superseded.id },
      ],
    );

    await resolveCurrentDecision(db, superseded);

    expect(relationQueryOrdered()).toBe(true);
  });
});
