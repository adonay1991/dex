"use client";

import { formatDecisionRef } from "@dex/core";
import {
  Controls,
  MarkerType,
  MiniMap,
  type NodeMouseHandler,
  type OnSelectionChangeFunc,
  Panel,
  ReactFlow,
  useEdgesState,
  useNodesState,
} from "@xyflow/react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import "@xyflow/react/dist/style.css";
import { RELATION_HAND, STATUS_INK } from "@/components/canvas/ink";
import { RecordNode } from "@/components/canvas/record-node";
import { RecordPanel } from "@/components/canvas/record-panel";
import { RelationEdge } from "@/components/canvas/relation-edge";
import type { RecordSummary } from "@/components/canvas/types";
import { useI18n } from "@/i18n/provider";
import { relationLabel } from "@/lib/format";
import type { CanvasEdge, CanvasNode } from "@/lib/graph";

// The archivist's table. Positions arrive already computed from the server (lib/graph.ts),
// so this component only renders, pans and selects — there is no layout pass on the client
// and no animation anywhere, which is also what `prefers-reduced-motion` asks for.
//
// Scroll is left to the page on purpose (`preventScrolling={false}`, `zoomOnScroll={false}`):
// a canvas embedded above a long list must not swallow the reader's wheel. Zoom lives in
// the controls and in pinch.

const nodeTypes = { record: RecordNode };
const edgeTypes = { relation: RelationEdge };

/** Above this many cards the table stops fitting the eye and an overview earns its space. */
const MINIMAP_THRESHOLD = 12;

/** React Flow's own palette, restated in the archive's inks. */
const CANVAS_VARS = {
  "--xy-background-color": "transparent",
  "--xy-controls-button-background-color": "var(--color-paper)",
  "--xy-controls-button-background-color-hover": "var(--color-paper-edge)",
  "--xy-controls-button-color": "var(--color-ink-soft)",
  "--xy-controls-button-color-hover": "var(--color-stamp)",
  "--xy-controls-button-border-color": "var(--color-paper-line)",
  "--xy-controls-box-shadow": "none",
  "--xy-minimap-background-color": "var(--color-paper-edge)",
  "--xy-minimap-mask-background-color": "color-mix(in oklab, var(--color-paper) 62%, transparent)",
  "--xy-attribution-background-color": "transparent",
  "--xy-selection-background-color": "color-mix(in oklab, var(--color-stamp) 8%, transparent)",
  "--xy-selection-border": "1px dotted var(--color-stamp)",
} as React.CSSProperties;

export function RelationsCanvas({
  nodes,
  edges,
  records,
}: {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  records: Record<string, RecordSummary>;
}) {
  const router = useRouter();
  const fmt = useI18n();
  const [selectedId, setSelectedId] = useState<string | null>(
    () => nodes.find((node) => node.data.focused)?.id ?? null,
  );

  const initialNodes = useMemo(
    () => nodes.map((node) => ({ ...node, selected: node.data.focused })),
    [nodes],
  );

  const initialEdges = useMemo(
    () =>
      edges.map((edge) => {
        const hand = RELATION_HAND[edge.data.relationType];
        return {
          ...edge,
          animated: false,
          // Overrides React Flow's default ("Edge from <uuid> to <uuid>") with the sentence
          // the annotation already reads: "DEC-3 supersedes DEC-1".
          ariaLabel: `${formatDecisionRef(edge.data.fromNumber)} ${relationLabel(edge.data.relationType, "outgoing", fmt)} ${formatDecisionRef(edge.data.toNumber)}`,
          markerEnd: hand.arrow
            ? { type: MarkerType.ArrowClosed, width: 16, height: 16, color: hand.stroke }
            : undefined,
        };
      }),
    [edges, fmt],
  );

  const [flowNodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [flowEdges, , onEdgesChange] = useEdgesState(initialEdges);

  const openRecord = (id: string) => {
    const record = records[id];
    if (record) router.push(record.href);
  };

  const open: NodeMouseHandler = (_event, node) => openRecord(node.id);

  // The single source of truth for "which card is picked up". React Flow's own selection
  // covers a mouse click and a keyboard Enter/Space on a focused card alike — deriving
  // `selectedId` from it (instead of only from `onNodeClick`) is what makes the summary
  // panel appear for both. Do not reintroduce a second, click-only path here.
  const onSelectionChange: OnSelectionChangeFunc = ({ nodes: selectedNodes }) => {
    setSelectedId(selectedNodes[0]?.id ?? null);
  };

  // A second Enter/Space on the card that is already selected opens its record — the
  // keyboard equivalent of a double-click, and the way to reach "Open record →" without
  // requiring a Tab detour through every other card and control on the table first.
  const openSelectedOnKeyboard = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const nodeId = (event.target as Element).closest(".react-flow__node")?.getAttribute("data-id");
    if (nodeId && nodeId === selectedId) openRecord(nodeId);
  };

  // Dismissing the summary clears the underlying selection too (not just local state), so
  // the card's outline and the panel always agree — Escape already does this natively.
  const closeSummary = () => {
    setNodes((current) =>
      current.map((node) => (node.selected ? { ...node, selected: false } : node)),
    );
  };

  const selected = selectedId ? records[selectedId] : undefined;

  return (
    <div
      style={CANVAS_VARS}
      // The table is a sunk surface so the cards laid on it read as objects, not as text
      // floating on the page.
      className="relative h-[52vh] min-h-[320px] w-full overflow-hidden rounded-[2px] border border-paper-line bg-paper-edge sm:h-[68vh] sm:min-h-[440px]"
    >
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodeDoubleClick={open}
        // Forwarded onto React Flow's own root (role="application"), so it still catches
        // every keydown bubbling up from a focused card without putting a handler on a
        // plain, non-interactive div (a11y/noStaticElementInteractions).
        onKeyDown={openSelectedOnKeyboard}
        onSelectionChange={onSelectionChange}
        fitView
        // A floor on the opening zoom: a long chain shrunk to fit the frame is a picture of
        // a graph, not a readable one. Below this the reader pans instead of squinting.
        fitViewOptions={{ padding: 0.08, minZoom: 0.62, maxZoom: 1 }}
        minZoom={0.15}
        maxZoom={1.6}
        nodesConnectable={false}
        edgesReconnectable={false}
        zoomOnScroll={false}
        panOnScroll={false}
        preventScrolling={false}
        zoomOnDoubleClick={false}
        deleteKeyCode={null}
        attributionPosition="bottom-center"
        style={{ background: "transparent" }}
      >
        {/* No grid of its own: the ruled page behind the app is the table these cards
            are laid on, and it stays put while the cards move over it. */}
        <Controls
          position="top-left"
          showInteractive={false}
          className="rounded-[2px] border border-paper-line"
        />
        {/* Only once the table is too big to take in at once. On a small archive the
            minimap would sit on top of a card it is meant to help you find. */}
        {flowNodes.length > MINIMAP_THRESHOLD ? (
          <MiniMap
            position="bottom-right"
            pannable
            zoomable
            ariaLabel={fmt.dict.canvas.overview}
            // Lifted clear of the floating quick-add button, which lives in the same
            // corner of the viewport.
            style={{ width: 132, height: 88, bottom: 64 }}
            className="rounded-[2px] border border-paper-line"
            nodeColor={(node) => STATUS_INK[(node.data as CanvasNode["data"]).status]}
            nodeStrokeWidth={0}
          />
        ) : null}
        {selected ? (
          <Panel position="top-right">
            <RecordPanel record={selected} onDismiss={closeSummary} />
          </Panel>
        ) : null}
      </ReactFlow>
    </div>
  );
}
