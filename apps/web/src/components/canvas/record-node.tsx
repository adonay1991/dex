import { formatDecisionRef } from "@dex/core";
import { Handle, type Node, type NodeProps, Position } from "@xyflow/react";
import { STATUS_INK, TERMINAL_STAMP } from "@/components/canvas/ink";
import { Docket, Stamp, StatusMark, TypeLabel } from "@/components/ui";
import { useDict } from "@/i18n/provider";
import { type CanvasNodeData, NODE_HEIGHT, NODE_WIDTH } from "@/lib/graph";

// A node is a file card, not a box in a diagram: docket in the margin, the statement set
// in the reading serif, the state written out in its own ink, and — for records that are
// closed — the stamp pressed over the corner.

export type RecordNode = Node<CanvasNodeData, "record">;

/**
 * Every side carries both a source and a target handle. Which pair an annotation uses is
 * decided by the layout (lib/graph.ts), so a symmetric relation can run sideways while
 * lineage always runs up the page.
 */
const HANDLE_SIDES = [
  ["top", Position.Top],
  ["bottom", Position.Bottom],
  ["left", Position.Left],
  ["right", Position.Right],
] as const;

const HANDLE_STYLE: React.CSSProperties = {
  width: 1,
  height: 1,
  minWidth: 1,
  minHeight: 1,
  border: "none",
  background: "transparent",
  opacity: 0,
};

export function RecordNode({ data, selected }: NodeProps<RecordNode>) {
  const dict = useDict();
  const ink = STATUS_INK[data.status];
  // ink.ts says WHETHER a status gets a stamp; the word pressed into it is the status word
  // the whole archive uses, so the card and the badge beside it can never say it differently.
  const stamp = TERMINAL_STAMP[data.status] ? dict.status[data.status] : null;

  const border = data.focused
    ? "border-stamp"
    : data.status === "draft"
      ? "border-dashed border-paper-line"
      : data.status === "challenged"
        ? "border-[color-mix(in_oklab,var(--color-ink-challenged)_45%,transparent)]"
        : "border-paper-line";

  return (
    <div className="relative" style={{ width: NODE_WIDTH, height: NODE_HEIGHT }}>
      {HANDLE_SIDES.map(([side, position]) => (
        <div key={side}>
          <Handle
            type="source"
            id={`s-${side}`}
            position={position}
            isConnectable={false}
            style={HANDLE_STYLE}
          />
          <Handle
            type="target"
            id={`t-${side}`}
            position={position}
            isConnectable={false}
            style={HANDLE_STYLE}
          />
        </div>
      ))}

      {/* A live record is a card lying on the table and casts a shadow; a closed one has
          been laid back into the pile and sits flush with it. */}
      <article
        className={`relative flex h-full w-full flex-col overflow-hidden rounded-[2px] border pt-2.5 pr-3 pb-2 pl-4 text-left ${border} ${
          data.terminal ? "bg-paper-edge" : "bg-paper shadow-[0_1px_3px_rgba(28,25,23,0.09)]"
        }`}
        style={selected ? { outline: "1px solid var(--color-stamp)", outlineOffset: 2 } : undefined}
      >
        {/* The file-tab rule: state as a stripe down the spine of the card. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-0 w-[3px]"
          style={{ background: ink }}
        />

        <div className="flex items-baseline justify-between gap-2">
          <Docket>{formatDecisionRef(data.number)}</Docket>
          <TypeLabel type={data.decisionType} />
        </div>

        {/* A closed record is quieter, never unreadable: ink-soft, not ink-faint. */}
        <h3
          className={`mt-1 line-clamp-2 font-display text-[13.5px] leading-snug ${
            data.terminal ? "text-ink-soft" : "text-ink"
          }`}
        >
          {data.title}
        </h3>

        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <StatusMark status={data.status} />
          {data.degree > 0 ? (
            <span className="margin-note text-ink-faint">
              {dict.canvas.node.links(data.degree)}
            </span>
          ) : null}
        </div>
      </article>

      {/* Pressed half off the corner, the way a stamp lands on a card in a stack. */}
      {stamp ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -right-3 -bottom-3.5 origin-bottom-right scale-[0.78]"
        >
          <Stamp>{stamp}</Stamp>
        </span>
      ) : null}
    </div>
  );
}
