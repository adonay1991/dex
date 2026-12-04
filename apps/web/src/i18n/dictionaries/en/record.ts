import type {
  CaptureChannel,
  DecisionEventType,
  DecisionRelationType,
  EvidenceKind,
  ParticipantRole,
} from "@dex/core";

// Strings for the record surface: the decision detail — its header, the lineage banner on
// a closed record, the append-only thread and its composer, the context rail, and the
// correction form. English is the reference: every key is added here first.
//
// The words for what a thread can carry (event types), for how two records point at each
// other and for what counts as evidence live here, because the record is where they are
// read in full; the timeline pulse borrows them through lib/format.ts. Each map is typed
// against the enum in @dex/core, so a new value in the contract is a type error in both
// languages instead of a raw `consequence_observed` on the page. The words themselves are
// lower case: the record sets them in small caps, and the timeline capitalises its own.
//
// What a decision *is* (architecture, product, …) is not here: that vocabulary is shared
// by every surface and lives in the `decisionTypes` namespace.

export const record = {
  /** The way back, when the record's project could not be resolved. */
  timeline: "Timeline",

  statementMissing: "No statement recorded yet — what was decided is still only in the title.",
  contextHeading: "Why — context at the time",

  /** Shown on a draft: the triage gesture, where the draft is being read. */
  draftGate: {
    hint: "Ruled in pencil. It stays out of the record until someone decides.",
  },

  fields: {
    decided: "Decided",
    reviewBy: "Review by",
    capturedVia: "Captured via",
    tags: "Tags",
    workUnit: "Unit of work",
    /** Appended to the unit when nobody checked that it exists. */
    unverified: "not checked",
    empty: "—",
  },

  /**
   * The banner on a closed record. Whoever lands here from an old link must reach the
   * current truth in one click, so the docket numbers stay as links: these are the words
   * cut around them, and each language keeps its own order.
   */
  lineage: {
    mergedInto: "Merged into",
    supersededBy: "Superseded by",
    thenCurrent: "; the current decision is",
    viewCurrent: "View current →",
    deadEndLead: "The chain ends at",
    deadEndTail: (status: string) => `, which is ${status} — there is no current decision.`,
    noSuccessor: (status: string) => `This decision is ${status}; nothing replaces it.`,
  },

  thread: {
    aria: "Decision thread",
    heading: (count: number) =>
      `Thread — ${count} ${count === 1 ? "entry" : "entries"}, oldest first`,
    empty: "Nothing has been added since this was opened.",
    /** Bibliographic aside on an entry filed long after it happened. */
    recordedOn: (date: string) => `recorded ${date}`,
    retracted: "retracted",
  },

  composer: {
    heading: "Record what happened",
    entryType: "Entry type",
    occurredAt: "When it happened (optional)",
    reviewBy: "New review date",
    body: "What happened",
    bodyPlaceholder: "Add to the record…",
    links: "Evidence pinned to this entry (one per line)",
    pending: "Recording…",
    submit: "Record entry",
  },

  /** Curation never rewrites history silently, which is why this says correction. */
  editor: {
    summary: "Correct the record",
    title: "Title",
    statement: "What was decided",
    context: "Why (context at the time)",
    kind: "Kind",
    reviewBy: "Review by",
    tags: "Tags (comma separated)",
    workUnit: "Unit of work — ADO work item or slug",
    note: "Corrections are appended as a clarification; the previous wording stays in the thread.",
    pending: "Recording…",
    submit: "Record correction",
  },

  evidence: {
    heading: (count: number) => `Evidence (${count})`,
    empty: "No receipts yet — a decision without evidence is hearsay.",
    /** A piece of evidence with nothing to call it by. */
    untitled: "evidence",
    /** One input for every kind of receipt: what is not recognised is kept verbatim. */
    placeholder: "PR, SHA, AB#, URL, meeting:YYYY-MM-DD or an excerpt",
    submit: "File evidence",
    submitting: "Filing…",
  },

  relations: {
    heading: (count: number) => `Relations (${count})`,
    empty: "Nothing else points here.",
    hidden: "(not visible to you)",
    /**
     * The form on the rail. Only three of the four relation types are offered: `supersedes`
     * is written by the supersede panel, which also closes the record it replaces.
     */
    typeLabel: "Relation",
    dependsOn: "depends on",
    conflictsWith: "conflicts with",
    reinstates: "reinstates",
    targetLabel: "Decision",
    notePlaceholder: "Note (optional)",
    submit: "Link decision",
    submitting: "Linking…",
  },

  participants: {
    heading: (count: number) => `Participants (${count})`,
    empty: "Nobody recorded yet.",
    external: "external party",
  },

  /**
   * The read-only link for a counterparty without an account. `heading` is quoted back at
   * the reader from the empty state in settings.shareLinks — the panel it names has to be
   * findable by the words used there, so the two move together.
   */
  share: {
    heading: "Share externally",
    copy: "Copy share link",
    shownOnce: "Shown once. Read-only, expires on its own, revocable from Settings → Share links.",
    lifetime: "Link lifetime",
    days: (count: number) => `${count} days`,
    issuing: "Issuing…",
    issue: "Issue link",
  },

  /**
   * Closing a record by pointing at what replaced it. The successor can be one that already
   * exists or one written on the spot, hence the two fields with an `or` between them.
   */
  supersede: {
    summary: "Close this record as superseded",
    successor: "Existing successor",
    or: "or",
    newTitle: "Title of the new decision",
    /** An example of the kind of title that closes a record, not a value. */
    newTitlePlaceholder: "Restore same-campaign idempotency",
    note: "Note (optional)",
    view: "view",
    pending: "Stamping…",
    submit: "Mark superseded",
  },

  /**
   * What the mutations in actions/decisions.ts answer with. These are read on the same
   * screens as the copy above — a form that asks in one language and refuses in another is
   * the failure this namespace exists to prevent.
   *
   * `errors` are lower case and `done` messages are sentences: the first are appended to a
   * field, the second stand alone under the form. Two things deliberately stay in English
   * on every locale, because they are stored rather than shown: the `body` of the system
   * events ("Header edited", "Supersedes DEC-141") and the generated title of meeting
   * evidence. A thread written half in Spanish depending on who clicked is a worse record
   * than one kept in one language.
   */
  actions: {
    errors: {
      workspaceMissing: "workspace missing",
      decisionMissing: "decision missing",
      decisionNotFound: "decision not found",
      workspaceNotFound: "workspace not found",
      pickProject: "pick a project",
      projectNotFound: (slug: string) => `project "${slug}" not found`,
      /** The project decides what a unit of work is: a work item, or the slug of the work. */
      workUnitInvalid: (kind: "azure_devops" | "slug"): string =>
        kind === "azure_devops"
          ? "this project ties decisions to Azure DevOps work items: write the number (284996 or AB#284996)"
          : "this project ties decisions to the slug of the work, in kebab-case (login-rate-limit)",
      workUnitNeededToAccept:
        "a decision on the record needs its unit of work — give it one, or keep it as a draft",
      workUnitCannotBeCleared:
        "this decision is on the record with a unit of work: correct it, but do not leave it empty",
      successorNeedsWorkUnit:
        "this decision has no unit of work for its successor to inherit — give it one first",
      workUnitRequired: (kind: "azure_devops" | "slug"): string =>
        kind === "azure_devops"
          ? "to file it as decided, give the Azure DevOps work item it belongs to — or save it as a draft"
          : "to file it as decided, give the slug of the work it came from — or save it as a draft",
      /**
       * The contract's own validation messages, which live in @dex/core because the API and
       * the CLI validate with the same schemas. Core stays language-agnostic — a package
       * shared with a machine interface has no business carrying a dictionary — so the
       * reading layer translates them, keyed by the exact English text core emits. An
       * unmapped message falls through in English, which is visible; a blank would not be.
       */
      schema: {
        "title must be at least 3 characters": "the title needs at least 3 characters",
        "a workaround requires reviewBy (temporary debt must have a review date)":
          "a workaround needs a review date: temporary debt with no date is permanent",
        "this kind of entry needs something written in it":
          "this kind of entry needs something written in it",
        "a retraction must target a concrete event (retractsEventId)":
          "a retraction has to name the entry it takes back",
        "extending a review requires the new reviewBy date":
          "extending a review needs the new date",
      } as Record<string, string>,
      /** Fallback when a Zod issue arrives without a message of its own. */
      invalidInput: "invalid input",
      /** Postgres 42501 — RLS refused the write. */
      memberAccess: "you need member access in this workspace",
      /** Postgres 23502 on created_by — the domain migration is not finished. */
      createdByMigration:
        "the domain migration gives created_by no default — evidence, relations and external parties cannot be written from the client yet",
      signIn: {
        create: "sign in to log decisions",
        append: "sign in to append events",
        evidence: "sign in to attach evidence",
        edit: "sign in to edit this decision",
        relate: "sign in to relate decisions",
        supersede: "sign in to supersede decisions",
      },
      evidenceMissing: "paste a reference or an excerpt",
      relationType: "pick depends on, conflicts with or reinstates",
      relationTarget: "target must be a decision ref like DEC-141",
      notInWorkspace: (ref: string) => `${ref} is not in this workspace`,
      selfRelation: "a decision cannot relate to itself",
      relationExists: "that relation already exists",
      supersedeTarget: "give an existing ref (DEC-141) or a title for the new decision",
      successorRef: "the successor ref must look like DEC-141",
      selfSupersede: "a decision cannot supersede itself",
      noSuccessor: "no successor resolved",
      createDecision: "could not create the decision",
      extendReview: "could not extend the review date",
      appendEvent: "could not append the event",
      attachEvidence: "could not attach the evidence",
      saveHeader: "could not save the header",
      addRelation: "could not add the relation",
      createSuccessor: "could not create the successor",
      successorLeftDraft: "the successor was left as a draft",
      supersede: "could not supersede the decision",
    },

    /** The write landed, a side write did not. Shown beside the confirmation, not instead. */
    warnings: {
      initialEvent: "the initial event was not recorded",
      evidence: "evidence was not attached",
      participants: "participants were not recorded",
      clarification: "the clarification was not recorded",
    },

    done: {
      eventAdded: "Event added.",
      evidenceAttached: "Evidence attached.",
      headerSaved: "Header saved.",
      relatedTo: (ref: string) => `Related to ${ref}.`,
      supersededBy: (ref: string) => `Superseded by ${ref}.`,
    },
  },

  lastActivity: (age: string) => `Last activity ${age}`,

  /** Every entry the thread can carry. */
  events: {
    proposed: "proposed",
    decided: "decided",
    clarified: "clarified",
    noted: "noted",
    implemented: "implemented",
    consequence_observed: "consequence observed",
    challenged: "challenged",
    reaffirmed: "reaffirmed",
    superseded: "superseded",
    reverted: "reverted",
    retracted: "retracted",
    review_extended: "review extended",
    review_due: "review due",
  } satisfies Record<DecisionEventType, string>,

  /**
   * A relation reads differently from each end: DEC-4 supersedes DEC-1, and DEC-1 is
   * superseded by DEC-4. Both directions are written out rather than derived.
   */
  relationLabels: {
    outgoing: {
      supersedes: "supersedes",
      depends_on: "depends on",
      conflicts_with: "conflicts with",
      reinstates: "reinstates",
    } satisfies Record<DecisionRelationType, string>,
    incoming: {
      supersedes: "superseded by",
      depends_on: "required by",
      conflicts_with: "conflicts with",
      reinstates: "reinstated by",
    } satisfies Record<DecisionRelationType, string>,
  },

  evidenceKinds: {
    commit: "commit",
    pull_request: "pull request",
    work_item: "work item",
    chat_excerpt: "chat excerpt",
    meeting: "meeting",
    url: "url",
    document: "document",
  } satisfies Record<EvidenceKind, string>,

  /** Someone's part in the decision, written beside their name. */
  roles: {
    decider: "decider",
    consulted: "consulted",
    informed: "informed",
    affected: "affected",
  } satisfies Record<ParticipantRole, string>,

  /** The door the record came in through. */
  channels: {
    cli: "cli",
    dashboard: "dashboard",
    extraction: "extraction",
    api: "api",
  } satisfies Record<CaptureChannel, string>,
};
