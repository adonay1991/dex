import { DECISION_TYPES, USER_APPENDABLE_EVENT_TYPES } from "@dex/core";
import type { Ctx } from "./ctx";
import { EXIT, type ExitCode } from "./errors";
import { emitJsonOk } from "./output";
import { VERSION } from "./version";

export const GENERAL_HELP = `dex ${VERSION} — decision log CLI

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
  export       export a workspace (jsonl | markdown)
  login        store an API token
  logout       forget the stored token
  whoami       show the authenticated identity and workspaces
  use          set the default workspace[/project]
  help         show help for a command

Global flags
  -W, --workspace <slug>   workspace (overrides .dex.toml and defaults)
  -p, --project <slug>     project
      --json               one-line machine output: {"schema_version":1,"ok":…}
      --no-input           accepted everywhere (dex never prompts, TTY or not)
  -h, --help               help for a command
  -v, --version            print the version

Context resolution
  --workspace/--project → .dex.toml in cwd or an ancestor → defaults from the config file.

Environment
  DEX_TOKEN, DEX_API_URL override the stored config. NO_COLOR disables colors.

Exit codes
  0 ok · 1 error · 2 usage · 3 auth · 4 network · 5 duplicate suspected`;

const HELP: Record<string, string> = {
  add: `dex add "<title>" [flags]   (the \`add\` word is optional)

Records a decision. Only the title is mandatory; everything else is later curation.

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
  -W, --workspace / -p, --project / --json

Notes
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

  help: `dex help [command]`,
};

export function commandHelp(name: string): string | null {
  return HELP[name] ?? null;
}

export const HELP_TOPICS = Object.keys(HELP);

/** `--help` answers in the envelope too, so `--json` output is always parseable. */
export function emitHelp(ctx: Ctx, topic?: string): ExitCode {
  const text = (topic ? commandHelp(topic) : null) ?? GENERAL_HELP;
  if (ctx.json) emitJsonOk(ctx, { help: text });
  else ctx.out(text);
  return EXIT.OK;
}
