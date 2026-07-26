/**
 * The PostgREST embeds this app relies on, in one place so they can be exercised.
 *
 * Every domain foreign key is composite ((x_id, workspace_id) → (id, workspace_id)) and
 * PostgREST cannot resolve those by column name: it answers PGRST200. The app pattern of
 * `data ?? []` turns that rejection into an empty list, so a broken embed shows up as
 * "nothing to report" rather than as an error. That is exactly how Health went from the
 * first day without ever listing a consequence or a conflict.
 *
 * Rule: embed by TABLE name. Only single-column FKs (workspace_member → workspace) may be
 * embedded by column. When a table has two FKs to the same table, disambiguate by
 * constraint name.
 *
 * embeds.test.ts runs every one of these against the local PostgREST.
 */

/** decision_event → decision. Used by Health (consequences) and the weekly digest. */
export const EVENT_WITH_DECISION =
  "id, decision_id, occurred_at, body, decision(id, number, title, status, decision_type, review_by)";

/** Same relationship, narrower projection, used by the digest. */
export const EVENT_WITH_DECISION_BRIEF = "id, decision(number, title)";

/**
 * decision_relation → decision, twice. Two FKs to the same table, so each side names its
 * constraint; renaming either constraint in a migration silently empties the section.
 */
export const RELATION_WITH_BOTH_SIDES =
  "note, from:decision!decision_relation_from_decision_id_workspace_id_fkey(id, number, title, status, decision_type, review_by), to:decision!decision_relation_to_decision_id_workspace_id_fkey(id, number, title, status, decision_type, review_by)";

/** share_link → decision, used by Settings → Share links. */
export const SHARE_LINK_WITH_DECISION =
  "id, token_prefix, created_at, expires_at, revoked_at, decision(number, title)";

/** decision → project, used by the triage queue. */
export const DECISION_WITH_PROJECT =
  "id, number, title, statement, decision_type, captured_via, created_at, project(slug, name)";

/** workspace_member → workspace: the ONE single-column FK, so the column form is valid. */
export const MEMBERSHIP_WITH_WORKSPACE = "workspace:workspace_id(slug)";

export const EMBEDS: ReadonlyArray<{ table: string; select: string; note: string }> = [
  { table: "decision_event", select: EVENT_WITH_DECISION, note: "Health · consequences" },
  { table: "decision_event", select: EVENT_WITH_DECISION_BRIEF, note: "digest · consequences" },
  { table: "decision_relation", select: RELATION_WITH_BOTH_SIDES, note: "Health · conflicts" },
  { table: "share_link", select: SHARE_LINK_WITH_DECISION, note: "settings · share links" },
  { table: "decision", select: DECISION_WITH_PROJECT, note: "triage · drafts" },
  { table: "workspace_member", select: MEMBERSHIP_WITH_WORKSPACE, note: "root · first workspace" },
];
