// Words that belong to no single screen. Anything that appears on exactly one surface
// belongs in that surface's namespace instead — this file is not a dumping ground.

export const common = {
  appName: "Dex",
  tagline: "A ledger of decisions: what was decided, why, and what happened next.",
  recordADecision: "Record a decision",
  openRecord: "Open record",
  close: "Close",
  cancel: "Cancel",
  copy: "Copy",
  copied: "Copied",
  copyLink: "Copy link",
  open: "Open",
  tryAgain: "Try again",
  language: "Language",
  spanish: "Español",
  english: "English",
  light: "Light",
  dark: "Dark",
  settings: "Settings",
  signOut: "Sign out",
  onTheRecord: "on the record",
  /** What ties a decision to the work it came from — chosen per project, at creation. */
  workUnitKind: "Decisions are tied to",
  workUnitKinds: {
    slug: "the slug of the work (no ticketing)",
    azure_devops: "Azure DevOps work items",
  },
};
