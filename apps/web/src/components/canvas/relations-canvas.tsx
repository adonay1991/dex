"use client";

import {
  Controls,
  MarkerType,
  MiniMap,
  type NodeMouseHandler,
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
          markerEnd: hand.arrow
            ? { type: MarkerType.ArrowClosed, width: 16, height: 16, color: hand.stroke }
            : undefined,
        };
      }),
    [edges],
  );

  const [flowNodes, , onNodesChange] = useNodesState(initialNodes);
  const [flowEdges, , onEdgesChange] = useEdgesState(initialEdges);

  const select: NodeMouseHandler = (_event, node) => setSelectedId(node.id);
  const open: NodeMouseHandler = (_event, node) => {
    const record = records[node.id];
    if (record) router.push(record.href);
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
        onNodeClick={select}
        onNodeDoubleClick={open}
        onPaneClick={() => setSelectedId(null)}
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
            ariaLabel="Canvas overview"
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
            <RecordPanel record={selected} onDismiss={() => setSelectedId(null)} />
          </Panel>
        ) : null}
      </ReactFlow>
    </div>
  );
}
