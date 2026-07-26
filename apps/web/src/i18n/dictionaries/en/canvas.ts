// Strings for the canvas surface. English is the reference: every key is added here first.
//
// The four relation words the table draws — supersedes, depends on, conflicts with,
// reinstates — are deliberately NOT here: they are the contract's vocabulary and live once,
// in `record.relationLabels`, reached through `relationLabel()` in lib/format.ts. The canvas
// and the decision detail must never be able to say the same tie two different ways.

export const canvas = {
  title: "Canvas",
  intro: "How the records in this archive point at each other.",
  backToTimeline: "Back to the timeline",
  openTimeline: "Open the timeline",

  /** The eyebrow above the title: independent tallies, joined with a middle dot. */
  counts: {
    records: (count: number) => (count === 1 ? "1 record" : `${count} records`),
    relations: (count: number) => (count === 1 ? "1 relation" : `${count} relations`),
    hiddenUnlinked: (count: number) => `${count} unlinked hidden`,
    decisionCap: (limit: number) => `showing the most recent ${limit} decisions`,
    relationCap: (limit: number) => `showing the first ${limit} relations`,
  },

  empty: {
    nothingLogged: "Nothing has been logged in this workspace yet.",
    nothingLoggedBody:
      "The canvas draws what the records say about each other. Record a decision first.",
    noRelations: "No relations have been recorded yet.",
    noRelationsBody:
      "A relation is recorded from a decision: open a record and use the Relations rail to state that it supersedes, depends on, conflicts with or reinstates another one.",
    noMatch: "Nothing on the table under these filters.",
    clearFilters: "Clear filters",
  },

  /** Said under the table when the cards are drawn but nothing joins them. */
  noRelationsInScope: "These records carry no relation between them within this scope.",
  noRelationsToDraw: "No relations to draw between these records.",

  toolbar: {
    label: "Canvas filters",
    project: "Project",
    kind: "Kind",
    show: "Show",
    focus: "Focus",
    all: "all",
    onlyWhatStands: "only what stands",
    includeUnlinked: "include unlinked",
    // Cut around the ref, which is set in the docket's monospace: it is a name, not a word.
    centredOn: "centred on",
    showing: ", showing",
    depth: {
      1: "1 hop",
      2: "2 hops",
      all: "whole chain",
    },
    clearFocus: "Clear focus",
    missing: (ref: string) =>
      `${ref} isn't on the table — it doesn't exist, or falls outside what's loaded.`,
    clear: "Clear",
  },

  legend: {
    key: "Key",
    order: "The replaced record sits above the one that replaced it.",
    pointer: "Click a card to read it, double-click to open the record.",
  },

  /** On the card itself. */
  node: {
    links: (count: number) => (count === 1 ? "1 link" : `${count} links`),
  },

  /** The card pulled out of the pile and read. */
  panel: {
    label: (ref: string) => `Summary of ${ref}`,
    close: "Close summary",
    project: "Project",
    last: "Last",
    linked: "Linked",
    focus: "Focus",
    clearFocus: "Clear focus",
  },

  overview: "Canvas overview",

  list: {
    label: "Relations in words",
    title: "Relations, in words",
  },
};
