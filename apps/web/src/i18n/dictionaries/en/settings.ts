import type { DecisionEventType, EvidenceKind } from "@dex/core";

// Settings, and the doors around the archive: signing in, opening a workspace, accepting
// an invitation, and the public view of a shared record.

export const settings = {
  login: {
    email: "Email",
    password: "Password",
    signIn: "Sign in",
    signingIn: "Signing in…",
    createAccount: "Create an account",
    creating: "Creating…",
    footer: "Entries are appended, never rewritten",
    // Written by the actions, which resolve the language from the request rather than from
    // a hidden field — see i18n/server.ts.
    invalidEmail: "valid email required",
    shortPassword: "password must be at least 8 characters",
    invalidInput: "invalid input",
    accountCreated: "Account created — check your email to confirm.",
    // Supabase answers in English whatever the reader's language, so the handful of errors
    // a person actually hits are mapped by code; anything unmapped falls through as-is,
    // which is worth seeing rather than hiding behind "something went wrong".
    invalidCredentials: "That email and password do not match an account.",
    emailNotConfirmed: "Confirm your email address first — check your inbox.",
    userAlreadyExists: "There is already an account with that email.",
    weakPassword: "That password is too weak.",
    tooManyRequests: "Too many attempts. Wait a moment and try again.",
  },

  // The settings shell: the header and the row of tabs.
  eyebrow: "Workspace",
  title: "Settings",
  tabs: {
    label: "Settings",
    projects: "Projects",
    tokens: "API tokens",
    members: "Members",
    shares: "Share links",
  },

  projects: {
    heading: (workspace: string) => `Projects in ${workspace}`,
    archived: "archived",
    filed: (count: number) => `${count} on the record`,
    openHeading: "Open another project",
    openIntro:
      "A project is the shelf a decision is filed on. Numbering is per workspace, so DEC-n keeps running across every project here — splitting work into projects never restarts the count.",
    readerOnly: "Only an admin can open a project.",
    name: "Name",
    namePlaceholder: "Casara",
    slug: "Slug — it lives in the URL",
    slugPlaceholder: "casara",
    description: "What it covers — optional",
    submit: "Open project",
    submitting: "Opening…",
    errors: {
      slugFormat: "lowercase letters, digits and dashes",
      invalidInput: "invalid input",
      workspaceNotFound: "workspace not found",
      slugTaken: "that project slug is taken in this workspace",
      notAdmin: "only an admin can add a project",
    },
  },

  tokens: {
    newHeading: "New token",
    // The variable name is an identifier and stays in English; it is interpolated so the
    // sentence stays whole here instead of being glued together at the call site.
    cliHint: (envVar: string) =>
      `The CLI reads it as ${envVar}. Agent tokens are capture-only and cannot leave this workspace.`,
    name: "Name",
    namePlaceholder: "laptop CLI",
    kind: "Kind",
    kindPersonal: "Personal · dexp_ · 365 days",
    kindAgent: "Agent · dexw_ · capture only · 90 days",
    submit: "Issue token",
    submitting: "Issuing…",
    createdHeading: (name: string) => `Copy “${name}” now — it is shown once and never again.`,
    createdNote: "Agent tokens go in agent sessions; never paste a personal token there.",
    listHeading: "Your tokens",
    empty: "No tokens issued yet.",
    columnName: "Name",
    columnPrefix: "Prefix",
    columnScopes: "Scopes",
    columnExpires: "Expires",
    columnLastUsed: "Last used",
    columnState: "State",
    stateActive: "Active",
    stateExpired: "Expired",
    stateRevoked: "Revoked",
    revoke: "Revoke",
    errors: {
      nameRequired: "name is required",
      invalidInput: "invalid input",
      notSignedIn: "not signed in",
      workspaceNotFound: "workspace not found",
      revokeMalformed: "could not revoke the token: malformed request",
      revokeFailed: (reason: string) => `could not revoke the token: ${reason}`,
      revokeNotYours: "could not revoke the token: it does not exist, or it is not yours",
    },
  },

  members: {
    heading: (workspace: string) => `Members of ${workspace}`,
    restricted: "Only members and above can see the team roster.",
    columnName: "Name",
    columnRole: "Role",
    columnSince: "Since",
    you: "you",
    inviteHeading: "Invite someone",
    inviteIntro: "The link is shown once — dex stores its hash, not the link itself.",
    email: "Email",
    role: "Role",
    submit: "Create invite link",
    submitting: "Creating…",
    createdHeading: (email: string) =>
      `Send this link to ${email} — it is shown once and expires in seven days.`,
    invitationsHeading: "Invitations",
    invitationsEmpty: "No invitations sent yet.",
    columnEmail: "Email",
    columnExpires: "Expires",
    columnState: "State",
    stateAccepted: "Accepted",
    stateExpired: "Expired",
    statePending: "Pending",
    revoke: "Revoke",
    errors: {
      emailRequired: "a valid email is required",
      invalidInput: "invalid input",
      notSignedIn: "not signed in",
      workspaceNotFound: "workspace not found",
      alreadyPending: "an invitation for that email is already pending — revoke it first",
      revokeMalformed: "could not revoke the invitation: malformed request",
      revokeFailed: (reason: string) => `could not revoke the invitation: ${reason}`,
      revokeNotAdmin: "could not revoke the invitation: you are not an admin of this workspace",
    },
  },

  shareLinks: {
    heading: "Share links",
    intro:
      "Read-only links to a single decision, for people without an account. Revoking one takes effect immediately.",
    empty: "No share links yet. Create one from a decision’s “Share externally” panel.",
    issued: (date: string) => `issued ${date}`,
    decisionDeleted: "(decision deleted)",
    stateActive: "Active",
    stateExpired: "Expired",
    stateRevoked: "Revoked",
    expires: (date: string) => `expires ${date}`,
    expired: (date: string) => `expired ${date}`,
    revoke: "Revoke",
    errors: {
      notSignedIn: "sign in required",
      decisionNotFound: "decision not found",
      revokeFailed: (reason: string) => `could not revoke the share link: ${reason}`,
      revokeNotYours: "could not revoke the share link: it does not exist, or it is not yours",
    },
  },

  invite: {
    needAccount:
      "You need an account before you can join a workspace. Sign in (or create an account) and then open this invitation link again.",
    invited: (workspace: string, role: string) => `You were invited to ${workspace} as ${role}.`,
    join: (workspace: string) => `Join ${workspace}`,
    joining: "Joining…",
    invalidFor: (email: string) =>
      `This invitation link is not valid for ${email} — it may have expired, been used already, or been sent to a different address.`,
    goToDex: "Go to dex",
    errors: {
      /** Deliberately identical for unknown, expired, already-accepted and wrong-recipient. */
      invalid: "This invitation link is not valid (it may have expired or been used).",
      wrongAccount: (email: string) =>
        `This invitation was sent to ${email}. Sign in with that account to accept it.`,
    },
  },

  // The public, read-only view of one decision. This reader has no session, no shell and
  // nobody to ask what a word means, so nothing here is abbreviated.
  sharedRecord: {
    banner: "Shared record · read only",
    accessExpires: (date: string) => `Access expires ${date}`,
    decided: (date: string) => `decided ${date}`,
    reviewBy: (date: string) => `review by ${date}`,
    why: "Why",
    evidence: "Evidence",
    whatHappenedNext: "What happened next",
    recorded: (date: string) => `recorded ${date}`,
    bySystem: "by the system",
    retracted: "retracted",
    footer: "Recorded in dex · a ledger of decisions",
    // Stored enum values are never shown raw: `consequence_observed` is a column, not a
    // word. Typed against the contract so a new event type cannot ship without a label.
    eventTypes: {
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
    evidenceKinds: {
      commit: "commit",
      pull_request: "pull request",
      work_item: "work item",
      chat_excerpt: "chat excerpt",
      meeting: "meeting",
      url: "url",
      document: "document",
    } satisfies Record<EvidenceKind, string>,
  },
};
