import { DECISION_TYPES, USER_APPENDABLE_EVENT_TYPES } from "@dex/core";
import { VERSION } from "../version";

// Every word the CLI prints. English is the reference: a key is added here first and the
// Spanish file is typed against this shape, so a missing translation is a type error.
//
// This dictionary is the CLI's own on purpose — packages/cli cannot import from apps/web
// (different package, no dependency, and the web dictionaries pull in React/server-only
// modules). The two are allowed to drift in wording; what they must NOT drift on is the
// vocabulary of the domain: "En firme", "En cuestión", "apaño", "prueba".
//
// What is NEVER translated: flag names, command names, `DEC-n`, slugs, and any value that
// comes from the database or the API (status, decision type, event type, evidence kind,
// token kind). Those are identifiers; translating them would make the output a lie.

export const messages = {
  /** Flag parsing (args.ts). */
  args: {
    unknownFlag: (flag: string) => `unknown flag: ${flag}`,
    noValueAllowed: (flag: string) => `flag ${flag} does not take a value`,
    valueRequired: (flag: string) => `flag ${flag} requires a value`,
  },

  /** Flag validation (flags.ts). */
  flags: {
    expectsDate: (flag: string, value: string) =>
      `${flag} expects a YYYY-MM-DD date, got "${value}"`,
    notARealDate: (flag: string, value: string) => `${flag}: "${value}" is not a real date`,
    unknownDecisionType: (value: string) =>
      `unknown decision type "${value}" — expected one of: ${DECISION_TYPES.join(", ")}`,
    unknownStatus: (value: string) => `--status expects draft or decided, got "${value}"`,
    unknownLang: (value: string, locales: readonly string[]) =>
      `--lang expects ${locales.join(" or ")}, got "${value}"`,
  },

  /** Stored configuration and the token (config.ts). */
  config: {
    unreadable: (path: string, reason: string) => `cannot read ${path}: ${reason}`,
    invalidJson: (path: string) => `${path} is not valid JSON — fix it or run \`dex login\` again`,
    unwritable: (path: string, reason: string) => `cannot write ${path}: ${reason}`,
    notAuthenticated: "not authenticated — run `dex login --token <token>` or set DEX_TOKEN",
  },

  /**
   * Transport failures, reworded in errors.ts (`toCliError`).
   *
   * `@dex/api-client` composes these messages in English and must stay that way: it is an
   * HTTP client, shared with the app, and giving it a dictionary would make every consumer
   * inherit the CLI's idea of language. The CLI restates them instead — this is the
   * message an operator sees most often, so it is worth the round trip.
   *
   * `reason` is the underlying cause (DNS, ECONNREFUSED, TLS) and stays verbatim: it comes
   * from the OS, not from us, and translating it would break the one string worth pasting
   * into a search box.
   */
  api: {
    unreachable: (baseUrl: string, reason: string) =>
      `cannot reach the dex API at ${baseUrl} (${reason})`,
    interrupted: (url: string) => `the response from ${url} was interrupted`,
    /** A network failure we could not classify: the original message carries the detail. */
    networkFailure: (detail: string) => `the dex API could not be reached: ${detail}`,
  },

  /** Workspace/project resolution (client.ts). */
  context: {
    noWorkspace:
      "no workspace in context — pass --workspace <slug>, add a .dex.toml to this repo " +
      '(workspace = "…"), or set a default with `dex use <workspace>`',
    /**
     * DEC-4, raised by the commands that write. `dex use` is deliberately NOT offered as
     * a way out here: the default it stores is precisely what this refusal is about, so
     * naming it would point the reader at the one path that cannot fix this.
     */
    noFileInRepo: (repoRoot: string) =>
      `no .dex.toml in ${repoRoot} — inside a repository dex does not fall back to the ` +
      "default workspace: pass --workspace <slug> [--project <slug>] for this command, " +
      'or commit a .dex.toml at the repository root (workspace = "…", project = "…")',
  },

  /** Decision refs (decisions.ts). */
  refs: {
    notADecisionRef: (input: string) =>
      `"${input}" is not a decision ref (expected DEC-<n> or a uuid)`,
  },

  /** Command dispatch (index.ts). */
  dispatch: {
    noHelpTopic: (topic: string) => `no help topic for "${topic}"`,
    unknownFlag: (flag: string) => `unknown flag: ${flag}`,
    unknownCommand: (input: string) => `unknown command: ${input}`,
    unknownCommandDidYouMean: (input: string, suggestion: string) =>
      `unknown command: ${input} (did you mean \`dex ${suggestion}\`?)`,
    flagsGoAfterCommand: (command: string, flag: string) =>
      `flags go after the command: try \`dex ${command} … ${flag}\``,
    flagsGoAfterCommandOrTitle: 'flags go after the command or the title: dex "<title>" --json',
    quoteTheTitle: 'to record a decision, quote the whole title: dex "<title>"',
    usageHint: "run `dex help <command>` for usage",
  },

  /** Compact age column (output.ts). Units, not prose: they sit inside a table cell. */
  age: {
    unknown: "-",
    now: "now",
    minutes: (n: number) => `${n}m`,
    hours: (n: number) => `${n}h`,
    days: (n: number) => `${n}d`,
    months: (n: number) => `${n}mo`,
    years: (n: number) => `${n}y`,
  },

  /** Column headers. The values under them are identifiers and stay as they are. */
  table: {
    ref: "REF",
    status: "STATUS",
    type: "TYPE",
    title: "TITLE",
    age: "AGE",
    slug: "SLUG",
    name: "NAME",
    role: "ROLE",
  },

  add: {
    titleTooShort: "the title must be at least 3 characters",
    workaroundNeedsReview:
      "a workaround needs --review-by YYYY-MM-DD (temporary debt must carry a review date)",
    missingTitle: 'missing title — dex "<title>" [flags]',
    extraArguments: (extra: string) =>
      `unexpected extra arguments (${extra}) — quote the whole title`,
    duplicateFound: (ref: string, title: string) => `Similar decision exists: ${ref} ${title}`,
    duplicateAdvice: (ref: string) =>
      `Use --force to create anyway, or \`dex event ${ref} noted "<what changed>"\``,
    duplicateAdviceShort: "Use --force to create anyway.",
    created: (ref: string, status: string, scope: string) =>
      `Created ${ref} · ${status} · ${scope}`,
    workUnitTyped: (ref: string) => `unit of work: ${ref} (as typed)`,
    workUnitFromBranch: (ref: string, branch: string) =>
      `unit of work: ${ref} (from branch ${branch}; pass --unit to change it)`,
    noWorkUnit: (ref: string) =>
      `no unit of work: it stays a draft until \`dex unit ${ref} <unit>\``,
    unitVerifiedNeedsUnit: "--unit-verified needs --unit: say which unit of work you checked",
  },

  ls: {
    limitNotPositive: (value: string) => `--limit expects a positive integer, got "${value}"`,
    takesNoArguments: (first: string) =>
      `\`dex ls\` takes no arguments (did you mean \`dex search "${first}"\`?)`,
    empty: "No decisions yet.",
  },

  search: {
    missingQuery: 'missing query — dex search "<query>"',
    noMatch: (query: string) => `No decision matches "${query}".`,
  },

  show: {
    missingRef: "missing decision ref — dex show DEC-42",
    context: "Context",
    reviewBy: (date: string) => `review by ${date}`,
    tags: (list: string) => `tags: ${list}`,
    mergedInto: (ref: string) => `merged into ${ref}`,
    evidence: (count: number) => `Evidence (${count})`,
    relations: (count: number) => `Relations (${count})`,
    timeline: (count: number) => `Timeline (${count})`,
    retracted: " (retracted)",
    workUnit: (ref: string, verified: boolean) =>
      `unit of work: ${ref}${verified ? " (verified)" : " (not verified)"}`,
  },

  unit: {
    missingArguments: "missing arguments — dex unit DEC-42 <unit of work>",
    extraArguments: (extra: string) => `unexpected extra arguments (${extra})`,
    set: (ref: string, unit: string, verified: boolean) =>
      `${ref} is tied to ${unit}${verified ? " (verified)" : ""}`,
  },

  id: {
    missingRef: "missing decision ref — dex id DEC-42",
  },

  open: {
    missingRef: "missing decision ref — dex open DEC-42",
    commandFailed: (command: string, code: number, url: string) =>
      `\`${command}\` exited with ${code} — open ${url} manually`,
    cannotLaunch: (reason: string, url: string) =>
      `cannot launch a browser (${reason}) — open ${url} manually`,
    opened: (ref: string, url: string) => `Opened ${ref} — ${url}`,
  },

  event: {
    unknownType: (value: string) =>
      `unknown event type "${value}" — expected one of: ${USER_APPENDABLE_EVENT_TYPES.join(", ")}`,
    missingRefForShortcut: (command: string) =>
      `missing decision ref — dex ${command} DEC-42 "<body>"`,
    missingRef: 'missing decision ref — dex event DEC-42 <type> "<body>"',
    retractedNeedsTarget: "`retracted` needs --retracts <eventId> (a retraction targets one event)",
    reviewExtendedNeedsDate: "`review_extended` needs --review-by YYYY-MM-DD",
    appended: (eventType: string, ref: string, seq: number) =>
      `Appended ${eventType} to ${ref} (seq ${seq})`,
  },

  link: {
    missingRef: "missing decision ref — dex link DEC-42 PR#470",
    nothingToLink: "nothing to link — pass evidence refs and/or --excerpt",
    unrecognized: (list: string) =>
      `unrecognized evidence: ${list} — expected PR#470, a github/ADO URL, a commit SHA, ` +
      "AB#1234, meeting:YYYY-MM-DD, or any https:// URL (use --excerpt for free text)",
    excerptNeedsStdin: "--excerpt - reads stdin, but nothing is piped in",
    excerptEmptyStdin: "--excerpt - got empty stdin",
    linked: (count: number, ref: string) =>
      `Linked ${count} evidence ${count === 1 ? "item" : "items"} to ${ref}`,
    evidenceFallbackKind: "evidence",
  },

  supersede: {
    missingArguments: 'missing arguments — dex supersede DEC-12 "<new title>"',
    extraArguments: (extra: string) =>
      `unexpected extra arguments (${extra}) — quote the whole title`,
    relationFailed: (ref: string, url: string, reason: string) =>
      `${ref} was created (${url}) but the supersede relation failed: ${reason}. ` +
      `Retry with \`dex supersede\` on ${ref} once fixed.`,
    recorded: (ref: string, predecessorRef: string) => `${ref} supersedes ${predecessorRef}`,
  },

  /**
   * Section titles of `dex health`. They say the same thing as the app's `/health` page,
   * in the CLI's own words: this dictionary and the web one are allowed to differ in
   * wording, never in the vocabulary of the domain.
   */
  health: {
    takesNoArguments: (first: string) =>
      `\`dex health\` takes no arguments (did you mean \`dex health -p ${first}\`?)`,
    nothingPending: "Nothing pending.",
    section: (title: string, count: number) => `${title} (${count})`,
    overdue: "Workarounds past their review date",
    challenged: "Challenged, awaiting resolution",
    // The count is appended in parentheses, so these titles carry none of their own.
    consequences: "Consequences observed in the last 90 days",
    noEvidence: "Decided without evidence",
    staleAgreements: "Agreements not revalidated in six months",
    conflicts: "Unresolved conflicts",
    due: "DUE",
    detail: "DETAIL",
  },

  export: {
    unknownFormat: (value: string) => `--format expects jsonl or markdown, got "${value}"`,
    takesNoArguments: "`dex export` takes no arguments (use --workspace to pick the tenant)",
    writeFailed: (path: string, reason: string) => `cannot write ${path}: ${reason}`,
    written: (workspace: string, format: string, path: string) =>
      `Exported ${workspace} (${format}) to ${path}`,
  },

  auth: {
    loginTakesNoArguments: "`dex login` takes no arguments — pass --token <token>",
    missingToken:
      "missing token — create one in the app (Settings → API tokens) and run " +
      "`dex login --token dexp_…`",
    unusualTokenPrefix: "warning: tokens normally start with dexp_ (human) or dexw_ (agent)",
    loggedIn: (apiUrl: string, displayName: string) => `Logged in to ${apiUrl} as ${displayName}`,
    tokenLine: (kind: string, scopes: string) => `Token: ${kind} · scopes: ${scopes}`,
    tokenLineWithSource: (kind: string, source: string, scopes: string) =>
      `Token: ${kind} (from ${source}) · scopes: ${scopes}`,
    noScopes: "none",
    savedTo: (path: string) => `Saved to ${path} (mode 600)`,
    tokenRemoved: (path: string) => `Token removed from ${path}`,
    noStoredToken: (path: string) => `No stored token in ${path}`,
    envTokenStillSet: "Note: DEX_TOKEN is still set in this environment and takes precedence.",
    defaultContext: (scope: string) => `Default context: ${scope}`,
    missingUseTarget: "missing target — dex use <workspace>[/<project>]",
    invalidUseTarget: (target: string) =>
      `"${target}" is not a valid <workspace>[/<project>] target`,
    workspaceNotFound: (slug: string, available: string) =>
      `workspace "${slug}" not found — available: ${available}`,
    projectNotFound: (slug: string, workspace: string, available: string) =>
      `project "${slug}" not found in ${workspace} — available: ${available}`,
    noneAvailable: "none",
    defaultContextSet: (scope: string) => `Default context set to ${scope}`,
    savedUnverified: (path: string) => `Saved to ${path} (not verified: no token yet)`,
  },

  help: {
    general: `dex ${VERSION} — decision log CLI

Usage
  dex "<title>" [flags]        record a decision (implicit \`add\`)
  dex <command> [args] [flags]

Commands
  add          record a decision
  ls           list decisions
  search       full-text search
  show         show a decision with its timeline
  id           print only the permalink (pipe-friendly)
  open         open a decision in the browser
  event        append an event to a decision
  consequence  shortcut for \`event <ref> consequence_observed\`
  reaffirm     shortcut for \`event <ref> reaffirmed\`
  link         attach evidence (PR, commit, work item, URL, excerpt)
  supersede    record a decision that supersedes another
  unit         tie a decision to its unit of work (ticket or slug)
  health       what needs attention: overdue reviews, conflicts, decisions without evidence
  export       export a workspace (jsonl | markdown)
  login        store an API token
  logout       forget the stored token
  whoami       show the authenticated identity and workspaces
  use          set the default workspace[/project]
  help         show help for a command

Global flags
  -W, --workspace <slug>   workspace (overrides .dex.toml and defaults)
  -p, --project <slug>     project
      --lang <en|es>       language of this run (overrides DEX_LANG and LANG/LC_ALL)
      --json               one-line machine output: {"schema_version":1,"ok":…}
      --no-input           accepted everywhere (dex never prompts, TTY or not)
  -h, --help               help for a command
  -v, --version            print the version

Context resolution
  --workspace/--project → .dex.toml in cwd or an ancestor → defaults from the config file.

Environment
  DEX_TOKEN, DEX_API_URL override the stored config. DEX_LANG (then LC_ALL/LC_MESSAGES/LANG)
  picks the language. NO_COLOR disables colors.

Exit codes
  0 ok · 1 error · 2 usage · 3 auth · 4 network · 5 duplicate suspected`,

    topics: {
      add: `dex add "<title>" [flags]   (the \`add\` word is optional)

Records a decision. A draft only needs its title; a decided one also needs its unit of
work — the Azure DevOps work item or the slug of the work, depending on the project.

Flags
  -t, --type <type>        ${DECISION_TYPES.join(" | ")}
  -w, --why <text>         context: why this was decided
  -s, --statement <text>   the decision itself, stated in one sentence
      --status <s>         draft | decided (default: decided)
      --draft              same as --status draft
      --date YYYY-MM-DD    backdate (sent as noon UTC)
      --review-by DATE     review date (required for --type workaround)
      --link <ref>         evidence: PR#470, a SHA, AB#1234, a URL… (repeatable)
      --tag <tag>          (repeatable)
      --with <name>        participant, recorded as \`consulted\` (repeatable)
      --force              create even if a similar decision exists
      --idempotency-key K  override the generated Idempotency-Key
  -u, --unit <ref>         unit of work: 284996, AB#284996 or a slug (login-rate-limit)
      --unit-verified      you checked that the unit of work exists
  -W, --workspace / -p, --project / --json

Notes
  Without --unit, the unit of work is inferred from the current git branch when it
  follows <type>/<slug> (feat/284996-login → 284996 in an Azure DevOps project).
  A 409 duplicate exits 5 and prints the existing ref — append an event instead.
  Agent tokens (dexw_) always create drafts, whatever --status says.`,

      ls: `dex ls [flags]

Lists decisions, newest first.

Flags
      --status <s>   filter by status
      --type <t>     filter by decision type
      --limit <n>    max rows
  -q, --query <q>    filter by text
  -W, --workspace / -p, --project / --json`,

      search: `dex search "<query>" [flags]

Full-text search across the workspace (statements and evidence).

Flags
  -W, --workspace / --json`,

      show: `dex show <ref> [flags]

Shows a decision: header, evidence, relations and the event timeline.

Flags
  -W, --workspace / --json`,

      id: `dex id <ref> [flags]

Prints ONLY the permalink, for pipes: \`dex id DEC-42 | pbcopy\`.

Flags
  -W, --workspace / --json`,

      open: `dex open <ref> [flags]

Opens the decision in the default browser.

Flags
  -W, --workspace / --json`,

      event: `dex event <ref> <type> ["<body>"] [flags]

Appends an event to the timeline (append-only; nothing is ever edited).

Types
  ${USER_APPENDABLE_EVENT_TYPES.join(", ")}

Flags
      --date YYYY-MM-DD   when it happened (backdating)
      --link <ref>        evidence attached to the event (repeatable)
      --review-by DATE    new review date (for review_extended)
      --retracts <id>     event id being retracted (for retracted)
  -W, --workspace / --json

Shortcuts
  dex consequence <ref> "…"   → event <ref> consequence_observed
  dex reaffirm <ref> "…"      → event <ref> reaffirmed`,

      consequence: `dex consequence <ref> "<body>" [flags]

Shortcut for \`dex event <ref> consequence_observed "<body>"\`.`,

      reaffirm: `dex reaffirm <ref> "<body>" [flags]

Shortcut for \`dex event <ref> reaffirmed "<body>"\`.`,

      link: `dex link <ref> <evidence...> [flags]

Attaches evidence. Each argument is auto-detected: PR#470, github URLs, a commit SHA,
AB#1234, meeting:2026-07-23, or any URL.

Flags
      --excerpt <text|->   store verbatim text as chat_excerpt evidence ("-" reads stdin)
  -W, --workspace / --json`,

      supersede: `dex supersede <predecessorRef> "<new title>" [flags]

Creates the new decision and records that it supersedes the previous one.

Flags
      --note <text>    note attached to the supersede relation
  plus every \`dex add\` flag (-t, -w, -s, --date, --link, --tag, --with…)`,

      health: `dex health [flags]

What needs attention right now, the same report the app shows on /health: workarounds
past their review date, challenged decisions still open, consequences observed in the
last 90 days, decided without evidence, agreements nobody has revalidated in six months,
and unresolved conflicts. Empty sections are omitted.

Flags
  -W, --workspace / -p, --project / --json`,

      export: `dex export [flags]

Exports the whole workspace, readable without the app.

Flags
      --format <f>   jsonl (default) | markdown
  -o, --output <f>   write to a file instead of stdout
  -W, --workspace / --json`,

      login: `dex login --token <token> [--api-url <url>]

Validates the token against /me and stores it in the config file (chmod 600).`,

      logout: `dex logout

Removes the stored token. Defaults and API URL are kept.`,

      whoami: `dex whoami [--json]

Shows the identity behind the current token, its scopes and its workspaces.`,

      use: `dex use <workspace>[/<project>]

Stores the default context used when no flag and no .dex.toml apply.`,

      unit: `dex unit <ref> <unit of work> [flags]

Ties a decision to its unit of work, or corrects it. A draft needs one before it can be
accepted. The project decides the kind: an Azure DevOps work item (284996, AB#284996, the
work item URL) or the slug of the work (login-rate-limit). Agent tokens may use it: it
does not promote the draft.

Flags
      --verified       you checked that the unit of work exists
  -W, --workspace / --json`,

      help: `dex help [command]`,
    },
  },
};

export type Messages = typeof messages;
