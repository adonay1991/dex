import { decisionPath, formatDecisionRef } from "@dex/core";
import type { RecordSummary } from "@/components/canvas/types";
import { Link } from "@/components/link";
import { SectionLabel } from "@/components/ui";
import { type Fmt, relationLabel } from "@/lib/format";
import type { CanvasEdge } from "@/lib/graph";

// The same linkage, written out. A graph that only exists as pixels is unreadable to a
// screen reader, unusable without a mouse and impossible to quote — so every annotation
// on the table is also a sentence here, rendered on the server with no javascript at all.

function Ref({ ws, number }: { ws: string; number: number }) {
  return (
    <Link
      href={decisionPath(ws, number)}
      prefetch={false}
      className="font-mono text-[11px] tracking-[0.06em] text-ink-soft underline decoration-paper-line underline-offset-2 hover:text-stamp hover:decoration-stamp"
    >
      {formatDecisionRef(number)}
    </Link>
  );
}

export function RelationsList({
  ws,
  edges,
  records,
  fmt,
}: {
  ws: string;
  edges: CanvasEdge[];
  records: Record<string, RecordSummary>;
  fmt: Fmt;
}) {
  if (edges.length === 0) return null;

  const ordered = [...edges].sort(
    (a, b) => a.data.fromNumber - b.data.fromNumber || a.data.toNumber - b.data.toNumber,
  );

  return (
    <section className="mt-8" aria-label={fmt.dict.canvas.list.label}>
      <SectionLabel>{fmt.dict.canvas.list.title}</SectionLabel>
      <ul className="border-t border-paper-line">
        {ordered.map((edge) => {
          const from = records[edge.source];
          const to = records[edge.target];
          const label = relationLabel(edge.data.relationType, "outgoing", fmt);
          return (
            <li key={edge.id} className="ledger-row">
              <span className="margin-note pt-0.5">{label}</span>
              <span className="text-sm text-ink">
                <Ref ws={ws} number={edge.data.fromNumber} />{" "}
                <span className="font-display">{from?.title ?? ""}</span>{" "}
                <span className="text-ink-soft">{label}</span>{" "}
                <Ref ws={ws} number={edge.data.toNumber} />{" "}
                <span className="font-display">{to?.title ?? ""}</span>
                {edge.data.note ? (
                  <span className="mt-0.5 block font-display text-[13px] text-ink-soft italic">
                    {edge.data.note}
                  </span>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
