// Strings for the health surface. English is the reference: every key is added here first.
//
// Two screens share this namespace because they are one job seen twice: Health is the state
// of the archive written as a report, Triage is the queue of what has not been filed into it
// yet.

export const health = {
  // Thrown by the Server Actions behind Revalidate / Extend and the triage queue. They reach
  // the reader through [locale]/error.tsx, so they are the reader's language, not the
  // server's. What Postgres says is appended verbatim: paraphrasing it would hide the cause.
  actionErrors: {
    decisionNotFound: "decision not found",
    workspaceNotFound: "workspace not found",
    revalidate: (reason: string) => `could not revalidate: ${reason}`,
    extend: (reason: string) => `could not extend the review: ${reason}`,
    extendedButNotMoved: (reason: string) =>
      `review event recorded but the date did not move: ${reason}`,
    promote: (reason: string) => `could not promote the draft: ${reason}`,
    promoteBulk: (reason: string) => `could not promote the drafts: ${reason}`,
    discard: (reason: string) => `could not discard the draft: ${reason}`,
  },

  eyebrow: (date: string) => `Report · as of ${date}`,
  title: (workspace: string) => `Health of the ${workspace} archive`,
  intro: "What is at risk, what expired, and where the receipts are.",
  copySummary: "Copy as summary",
  allClear: "All clear — nothing overdue, nothing challenged, nothing decided without receipts.",

  /** The tallies in the margin, above the lists they point at. */
  figures: {
    overdue: "Review overdue",
    challenged: "Challenged",
    consequences: "Consequences 90d",
    noEvidence: "No evidence",
    stale: "Stale agreements",
    conflicts: "Conflicts",
  },

  sections: {
    overdue: "Workarounds past their review date",
    challenged: "Challenged, awaiting resolution",
    consequences: "Consequences observed, last 90 days",
    noEvidence: "Decided, with no evidence on file",
    stale: "Agreements not revalidated in six months",
    conflicts: "Unresolved conflicts",
  },

  /** Written in the margin of a row, beside the docket. */
  notes: {
    due: (date: string) => `due ${date}`,
    open: (days: number) => `open ${days}d`,
    ago: (days: number) => `${days}d ago`,
    never: "never",
  },

  actions: {
    revalidate: "Revalidate",
    extend: "Extend 30d",
  },

  triage: {
    eyebrow: (count: number) => `Unfiled · ${count}`,
    title: "Triage",
    intro:
      "Captures from agents and the CLI land here as drafts. Promoting one is the human gesture that puts it on the record.",
    promoteAll: (count: number) => `Promote all ${count}`,
    // Cut around `--draft` because the flag is a literal, not data: it is typed the same in
    // either language, and each language keeps its own word order around it. The space that
    // opens `emptyAfterFlag` is deliberate and part of the sentence — English sets the dash
    // clear of the flag, Spanish closes its incise tight against it.
    emptyBeforeFlag: "Nothing waiting. Drafts captured by an agent — or with",
    emptyAfterFlag: " — appear here.",
    via: (channel: string) => `via ${channel}`,
    by: (author: string) => `by ${author}`,
    promote: "Promote to decided",
    discard: "Discard",
    /** A draft without a unit of work cannot be promoted (proposal 2026-12-03, C7). */
    noWorkUnit: "No unit of work yet",
    setWorkUnit: "Add its unit of work",
  },
};
