import type { EvidenceKind } from "./enums";

// Single-input evidence parsing (DESIGN §6): `dex link` and the dashboard evidence
// input share this. Paste anything — PR ref, SHA, ADO work item, URL, meeting date —
// and it normalizes to a typed reference. Returns null when nothing matches (caller
// may then offer to store the input as a chat_excerpt).

export interface ParsedEvidenceRef {
  kind: EvidenceKind;
  /** e.g. "github" | "azure_devops". Free text by contract (no enum). */
  provider?: string;
  /** SHA, "org/repo#470", work item id… */
  externalRef?: string;
  url?: string;
  /** ISO date for `meeting:YYYY-MM-DD` refs. */
  occurredAt?: string;
  /** True for short refs (#470, bare SHA) that must be resolved against the project's default repo. */
  needsProjectContext?: boolean;
}

const GITHUB_PR_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/i;
const GITHUB_COMMIT_RE = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/commit\/([0-9a-f]{7,40})/i;
const ADO_WORK_ITEM_URL_RE = /^https:\/\/dev\.azure\.com\/[^/]+\/[^/]+\/_workitems\/edit\/(\d+)/i;
const ADO_PR_URL_RE = /^https:\/\/dev\.azure\.com\/.+\/_git\/[^/]+\/pullrequest\/(\d+)/i;
const SHORT_PR_RE = /^(?:pr[#:]|#)(\d+)$/i;
const ADO_SHORT_RE = /^(?:ab#|ado:)(\d+)$/i;
const BARE_SHA_RE = /^[0-9a-f]{7,40}$/i;
const MEETING_RE = /^meeting:(\d{4}-\d{2}-\d{2})$/i;
const URL_RE = /^https?:\/\/\S+$/i;

export function parseEvidenceRef(input: string): ParsedEvidenceRef | null {
  const raw = input.trim();
  if (!raw) return null;

  let m = GITHUB_PR_RE.exec(raw);
  if (m) {
    return {
      kind: "pull_request",
      provider: "github",
      externalRef: `${m[1]}/${m[2]}#${m[3]}`,
      url: raw,
    };
  }

  m = GITHUB_COMMIT_RE.exec(raw);
  if (m) {
    return { kind: "commit", provider: "github", externalRef: m[3], url: raw };
  }

  m = ADO_WORK_ITEM_URL_RE.exec(raw);
  if (m) {
    return { kind: "work_item", provider: "azure_devops", externalRef: m[1], url: raw };
  }

  m = ADO_PR_URL_RE.exec(raw);
  if (m) {
    return { kind: "pull_request", provider: "azure_devops", externalRef: m[1], url: raw };
  }

  m = ADO_SHORT_RE.exec(raw);
  if (m) {
    return { kind: "work_item", provider: "azure_devops", externalRef: m[1] };
  }

  m = SHORT_PR_RE.exec(raw);
  if (m) {
    return { kind: "pull_request", externalRef: `#${m[1]}`, needsProjectContext: true };
  }

  m = MEETING_RE.exec(raw);
  if (m?.[1]) {
    // Reject impossible dates (2026-13-99): roundtrip through Date must be lossless.
    const iso = m[1];
    const d = new Date(`${iso}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso) return null;
    return { kind: "meeting", occurredAt: iso };
  }

  // All-digit strings are ambiguous (ADO work item? PR? numeric-only SHA is astronomically
  // rare) — require an explicit prefix (AB#/PR#/#) instead of silently mistyping evidence.
  if (/^\d+$/.test(raw)) return null;

  if (BARE_SHA_RE.test(raw)) {
    return { kind: "commit", externalRef: raw.toLowerCase(), needsProjectContext: true };
  }

  if (URL_RE.test(raw)) {
    return { kind: "url", url: raw };
  }

  return null;
}
