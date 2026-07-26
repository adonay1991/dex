// The English dictionary is the reference: every key exists here first, and `es.ts` is
// typed against it, so a missing translation is a type error rather than a blank on screen.
//
// Shape rule: group by surface, not by widget. A key reads as the place it appears
// (`health.overdue.title`), which is what makes a stale string findable later.

export const en = {
  common: {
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
  },
  status: {
    draft: "Draft",
    decided: "Decided",
    challenged: "Challenged",
    superseded: "Superseded",
    reverted: "Reverted",
    merged: "Merged",
  },
  error: {
    eyebrow: "Errata",
    title: "That did not go through.",
    reference: "Reference",
  },
};

export type Dictionary = typeof en;
