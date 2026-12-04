import { z } from "zod";

// Unit of work (proposal 2026-12-03, C7). Every accepted decision is tied to the unit of
// work it came out of; what identifies that unit is a property of the project:
//
//   azure_devops → the ADO work item number. Atlax projects: every change hangs off one.
//   slug         → the harness slug of the unit of work — the same name the worktree
//                  (../<repo>-wt/<slug>), the branch (feat/<slug>) and the nahuali card
//                  use. Personal projects have no ticketing, and the slug exists anyway.
//
// The database enforces the same shapes (guard_decision_work_unit); these helpers exist so
// the CLI and the API can say what is wrong before anything is written.

export const WORK_UNIT_KINDS = ["azure_devops", "slug"] as const;
export type WorkUnitKind = (typeof WORK_UNIT_KINDS)[number];
export const workUnitKindSchema = z.enum(WORK_UNIT_KINDS);

/** Mirrors the SQL guard: digits, no leading zero, at most ten. */
export const WORK_ITEM_RE = /^[1-9][0-9]{0,9}$/;
/** Mirrors the SQL guard: lowercase kebab-case. */
export const WORK_UNIT_SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const WORK_UNIT_SLUG_MAX = 100;

// The id must END there: `…/edit/284996abc` is not work item 284996.
const ADO_WORK_ITEM_URL_RE =
  /^https:\/\/dev\.azure\.com\/[^/]+\/[^/]+\/_workitems\/edit\/(\d+)(?:[/?#]|$)/i;
const ADO_SHORT_RE = /^(?:ab#|ado:|#)?(\d+)$/i;

/**
 * Reduce what a person or an agent typed to the stored reference, or null if it cannot be
 * one for this kind. Azure DevOps accepts the forms people paste (`284996`, `AB#284996`,
 * `ado:284996`, the work item URL); a slug is taken as written, only trimmed — lowercasing
 * it silently would hide that the caller and the branch disagree.
 */
export function normalizeWorkUnit(kind: WorkUnitKind, raw: string): string | null {
  const value = raw.trim();
  if (kind === "azure_devops") {
    const fromUrl = ADO_WORK_ITEM_URL_RE.exec(value)?.[1];
    const id = fromUrl ?? ADO_SHORT_RE.exec(value)?.[1];
    return id && WORK_ITEM_RE.test(id) ? id : null;
  }
  return WORK_UNIT_SLUG_RE.test(value) && value.length <= WORK_UNIT_SLUG_MAX ? value : null;
}

/** The branch types of the harness convention; any other prefix is not a unit of work. */
export const WORK_UNIT_BRANCH_TYPES = [
  "feat",
  "fix",
  "chore",
  "docs",
  "refactor",
  "test",
  "perf",
] as const;

const WORK_UNIT_BRANCH_RE = new RegExp(
  `^(?:refs/heads/)?(?:${WORK_UNIT_BRANCH_TYPES.join("|")})/([^/]+)$`,
);

/**
 * Infer the unit of work from a git branch, following the harness convention
 * `<type>/<slug>` — one level, and only the types above — where an Atlax slug starts with its
 * work item (`feat/284996-login-rate-limit`). Returns null when the branch does not follow it:
 * `main`, `release/2026-12` or `dependabot/npm_and_yarn/zod-4` are not units of work, and
 * guessing there is how a decision ends up tied to the wrong one.
 */
export function workUnitFromBranch(kind: WorkUnitKind, branch: string): string | null {
  const slug = WORK_UNIT_BRANCH_RE.exec(branch.trim())?.[1];
  if (!slug) return null;
  if (!(WORK_UNIT_SLUG_RE.test(slug) && slug.length <= WORK_UNIT_SLUG_MAX)) return null;
  if (kind === "azure_devops") {
    const id = /^(\d+)(?:-|$)/.exec(slug)?.[1];
    return id && WORK_ITEM_RE.test(id) ? id : null;
  }
  return slug;
}

/** What each kind expects, for error messages shown to people and agents alike. */
export function describeWorkUnitKind(kind: WorkUnitKind): string {
  return kind === "azure_devops"
    ? "an Azure DevOps work item number (e.g. 284996 or AB#284996)"
    : "the slug of the unit of work, in kebab-case (e.g. login-rate-limit)";
}
