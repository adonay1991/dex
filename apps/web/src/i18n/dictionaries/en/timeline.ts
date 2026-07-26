// Strings for the timeline surface: the project ledger, the filter bar above it, the
// recency bands and the pulse line under every entry. English is the reference: every key
// is added here first.
//
// The vocabulary for ages ("3d ago") and for unnamed hands ("system") also lives here.
// It is the pulse line that establishes it, and the other list surfaces — triage, the
// canvas — borrow it through the helpers in lib/format.ts.

export const timeline = {
  /** The line under the project name: "12 decisions on the record · 3 drafts · 5 shown". */
  header: {
    onTheRecord: (count: number) => `${count} decision${count === 1 ? "" : "s"} on the record`,
    drafts: (count: number) => `${count} draft${count === 1 ? "" : "s"}`,
    shown: (count: number) => `${count} shown`,
  },

  filters: {
    /** Named for a screen reader, which cannot see that this band is the filter bar. */
    aria: "Filter the ledger",
    status: "Status",
    kind: "Kind",
    all: "All",
    find: "Find",
    searchPlaceholder: "Search titles…",
    search: "Search",
    clear: "Clear",
  },

  bands: {
    today: "Today",
    week: "This week",
    earlier: "Earlier",
  },

  empty: {
    filteredTitle: "No entry matches this filter.",
    filteredHint: "Widen the filter, or search the whole workspace with ⌘K.",
    filteredAction: "Clear filters",
    title: "Nothing is on the record yet.",
    hint: "A title is enough to open an entry — the reasoning, the evidence and what happened next can be added as they arrive.",
    action: "Record the first decision",
  },

  /** Under each entry: what last happened to it, how long ago, and in whose hand. */
  pulse: {
    opened: (age: string) => `Opened ${age}`,
    entryCount: (count: number) => `${count} ${count === 1 ? "entry" : "entries"}`,
  },

  /** Relative ages, kept short: they share a line with the event and the actor. */
  age: {
    unknown: "—",
    scheduled: "scheduled",
    justNow: "just now",
    minutes: (count: number) => `${count}m ago`,
    hours: (count: number) => `${count}h ago`,
    days: (count: number) => `${count}d ago`,
    weeks: (count: number) => `${count}w ago`,
  },

  /** The hand behind an entry when it is not a person we can name. */
  actor: {
    system: "system",
    agent: "agent",
    unknown: "unknown",
  },
};
