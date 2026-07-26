// What leaves the product: markdown pushed into a chat, not markup rendered on a page.
// Nothing here is read in a browser, so no URL decides its language — the caller passes
// the dictionary it wants (see lib/digest.ts and healthToMarkdown in lib/health.ts).
//
// Markdown punctuation (**, _, -) stays in the code that assembles the document; only the
// words live here, so a translation never has to get the syntax right.

export const output = {
  /** Weekly digest pushed to the team's channel (lib/digest.ts). */
  digest: {
    title: (workspace: string) => `Dex digest — ${workspace}`,
    overdue: "⌛ Workarounds past review date",
    overdueDue: (date: string) => `review was due ${date}`,
    challenged: "⚠ Challenged, awaiting resolution",
    drafts: "Drafts awaiting curation",
    decidedThisWeek: "Decided this week",
    consequences: "▣ Consequences observed this week",
    allClear: "All clear: no overdue reviews, open challenges or pending drafts.",
  },

  /** "Copy as summary" on the health page — pasted into the chat where the meeting is. */
  healthSummary: {
    title: "Decision health",
    overdue: "⌛ Workarounds past review date",
    overdueDue: (date: string) => `due ${date}`,
    challenged: "⚠ Challenged, awaiting resolution",
    challengedAge: (days: number) => `open for ${days}d`,
    consequences: "▣ Consequences observed (90d)",
    noEvidence: "∅ Decided without evidence",
    staleAgreements: "◷ Stale agreements (6m+)",
    conflicts: "⇄ Unresolved conflicts",
    allClear: "All clear.",
  },
};
