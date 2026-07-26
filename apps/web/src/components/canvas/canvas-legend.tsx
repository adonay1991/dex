import { DECISION_RELATION_TYPES } from "@dex/core";
import { RELATION_HAND } from "@/components/canvas/ink";

// The key to the annotations, set as a plate caption under the table rather than as a
// panel floating over it: an overlay large enough to be read is large enough to hide a
// card. Server-rendered — nothing here needs javascript.

function Sample({ relationType }: { relationType: (typeof DECISION_RELATION_TYPES)[number] }) {
  const hand = RELATION_HAND[relationType];
  const end = hand.arrow ? 24 : 34;
  return (
    <svg width="34" height="11" viewBox="0 0 34 11" aria-hidden="true" className="shrink-0">
      <title>{hand.label}</title>
      {hand.doubled ? (
        <>
          <line
            x1="0"
            y1="5.5"
            x2={end}
            y2="5.5"
            stroke={hand.stroke}
            strokeWidth={hand.width * 3}
          />
          <line
            x1="0"
            y1="5.5"
            x2={end}
            y2="5.5"
            stroke="var(--color-paper)"
            strokeWidth={hand.width}
          />
        </>
      ) : (
        <line
          x1="0"
          y1="5.5"
          x2={end}
          y2="5.5"
          stroke={hand.stroke}
          strokeWidth={hand.width}
          strokeDasharray={hand.dash}
          strokeLinecap={hand.dash === "1 4" ? "round" : "butt"}
        />
      )}
      {hand.arrow ? <polygon points="24,1.5 33,5.5 24,9.5" fill={hand.stroke} /> : null}
    </svg>
  );
}

export function CanvasLegend() {
  return (
    <div className="mt-2 flex flex-wrap items-center gap-x-5 gap-y-1.5">
      <span className="margin-note text-ink-faint">Key</span>
      {DECISION_RELATION_TYPES.map((relationType) => (
        <span key={relationType} className="flex items-center gap-1.5">
          <Sample relationType={relationType} />
          <span className="text-[11px] text-ink-soft">{RELATION_HAND[relationType].label}</span>
        </span>
      ))}
      <span className="text-[11px] text-ink-faint">
        The replaced record sits above the one that replaced it.
        {/* A pointer instruction is noise on a touch screen, where there is no double-click. */}
        <span className="hidden sm:inline">
          {" "}
          Click a card to read it, double-click to open the record.
        </span>
      </span>
    </div>
  );
}
