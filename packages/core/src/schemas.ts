import { z } from "zod";
import {
  captureSourceKindSchema,
  DEFAULT_PARTICIPANT_ROLE,
  decisionTypeSchema,
  participantRoleSchema,
} from "./enums";
import { USER_APPENDABLE_EVENT_TYPES } from "./transitions";

// Shared input schemas: Server Actions, the Hono API and the CLI all validate with
// these. The extraction schemas are ALSO the structured-output contract for the AI
// extraction path — in-app (Anthropic API, feature-flagged) and the `dex-extract`
// Claude Code skill must stay in sync with them.

export const participantInputSchema = z.object({
  /** Member user id (uuid) — omit for external parties. */
  userId: z.uuid().optional(),
  /** Free text for externals, e.g. "CRM integration team". */
  displayName: z.string().min(1).max(200).optional(),
  organization: z.string().max(200).optional(),
  role: participantRoleSchema.default(DEFAULT_PARTICIPANT_ROLE),
});

export const decisionCreateInputSchema = z
  .object({
    title: z.string().min(3, { error: "title must be at least 3 characters" }).max(200),
    /** Resolved server-side from slug + workspace context. */
    projectSlug: z.string().min(1).optional(),
    statement: z.string().max(2000).optional(),
    context: z.string().max(20_000).optional(),
    decisionType: decisionTypeSchema.default("other"),
    /**
     * Defaults to `draft` — the safe side for the channel that omits it (agents; §4.8:
     * agent captures are born draft). Human fast paths (CLI `dex add`, quick-add) pass
     * `decided` explicitly; F1 additionally forces `draft` server-side for dexw_ tokens.
     */
    initialStatus: z.enum(["draft", "decided"]).default("draft"),
    /** Backdate: when the decision actually happened. */
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    /** Contract CHECK: required when decisionType is `workaround`. */
    reviewBy: z.iso.date().optional(),
    tags: z.array(z.string().min(1).max(50)).default([]),
    participants: z.array(participantInputSchema).default([]),
    /** Raw evidence refs, parsed with parseEvidenceRef server-side. */
    links: z.array(z.string().min(1)).default([]),
    /**
     * Unit of work, as typed (`284996`, `AB#284996`, `login-rate-limit`); normalized
     * server-side against the project's kind. Required to create a decision as `decided`.
     */
    workUnit: z.string().min(1).max(300).optional(),
    /** Current git branch, used to infer the unit of work when `workUnit` is absent. */
    branch: z.string().min(1).max(255).optional(),
    /** The caller checked that the unit of work exists (e.g. `az boards work-item show`). */
    workUnitVerified: z.boolean().default(false),
  })
  .refine((d) => d.decisionType !== "workaround" || d.reviewBy !== undefined, {
    error: "a workaround requires reviewBy (temporary debt must have a review date)",
    path: ["reviewBy"],
  });
export type DecisionCreateInput = z.infer<typeof decisionCreateInputSchema>;

/** Set or correct the unit of work of an existing decision. */
export const workUnitUpdateInputSchema = z.object({
  workUnit: z.string().min(1).max(300),
  workUnitVerified: z.boolean().default(false),
});
export type WorkUnitUpdateInput = z.infer<typeof workUnitUpdateInputSchema>;

/** Entries whose whole content is their text: without a body there is nothing to read. */
const ANNOTATION_EVENT_TYPES: readonly string[] = [
  "clarified",
  "noted",
  "implemented",
  "consequence_observed",
];

export const eventAppendInputSchema = z
  .object({
    eventType: z.enum(USER_APPENDABLE_EVENT_TYPES),
    body: z.string().max(20_000).optional(),
    occurredAt: z.iso.datetime({ offset: true }).optional(),
    /** For `retracted`: id of the event being retracted. */
    retractsEventId: z.uuid().optional(),
    /** For `review_extended`: the new review date. */
    reviewBy: z.iso.date().optional(),
    links: z.array(z.string().min(1)).default([]),
  })
  /**
   * An annotation with nothing written in it records nothing — and the log is append-only,
   * so a stray click leaves a blank entry that nothing can remove. Transitions are exempt:
   * `decided` says what it has to say by existing. `retracted` and `review_extended` carry
   * their meaning in another field.
   */
  .refine(
    (e) => !ANNOTATION_EVENT_TYPES.includes(e.eventType) || (e.body?.trim().length ?? 0) > 0,
    { error: "this kind of entry needs something written in it", path: ["body"] },
  )
  .refine((e) => e.eventType !== "retracted" || e.retractsEventId !== undefined, {
    error: "a retraction must target a concrete event (retractsEventId)",
    path: ["retractsEventId"],
  })
  .refine((e) => e.eventType !== "review_extended" || e.reviewBy !== undefined, {
    error: "extending a review requires the new reviewBy date",
    path: ["reviewBy"],
  });
export type EventAppendInput = z.infer<typeof eventAppendInputSchema>;

// ---- AI extraction (shared contract for in-app extraction AND the dex-extract skill) ----

export const extractionCandidateSchema = z.object({
  /** Imperative, self-contained, English, readable without the transcript. */
  statement: z.string(),
  status: z.enum(["proposed", "decided"]),
  decisionType: decisionTypeSchema,
  contextSummary: z.string(),
  rationale: z.string().nullable(),
  alternatives: z.array(z.object({ option: z.string(), reasonRejected: z.string().nullable() })),
  participants: z.array(z.object({ name: z.string(), roleHint: z.string().nullable() })),
  /** ISO date if inferable from the text — enables retroactive capture. */
  occurredAtHint: z.string().nullable(),
  /** e.g. "CRM integrator" — signals an `agreement` with a third party. */
  involvesThirdParty: z.string().nullable(),
  /** "until the fix lands", "next sprint"… — signals a workaround review date. */
  reviewHint: z.string().nullable(),
  /** VERBATIM substrings of the source; stored as chat_excerpt evidence. */
  supportingQuotes: z.array(z.object({ speaker: z.string().nullable(), text: z.string() })),
  suggestedTags: z.array(z.string()),
  confidence: z.number().min(0).max(1),
});
export type ExtractionCandidate = z.infer<typeof extractionCandidateSchema>;

export const extractionResultSchema = z.object({
  candidates: z.array(extractionCandidateSchema),
  /** Discussed but explicitly left undecided — surfaced, never auto-recorded. */
  openQuestions: z.array(z.string()),
});
export type ExtractionResult = z.infer<typeof extractionResultSchema>;

export const captureSourceInputSchema = z.object({
  kind: captureSourceKindSchema,
  rawText: z.string().min(1).max(120_000),
  projectSlug: z.string().optional(),
  /** Approximate date of the source (chat/meeting), for occurredAt hints. */
  occurredAt: z.iso.date().optional(),
});
export type CaptureSourceInput = z.infer<typeof captureSourceInputSchema>;
