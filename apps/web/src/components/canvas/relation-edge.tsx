import {
  BaseEdge,
  type Edge,
  EdgeLabelRenderer,
  type EdgeProps,
  getSmoothStepPath,
  getStraightPath,
} from "@xyflow/react";
import { RELATION_HAND } from "@/components/canvas/ink";
import { useI18n } from "@/i18n/provider";
import { relationLabel } from "@/lib/format";
import type { CanvasEdgeData, Point } from "@/lib/graph";

// An annotation between two cards. Lineage is ruled orthogonally, like a connector drawn
// with a set square; a conflict is a straight double rule struck between the two records.
//
// When the layout handed over waypoints, they are followed: an annotation that crosses a
// rank has to go around the cards in between, or it reads as if it started at one of them.

export type RelationEdge = Edge<CanvasEdgeData, "relation">;

/** Pulls a point `radius` back from `from` towards `toward`, for the corner arcs. */
function retract(from: Point, toward: Point, radius: number): Point {
  const dx = toward.x - from.x;
  const dy = toward.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const ratio = Math.min(radius, length / 2) / length;
  return { x: from.x + dx * ratio, y: from.y + dy * ratio };
}

/**
 * The point halfway along the route by length. Labels are placed here rather than at the
 * layout's own label coordinates: dagre does not know about the smoothstep corners React
 * Flow renders, so those coordinates left labels floating beside an edge they did not
 * belong to.
 */
function midpointOf(points: Point[]): Point {
  const first = points[0];
  if (!first) return { x: 0, y: 0 };
  let total = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (a && b) total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1];
    const b = points[i];
    if (!a || !b) continue;
    const segment = Math.hypot(b.x - a.x, b.y - a.y);
    if (walked + segment >= total / 2) {
      const ratio = segment === 0 ? 0 : (total / 2 - walked) / segment;
      return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
    }
    walked += segment;
  }
  return points.at(-1) ?? first;
}

function polylinePath(points: Point[], radius = 9): string {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last) return "";
  let path = `M ${first.x},${first.y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1];
    const corner = points[index];
    const next = points[index + 1];
    if (!previous || !corner || !next) continue;
    const enter = retract(corner, previous, radius);
    const leave = retract(corner, next, radius);
    path += ` L ${enter.x},${enter.y} Q ${corner.x},${corner.y} ${leave.x},${leave.y}`;
  }
  return `${path} L ${last.x},${last.y}`;
}

export function RelationEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  data,
  selected,
}: EdgeProps<RelationEdge>) {
  const fmt = useI18n();
  const relationType = data?.relationType ?? "depends_on";
  const hand = RELATION_HAND[relationType];
  const waypoints = data?.points ?? [];

  const route: Point[] = [{ x: sourceX, y: sourceY }, ...waypoints, { x: targetX, y: targetY }];

  const path =
    waypoints.length > 0
      ? polylinePath(route)
      : data?.symmetric
        ? getStraightPath({ sourceX, sourceY, targetX, targetY })[0]
        : getSmoothStepPath({
            sourceX,
            sourceY,
            targetX,
            targetY,
            sourcePosition,
            targetPosition,
            borderRadius: 2,
          })[0];

  const emphasis = selected ? 0.8 : 0;
  const label = midpointOf(route);

  return (
    <>
      {hand.doubled ? (
        // Two rules from one path: a thick stroke with a paper-coloured stroke laid over
        // it. Cheaper than two offset paths and it stays parallel through every corner.
        // The strokes must be inline styles — React Flow's own `.react-flow__edge-path`
        // rule outranks a presentation attribute and would repaint this a plain grey 1px.
        <>
          <path
            d={path}
            className="react-flow__edge-path"
            style={{ fill: "none", stroke: hand.stroke, strokeWidth: hand.width * 3 + emphasis }}
          />
          <path
            d={path}
            style={{ fill: "none", stroke: "var(--color-paper)", strokeWidth: hand.width }}
          />
          {/* The hit target every other edge gets from BaseEdge. */}
          <path
            d={path}
            className="react-flow__edge-interaction"
            style={{ fill: "none", stroke: "transparent", strokeWidth: 20 }}
          />
        </>
      ) : (
        <BaseEdge
          path={path}
          markerEnd={markerEnd}
          style={{
            stroke: hand.stroke,
            strokeWidth: hand.width + emphasis,
            strokeDasharray: hand.dash,
            strokeLinecap: hand.dash === "1 4" ? "round" : "butt",
          }}
        />
      )}

      {/* Written on its own rule, halfway along the route that is actually drawn. */}
      <EdgeLabelRenderer>
        <span
          title={data?.note ?? undefined}
          className="nodrag nopan margin-note pointer-events-auto absolute rounded-[2px] border border-paper-line bg-paper px-1 py-px text-ink-soft"
          style={{
            transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)`,
            color: selected ? "var(--color-stamp)" : undefined,
          }}
        >
          {relationLabel(relationType, "outgoing", fmt)}
        </span>
      </EdgeLabelRenderer>
    </>
  );
}
