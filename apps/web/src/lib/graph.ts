import dagre from "@dagrejs/dagre";
import {
  type DecisionRelationType,
  type DecisionStatus,
  type DecisionType,
  isTerminal,
} from "@dex/core";

// The archivist's table: decisions laid out as file cards, relations as the annotations
// that connect them. Pure — no React, no Supabase — so the layout is computed on the
// server, ships already positioned, and can be tested on its own.
//
// Reading direction (DESIGN §3): in `supersedes`, `from` is the SUCCESSOR and `to` the
// PREDECESSOR. The lineage must read one way, so the graph is ranked bottom-to-top: the
// predecessor sits above, the successor below, and the annotation between them reads
// source → target ("DEC-3 supersedes DEC-1"). Same shape for `depends_on` (the
// dependency floats above what needs it) and `reinstates`.

export const NODE_WIDTH = 244;
export const NODE_HEIGHT = 104;

// Tight enough that a long supersede chain still fits the frame at a readable zoom, wide
// enough for an arrowhead and a corner. Labels sit beside their line, not in the gutter.
const RANK_SEP = 84;
const NODE_SEP = 40;
const MARGIN = 36;

export type Depth = 1 | 2 | "all";

export interface GraphDecision {
  id: string;
  number: number;
  title: string;
  status: DecisionStatus;
  decision_type: DecisionType;
  project_id: string;
  updated_at: string;
}

export interface GraphRelation {
  id: string;
  from_decision_id: string;
  to_decision_id: string;
  relation_type: DecisionRelationType;
  note: string | null;
}

/** Handles are named by side; every card carries a source and a target on all four. */
export type Side = "top" | "bottom" | "left" | "right";

// Declared as type aliases, not interfaces: React Flow's generics require node and edge
// payloads to be assignable to Record<string, unknown>, which interfaces never are.
export type CanvasNodeData = {
  number: number;
  title: string;
  status: DecisionStatus;
  decisionType: DecisionType;
  terminal: boolean;
  /** True for the decision named in `?focus=` — the record pulled to the centre. */
  focused: boolean;
  degree: number;
};

export interface CanvasNode {
  id: string;
  type: "record";
  position: { x: number; y: number };
  data: CanvasNodeData;
}

export interface Point {
  x: number;
  y: number;
}

export type CanvasEdgeData = {
  relationType: DecisionRelationType;
  /** Reads source → target: "DEC-3 supersedes DEC-1". */
  label: string;
  note: string | null;
  /** `conflicts_with` has no direction; it is drawn without an arrowhead. */
  symmetric: boolean;
  fromNumber: number;
  toNumber: number;
  /**
   * Waypoints from the layout, ends excluded. An annotation that spans more than one rank
   * is routed around the cards in between — without them a line drawn straight to the
   * handle would pass behind an unrelated record and appear to start there.
   */
  points: Point[];
  /** Where the annotation is written: beside its line, clear of every card. */
  labelX: number;
  labelY: number;
};

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
  sourceHandle: string;
  targetHandle: string;
  type: "relation";
  data: CanvasEdgeData;
}

export interface CanvasGraph {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  /** Records in scope that carry no relation and were left off the table. */
  hiddenUnlinked: number;
}

export const RELATION_LABEL: Record<DecisionRelationType, string> = {
  supersedes: "supersedes",
  depends_on: "depends on",
  conflicts_with: "conflicts with",
  reinstates: "reinstates",
};

/** Lineage pulls harder than dependency, so the supersede chain stays a straight column. */
const RELATION_WEIGHT: Record<DecisionRelationType, number> = {
  supersedes: 4,
  reinstates: 3,
  depends_on: 2,
  conflicts_with: 1,
};

export function isSymmetric(relationType: DecisionRelationType): boolean {
  return relationType === "conflicts_with";
}

export function sourceHandleId(side: Side): string {
  return `s-${side}`;
}

export function targetHandleId(side: Side): string {
  return `t-${side}`;
}

/**
 * Drop dangling and duplicate relations, and give `conflicts_with` a single canonical
 * orientation (lowest id first — the same normalization the table's CHECK enforces), so
 * a symmetric pair recorded from either end draws exactly one annotation.
 */
export function normalizeRelations(
  decisions: readonly GraphDecision[],
  relations: readonly GraphRelation[],
): GraphRelation[] {
  const present = new Set(decisions.map((decision) => decision.id));
  const seen = new Set<string>();
  const out: GraphRelation[] = [];

  for (const relation of [...relations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const { from_decision_id: from, to_decision_id: to, relation_type: type } = relation;
    if (from === to) continue;
    if (!present.has(from) || !present.has(to)) continue;

    const flip = isSymmetric(type) && from > to;
    const a = flip ? to : from;
    const b = flip ? from : to;
    const key = `${a}|${b}|${type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(flip ? { ...relation, from_decision_id: a, to_decision_id: b } : relation);
  }

  return out;
}

/** Undirected adjacency: a neighbourhood does not care which end recorded the relation. */
export function buildAdjacency(relations: readonly GraphRelation[]): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    const set = adjacency.get(a) ?? new Set<string>();
    set.add(b);
    adjacency.set(a, set);
  };
  for (const relation of relations) {
    link(relation.from_decision_id, relation.to_decision_id);
    link(relation.to_decision_id, relation.from_decision_id);
  }
  return adjacency;
}

/**
 * Ids within `depth` hops of the root, root included. `"all"` walks the whole connected
 * component — the full lineage, however long the chain.
 */
export function neighborhood(
  relations: readonly GraphRelation[],
  rootId: string,
  depth: Depth = 1,
): Set<string> {
  const adjacency = buildAdjacency(relations);
  const limit = depth === "all" ? Number.POSITIVE_INFINITY : depth;
  const keep = new Set<string>([rootId]);
  let frontier = [rootId];

  for (let hop = 0; hop < limit && frontier.length > 0; hop += 1) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const neighbour of adjacency.get(id) ?? []) {
        if (keep.has(neighbour)) continue;
        keep.add(neighbour);
        next.push(neighbour);
      }
    }
    frontier = next;
  }

  return keep;
}

export interface DecisionFilters {
  projectId?: string | null;
  type?: DecisionType | null;
  /** Hide superseded, reverted and merged records — what is still in force. */
  liveOnly?: boolean;
}

export function filterDecisions(
  decisions: readonly GraphDecision[],
  filters: DecisionFilters,
): GraphDecision[] {
  return decisions.filter((decision) => {
    if (filters.projectId && decision.project_id !== filters.projectId) return false;
    if (filters.type && decision.decision_type !== filters.type) return false;
    if (filters.liveOnly && isTerminal(decision.status)) return false;
    return true;
  });
}

export interface BuildCanvasOptions {
  decisions: readonly GraphDecision[];
  relations: readonly GraphRelation[];
  /** Decision id from `?focus=DEC-n`; its neighbourhood becomes the whole view. */
  focusId?: string | null;
  depth?: Depth;
  /** Keep records that carry no relation. Off by default: the canvas is about linkage. */
  includeUnlinked?: boolean;
}

export function buildCanvas({
  decisions,
  relations,
  focusId = null,
  depth = 1,
  includeUnlinked = false,
}: BuildCanvasOptions): CanvasGraph {
  let scopedDecisions = [...decisions];
  let scopedRelations = normalizeRelations(scopedDecisions, relations);
  let hiddenUnlinked = 0;

  const focused = focusId ? scopedDecisions.find((decision) => decision.id === focusId) : undefined;

  if (focused) {
    const keep = neighborhood(scopedRelations, focused.id, depth);
    scopedDecisions = scopedDecisions.filter((decision) => keep.has(decision.id));
    scopedRelations = normalizeRelations(scopedDecisions, scopedRelations);
  } else if (!includeUnlinked) {
    const linked = new Set<string>();
    for (const relation of scopedRelations) {
      linked.add(relation.from_decision_id);
      linked.add(relation.to_decision_id);
    }
    const kept = scopedDecisions.filter((decision) => linked.has(decision.id));
    hiddenUnlinked = scopedDecisions.length - kept.length;
    scopedDecisions = kept;
  }

  return {
    ...layout(scopedDecisions, scopedRelations, focused?.id ?? null),
    hiddenUnlinked,
  };
}

interface Placed {
  x: number;
  y: number;
}

function layout(
  decisions: readonly GraphDecision[],
  relations: readonly GraphRelation[],
  focusId: string | null,
): { nodes: CanvasNode[]; edges: CanvasEdge[] } {
  // Sorted input in, sorted input out: the same archive must lay out the same way twice,
  // or a pasted link would open a different picture than the one that was shared.
  const ordered = [...decisions].sort((a, b) => a.number - b.number);
  const orderedRelations = [...relations].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const graph = new dagre.graphlib.Graph({ directed: true, multigraph: true });
  graph.setGraph({
    rankdir: "BT",
    nodesep: NODE_SEP,
    ranksep: RANK_SEP,
    marginx: MARGIN,
    marginy: MARGIN,
    ranker: "network-simplex",
  });
  graph.setDefaultEdgeLabel(() => ({}));

  for (const decision of ordered) {
    graph.setNode(decision.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }
  for (const relation of orderedRelations) {
    // minlen stays at 1 even for the symmetric case: dagre 3 cannot route a rank-0 edge.
    graph.setEdge(
      relation.from_decision_id,
      relation.to_decision_id,
      { weight: RELATION_WEIGHT[relation.relation_type], minlen: 1 },
      relation.id,
    );
  }

  dagre.layout(graph);

  const placed = new Map<string, Placed>();
  const degree = new Map<string, number>();
  for (const relation of orderedRelations) {
    degree.set(relation.from_decision_id, (degree.get(relation.from_decision_id) ?? 0) + 1);
    degree.set(relation.to_decision_id, (degree.get(relation.to_decision_id) ?? 0) + 1);
  }

  const nodes: CanvasNode[] = ordered.map((decision) => {
    const laid = graph.node(decision.id) as { x?: number; y?: number } | undefined;
    const centre: Placed = { x: laid?.x ?? 0, y: laid?.y ?? 0 };
    placed.set(decision.id, centre);
    return {
      id: decision.id,
      type: "record" as const,
      position: {
        x: Math.round(centre.x - NODE_WIDTH / 2),
        y: Math.round(centre.y - NODE_HEIGHT / 2),
      },
      data: {
        number: decision.number,
        title: decision.title,
        status: decision.status,
        decisionType: decision.decision_type,
        terminal: isTerminal(decision.status),
        focused: decision.id === focusId,
        degree: degree.get(decision.id) ?? 0,
      },
    };
  });

  const byId = new Map(ordered.map((decision) => [decision.id, decision] as const));
  const cards: Rect[] = nodes.map((node) => ({
    x: node.position.x,
    y: node.position.y,
    width: NODE_WIDTH,
    height: NODE_HEIGHT,
  }));

  const edges: CanvasEdge[] = orderedRelations.map((relation) => {
    const symmetric = isSymmetric(relation.relation_type);
    const from = placed.get(relation.from_decision_id);
    const to = placed.get(relation.to_decision_id);

    const route = graph.edge({
      v: relation.from_decision_id,
      w: relation.to_decision_id,
      name: relation.id,
    }) as { points?: Point[] } | undefined;
    // Ends are dropped: React Flow anchors those to the handles, exactly on the border.
    const points = (route?.points ?? [])
      .slice(1, -1)
      .map((point) => ({ x: Math.round(point.x), y: Math.round(point.y) }));

    // Each end leaves by the side that faces where the line is actually going, so a
    // routed annotation does not double back across its own card.
    const sourceSide = sideToward(from, points[0] ?? to);
    const targetSide = sideToward(to, points.at(-1) ?? from);

    const label = placeLabel(
      [borderPoint(from, sourceSide), ...points, borderPoint(to, targetSide)],
      cards,
    );

    return {
      id: relation.id,
      source: relation.from_decision_id,
      target: relation.to_decision_id,
      sourceHandle: sourceHandleId(sourceSide),
      targetHandle: targetHandleId(targetSide),
      type: "relation" as const,
      data: {
        relationType: relation.relation_type,
        label: RELATION_LABEL[relation.relation_type],
        note: relation.note,
        symmetric,
        fromNumber: byId.get(relation.from_decision_id)?.number ?? 0,
        toNumber: byId.get(relation.to_decision_id)?.number ?? 0,
        points,
        labelX: label.x,
        labelY: label.y,
      },
    };
  });

  return { nodes, edges };
}

/** Which side of `origin` faces `aim`. */
function sideToward(origin: Placed | undefined, aim: Placed | undefined): Side {
  const dx = (aim?.x ?? 0) - (origin?.x ?? 0);
  const dy = (aim?.y ?? 0) - (origin?.y ?? 0);
  if (Math.abs(dy) >= Math.abs(dx)) return dy >= 0 ? "bottom" : "top";
  return dx >= 0 ? "right" : "left";
}

/** Where a line meets the card border — the same point the handle sits on. */
function borderPoint(centre: Placed | undefined, side: Side): Point {
  const x = centre?.x ?? 0;
  const y = centre?.y ?? 0;
  if (side === "top") return { x, y: y - NODE_HEIGHT / 2 };
  if (side === "bottom") return { x, y: y + NODE_HEIGHT / 2 };
  if (side === "left") return { x: x - NODE_WIDTH / 2, y };
  return { x: x + NODE_WIDTH / 2, y };
}

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Roomy enough for "conflicts with", the longest word pair in the vocabulary. */
const LABEL_WIDTH = 96;
const LABEL_HEIGHT = 20;
const LABEL_GAP = 9;

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

function labelBox(centre: Point): Rect {
  return {
    x: centre.x - LABEL_WIDTH / 2,
    y: centre.y - LABEL_HEIGHT / 2,
    width: LABEL_WIDTH,
    height: LABEL_HEIGHT,
  };
}

/**
 * The annotation is written in the margin of the longest run of its line — the empty
 * channel the route was given — and on the side of it that is clear of every card. A
 * label written across the line hides what it describes; one written over a card belongs
 * to the wrong record. If both margins are taken, it goes on the line, which is at least
 * unambiguous.
 */
function placeLabel(route: Point[], cards: readonly Rect[]): Point {
  let best = { length: -1, mid: route[0] ?? { x: 0, y: 0 }, vertical: true };
  for (let index = 1; index < route.length; index += 1) {
    const a = route[index - 1];
    const b = route[index];
    if (!a || !b) continue;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    if (length > best.length) {
      best = {
        length,
        mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        vertical: Math.abs(dy) >= Math.abs(dx),
      };
    }
  }

  const offset = best.vertical ? LABEL_GAP + LABEL_WIDTH / 2 : LABEL_GAP + LABEL_HEIGHT / 2;
  const candidates: Point[] = best.vertical
    ? [
        { x: best.mid.x + offset, y: best.mid.y },
        { x: best.mid.x - offset, y: best.mid.y },
      ]
    : [
        { x: best.mid.x, y: best.mid.y - offset },
        { x: best.mid.x, y: best.mid.y + offset },
      ];

  for (const candidate of candidates) {
    const box = labelBox(candidate);
    if (!cards.some((card) => overlaps(box, card))) return candidate;
  }
  return best.mid;
}
