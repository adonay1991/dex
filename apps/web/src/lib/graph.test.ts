import { describe, expect, test } from "bun:test";
import {
  buildCanvas,
  type GraphDecision,
  type GraphRelation,
  neighborhood,
  normalizeRelations,
} from "./graph";

// The fixture is the seeded archive (the three Casara cases): two supersede chains, one
// dependency and one conflict. It is the smallest graph that exercises every relation
// type and still has an unlinked record.

function decision(number: number, over: Partial<GraphDecision> = {}): GraphDecision {
  return {
    id: `d${number}`,
    number,
    title: `Decision ${number}`,
    status: "decided",
    decision_type: "architecture",
    project_id: "p1",
    updated_at: "2026-07-25T10:00:00Z",
    ...over,
  };
}

const DECISIONS: GraphDecision[] = [
  decision(1, { status: "superseded" }),
  decision(2, { decision_type: "agreement" }),
  decision(3),
  decision(4, { status: "superseded" }),
  decision(5),
  decision(6, { decision_type: "workaround" }),
];

const RELATIONS: GraphRelation[] = [
  {
    id: "r1",
    from_decision_id: "d1",
    to_decision_id: "d2",
    relation_type: "conflicts_with",
    note: null,
  },
  {
    id: "r2",
    from_decision_id: "d3",
    to_decision_id: "d1",
    relation_type: "supersedes",
    note: null,
  },
  {
    id: "r3",
    from_decision_id: "d3",
    to_decision_id: "d2",
    relation_type: "depends_on",
    note: null,
  },
  {
    id: "r4",
    from_decision_id: "d5",
    to_decision_id: "d4",
    relation_type: "supersedes",
    note: null,
  },
];

describe("normalizeRelations", () => {
  test("drops relations pointing outside the visible set", () => {
    const kept = normalizeRelations([decision(1), decision(3)], RELATIONS);
    expect(kept.map((relation) => relation.id)).toEqual(["r2"]);
  });

  test("orients conflicts_with canonically and collapses the mirrored pair", () => {
    const mirrored: GraphRelation[] = [
      ...RELATIONS,
      {
        id: "r9",
        from_decision_id: "d2",
        to_decision_id: "d1",
        relation_type: "conflicts_with",
        note: null,
      },
    ];
    const conflicts = normalizeRelations(DECISIONS, mirrored).filter(
      (relation) => relation.relation_type === "conflicts_with",
    );
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]?.from_decision_id).toBe("d1");
    expect(conflicts[0]?.to_decision_id).toBe("d2");
  });

  test("keeps two different relation types between the same pair", () => {
    const both: GraphRelation[] = [
      {
        id: "r2",
        from_decision_id: "d3",
        to_decision_id: "d1",
        relation_type: "supersedes",
        note: null,
      },
      {
        id: "r5",
        from_decision_id: "d3",
        to_decision_id: "d1",
        relation_type: "depends_on",
        note: null,
      },
    ];
    expect(normalizeRelations(DECISIONS, both)).toHaveLength(2);
  });

  test("ignores self-references", () => {
    const loop: GraphRelation[] = [
      {
        id: "r7",
        from_decision_id: "d1",
        to_decision_id: "d1",
        relation_type: "depends_on",
        note: null,
      },
    ];
    expect(normalizeRelations(DECISIONS, loop)).toHaveLength(0);
  });
});

describe("neighborhood", () => {
  test("depth 1 reaches direct neighbours in either direction", () => {
    expect([...neighborhood(RELATIONS, "d1", 1)].sort()).toEqual(["d1", "d2", "d3"]);
  });

  test("depth 2 reaches one hop further", () => {
    expect([...neighborhood(RELATIONS, "d5", 2)].sort()).toEqual(["d4", "d5"]);
    expect([...neighborhood(RELATIONS, "d2", 2)].sort()).toEqual(["d1", "d2", "d3"]);
  });

  test("depth all walks the whole connected component and never leaves it", () => {
    expect([...neighborhood(RELATIONS, "d3", "all")].sort()).toEqual(["d1", "d2", "d3"]);
    expect([...neighborhood(RELATIONS, "d6", "all")]).toEqual(["d6"]);
  });
});

describe("buildCanvas", () => {
  test("hides unlinked records by default and reports how many", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    expect(graph.nodes.map((node) => node.data.number)).toEqual([1, 2, 3, 4, 5]);
    expect(graph.hiddenUnlinked).toBe(1);
    expect(graph.edges).toHaveLength(4);
  });

  test("includeUnlinked keeps the lonely record on the table", () => {
    const graph = buildCanvas({
      decisions: DECISIONS,
      relations: RELATIONS,
      includeUnlinked: true,
    });
    expect(graph.nodes).toHaveLength(6);
    expect(graph.hiddenUnlinked).toBe(0);
  });

  test("a single record with no relations still gets a position", () => {
    const graph = buildCanvas({ decisions: [decision(6)], relations: [], includeUnlinked: true });
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
    expect(Number.isFinite(graph.nodes[0]?.position.x)).toBe(true);
    expect(Number.isFinite(graph.nodes[0]?.position.y)).toBe(true);
  });

  test("focus narrows to the neighbourhood and marks the focused record", () => {
    const graph = buildCanvas({
      decisions: DECISIONS,
      relations: RELATIONS,
      focusId: "d1",
      depth: 1,
    });
    expect(graph.nodes.map((node) => node.data.number)).toEqual([1, 2, 3]);
    expect(graph.nodes.filter((node) => node.data.focused).map((node) => node.data.number)).toEqual(
      [1],
    );
  });

  test("focus on an unlinked record shows it alone", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS, focusId: "d6" });
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toHaveLength(0);
  });

  test("the predecessor is ranked above the successor", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    const positions = new Map(
      graph.nodes.map((node) => [node.data.number, node.position] as const),
    );
    // DEC-3 supersedes DEC-1, DEC-5 supersedes DEC-4: the replaced record reads first.
    expect(positions.get(1)?.y ?? 0).toBeLessThan(positions.get(3)?.y ?? 0);
    expect(positions.get(4)?.y ?? 0).toBeLessThan(positions.get(5)?.y ?? 0);
    // DEC-3 depends on DEC-2, so the dependency floats above it too.
    expect(positions.get(2)?.y ?? 0).toBeLessThan(positions.get(3)?.y ?? 0);
  });

  test("directed relations leave the top and land on the bottom", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    const supersede = graph.edges.find((edge) => edge.id === "r2");
    expect(supersede?.sourceHandle).toBe("s-top");
    expect(supersede?.targetHandle).toBe("t-bottom");
    expect(supersede?.data.label).toBe("supersedes");
    expect(supersede?.data.symmetric).toBe(false);
    expect(supersede?.data.fromNumber).toBe(3);
    expect(supersede?.data.toNumber).toBe(1);
  });

  test("the symmetric relation is drawn without a hierarchy handle pair", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    const conflict = graph.edges.find((edge) => edge.id === "r1");
    expect(conflict?.data.symmetric).toBe(true);
    expect(conflict?.data.label).toBe("conflicts with");
    const sides = `${conflict?.sourceHandle}/${conflict?.targetHandle}`;
    expect(["s-left/t-right", "s-right/t-left", "s-top/t-bottom", "s-bottom/t-top"]).toContain(
      sides,
    );
  });

  // Where the label is actually drawn (RelationEdge's `midpointOf`) depends on the route
  // React Flow renders at runtime — handle positions measured in the browser, not
  // anything `buildCanvas` computes. A unit test asserting on a label position here would
  // assert on a value nothing draws with; that honestly belongs to browser-level coverage
  // instead. What this layer does own is the routing waypoints (`data.points`), which
  // RelationEdge does consume, so that is what stays under test: a waypoint landing inside
  // a card is exactly the "line starts at the wrong record" failure the routing exists to
  // prevent.
  test("routed waypoints clear every card", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    for (const edge of graph.edges) {
      for (const point of edge.data.points) {
        for (const node of graph.nodes) {
          const insideX = point.x > node.position.x && point.x < node.position.x + 244;
          const insideY = point.y > node.position.y && point.y < node.position.y + 104;
          expect(insideX && insideY).toBe(false);
        }
      }
    }
  });

  test("a relation that crosses a rank is routed around what sits in between", () => {
    const graph = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    // DEC-3 depends on DEC-2, two ranks up, with DEC-1 in the way.
    const dependsOn = graph.edges.find((edge) => edge.id === "r3");
    expect((dependsOn?.data.points.length ?? 0) > 0).toBe(true);
  });

  test("the layout is deterministic: same archive, same picture", () => {
    const shuffled = [...DECISIONS].reverse();
    const first = buildCanvas({ decisions: DECISIONS, relations: RELATIONS });
    const second = buildCanvas({ decisions: shuffled, relations: [...RELATIONS].reverse() });
    expect(JSON.stringify(second.nodes)).toBe(JSON.stringify(first.nodes));
    expect(JSON.stringify(second.edges)).toBe(JSON.stringify(first.edges));
  });

  test("nodes never overlap", () => {
    const graph = buildCanvas({
      decisions: DECISIONS,
      relations: RELATIONS,
      includeUnlinked: true,
    });
    for (const a of graph.nodes) {
      for (const b of graph.nodes) {
        if (a.id === b.id) continue;
        const apart =
          Math.abs(a.position.x - b.position.x) >= 244 ||
          Math.abs(a.position.y - b.position.y) >= 104;
        expect(apart).toBe(true);
      }
    }
  });
});
