// Strings for the shell surface. English is the reference: every key is added here first.
//
// The shell is everything that frames a record without being one: the binding down the
// left, the two omnipresent panels (⌘K to find, ⌘J to capture), the marks a record is
// stamped with wherever it is shown, and the first door — the workspace you create before
// there is anything to read.

export const shell = {
  // The workspace with no shelves yet. Reached only before the first project exists, which
  // is exactly when a reader most needs telling what to do next.
  emptyWorkspace: {
    eyebrow: "Empty shelves",
    title: "No projects in this workspace.",
    body: "Every decision is filed under a project, so this workspace needs one before anything can be recorded.",
    cta: "Open a project →",
  },

  nav: {
    /** Names the binding for a screen reader; the sighted reader sees the sections. */
    archiveLabel: "Archive",
    /** The fold-out on narrow screens, where the binding becomes a header strip. */
    sections: "Sections",
    triage: "Triage",
    health: "Health",
    canvas: "Canvas",
    projects: "Projects",
    noProjects: "None yet",
    newProject: "+ New project",
    workspaces: "Workspaces",
    newWorkspace: "+ New workspace",
  },

  /** ⌘K. The commands are written here; the records it finds carry their own titles. */
  palette: {
    label: "Search the archive",
    placeholder: "Search decisions, events, evidence — “>” for commands",
    typeToSearch: "Type to search",
    noMatches: "No matches",
    /** A hit reached through a piece of evidence rather than the record's own words. */
    foundVia: (via: string) => `evidence · ${via}`,
    goToTriage: "Go to Triage",
    openHealth: "Open Health",
    openCanvas: "Open Canvas",
    settingsTokens: "Settings · tokens",
    settingsMembers: "Settings · members",
    settingsShares: "Settings · share links",
    goToProject: (project: string) => `Go to ${project}`,
  },

  /** ⌘J. Capture first, curate later: one required field and a permalink to paste. */
  quickAdd: {
    /** Follows the docket number, which is set in mono: "DEC-12 is on the record." */
    filed: "is on the record.",
    titleLabel: "Title — the only required field",
    titlePlaceholder: "Restore same-campaign idempotency on lead ingest",
    project: "Project",
    noProjects: "No projects yet",
    type: "Type",
    statement: "What was decided",
    reviewBy: "Review by — required for a workaround",
    workUnit: "Unit of work — required to file as decided",
    workUnitPlaceholder: "284996 or login-rate-limit",
    filing: "Filing…",
    fileAsDecided: "File as decided",
    saveAsDraft: "Save as draft",
  },

  theme: {
    switch: "Switch reading mode",
  },

  /** Written on a record wherever it is shown — components/ui.tsx and badges.tsx. */
  marks: {
    // How a record is classified is not written here: those six words are the archive's
    // own vocabulary, like the statuses, and live in `decisionTypes`.
    overdue: {
      title: "Review overdue",
      since: (date: string) => `since ${date}`,
    },
  },

  /** The first door: no workspace yet, so there is nothing to open. */
  newWorkspace: {
    title: "Create your workspace",
    intro: "A workspace holds projects; each project holds its decisions.",
    /** Wraps the two example docket numbers, which stay in mono between the halves. */
    numberingBefore: "Decisions are numbered",
    numberingAfter: "across the whole workspace.",
    workspaceName: "Workspace name",
    workspaceSlug: "Workspace slug",
    firstProject: "First project",
    projectSlug: "Project slug",
    creating: "Creating…",
    submit: "Create workspace",
    /** Answered by a Server Action, in the language the request is being read in. */
    errors: {
      slugFormat: "lowercase letters, digits and dashes",
      slugLength: "between 2 and 50 characters",
      nameLength: "between 1 and 100 characters",
      invalidInput: "invalid input",
      slugTaken: "that workspace slug is taken",
    },
  },
};
