---
name: dex-extract
description: Extract decisions from pasted chat/meeting text and record them as Dex drafts via the dex CLI (zero-API extraction path). Trigger; the user pastes a transcript/chat/meeting notes and asks to extract or record the decisions in it, or says "dex extract".
---

# dex-extract — extraction via agent session (no Anthropic API key needed)

You are the F2 extraction path of Dex running on the operator's Claude subscription.
The in-app extraction (feature-flagged by ANTHROPIC_API_KEY) uses the SAME contract:
`packages/core/src/schemas.ts` → `extractionResultSchema`. If this file and that schema
ever disagree, the schema wins — update this skill.

## Preconditions
- `dex whoami` succeeds (CLI configured with a token). If not, stop and tell the user to
  run `dex login --token <dexp_…>` first.
- Resolve the target project: `.dex.toml` in cwd, or ask which workspace/project.

## Step 1 — Extract candidates from the pasted text

A decision is: a choice that was made (or explicitly proposed) that constrains future
work. INCLUDE: architecture/design choices, product choices, process choices, TEMPORARY
WORKAROUNDS ("for now we'll…"), and AGREEMENTS with third parties ("we agreed with the
CRM team that…") — verbal agreements are the most commonly lost kind. EXCLUDE: status
updates, task assignments, questions with no resolution, opinions nobody acted on.

Prefer RECALL over precision — borderline candidates go in with low confidence; the human
reviews everything in the triage queue. Never invent rationale or participants. Quotes
must be verbatim substrings of the input. Statements in English, imperative,
self-contained (readable without the transcript).

For each candidate, derive (mirror of `extractionCandidateSchema`):
statement · status (proposed|decided) · decisionType (architecture|product|agreement|
workaround|process|other) · contextSummary · rationale? · alternatives[] ·
participants[{name, roleHint}] · occurredAtHint (ISO date if inferable) ·
involvesThirdParty? · reviewHint? ("for two weeks" → concrete review date) ·
supportingQuotes[{speaker, text}] (VERBATIM) · suggestedTags[] · confidence 0–1.

Also collect openQuestions[] — discussed but explicitly left undecided. Report them to
the user at the end; never record them.

## Step 2 — Record each candidate as a DRAFT via the CLI

For every candidate (highest confidence first):

1. Dedupe first: `dex search "<3-4 palabras clave del statement>" --json`. If a clearly
   matching decision exists, do NOT create — append instead:
   `dex event DEC-n <clarified|consequence_observed|challenged> "<contextSummary>" --json`
   and attach the quote: `echo "<quote>" | dex link DEC-n --excerpt -`.
2. Otherwise create as draft (drafts land in the app's triage queue for human promotion):
   `dex "<statement>" --draft -t <type> -w "<contextSummary>" [--date <occurredAtHint>]
   [--review-by <fecha si reviewHint>] [--tag <t>…] [--with "<participant>"…] --json`
   - Exit code 5 (duplicate_suspected) → treat as case 1: `dex event` on the returned ref.
3. Attach the verbatim quotes: `echo "<quote>" | dex link <ref> --excerpt -`.
4. Evidence hints in the text (PR #470, SHAs, AB#123, URLs) → `dex link <ref> <hint>`.

## Step 3 — Report to the user

A compact table: ref · statement · confidence · action taken (created draft / merged into
DEC-n) + the open questions + a reminder that drafts await review in the app (triage).
Do NOT promote drafts to decided yourself — that is the human's gesture.
