import { formatDecisionRef } from "@dex/core";
import Link from "next/link";
import type { RecordSummary } from "@/components/canvas/types";
import { buttonClass, Docket, SectionLabel, StatusMark, TypeLabel } from "@/components/ui";

// The card pulled out of the pile and read: identity, state, what it is attached to, and
// the way back into the record itself. Deliberately small — the canvas is the subject.

export function RecordPanel({
  record,
  onDismiss,
}: {
  record: RecordSummary;
  onDismiss: () => void;
}) {
  return (
    <aside
      aria-label={`Summary of ${formatDecisionRef(record.number)}`}
      className="w-[17rem] max-w-[calc(100vw-2rem)] rounded-[2px] border border-paper-line bg-paper p-3 shadow-[0_2px_10px_rgba(0,0,0,0.08)]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <Docket>{formatDecisionRef(record.number)}</Docket>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Close summary"
          className="margin-note text-ink-faint hover:text-stamp"
        >
          Close
        </button>
      </div>

      <h2 className="mt-1.5 font-display text-[15px] leading-snug text-ink">{record.title}</h2>

      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusMark status={record.status} />
        <TypeLabel type={record.decisionType} />
      </div>

      <dl className="mt-2.5 space-y-1 text-[11px] text-ink-soft">
        {record.projectName ? (
          <div className="flex gap-2">
            <dt className="margin-note w-14 shrink-0 text-ink-faint">Project</dt>
            <dd className="truncate">{record.projectName}</dd>
          </div>
        ) : null}
        {record.lastEvent ? (
          <div className="flex gap-2">
            <dt className="margin-note w-14 shrink-0 text-ink-faint">Last</dt>
            <dd className="truncate">{record.lastEvent}</dd>
          </div>
        ) : null}
      </dl>

      {record.relations.length > 0 ? (
        <div className="mt-3 border-t border-paper-line pt-2">
          <SectionLabel>Linked</SectionLabel>
          <ul className="space-y-0.5">
            {record.relations.map((relation) => (
              <li key={relation.text}>
                <Link
                  href={relation.href}
                  prefetch={false}
                  className="text-[11px] text-ink-soft underline decoration-paper-line underline-offset-2 hover:text-stamp hover:decoration-stamp"
                >
                  {relation.text}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap gap-1.5">
        <Link href={record.href} prefetch={false} className={buttonClass}>
          Open record →
        </Link>
        <Link href={record.focusHref} prefetch={false} className={buttonClass}>
          {record.focused ? "Clear focus" : "Focus"}
        </Link>
      </div>
    </aside>
  );
}
