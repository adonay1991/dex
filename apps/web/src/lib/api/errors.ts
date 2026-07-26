import type { PostgrestError } from "@supabase/supabase-js";

// Every API response that is not a success uses this envelope; the CLI switches on
// `error.code`, never on the message.

export const API_ERROR_STATUS = {
  invalid_token: 401,
  insufficient_scope: 403,
  not_found: 404,
  duplicate_suspected: 409,
  validation_error: 422,
  rate_limited: 429,
  internal: 500,
} as const;

export type ApiErrorCode = keyof typeof API_ERROR_STATUS;

export function apiError(
  code: ApiErrorCode,
  message: string,
  extra?: Record<string, unknown>,
): Response {
  return Response.json({ error: { code, message }, ...extra }, { status: API_ERROR_STATUS[code] });
}

/**
 * Postgres speaks first here: trigger and RLS failures carry the real reason (a
 * terminal decision, a CHECK on workarounds…). Surfacing the PG message beats a
 * generic 500 — the CLI prints it verbatim.
 */
export function postgrestError(error: PostgrestError): Response {
  switch (error.code) {
    case "42501": // insufficient_privilege — RLS or a missing column grant
      return apiError("insufficient_scope", error.message);
    case "PGRST116": // no rows where exactly one was expected
      return apiError("not_found", error.message);
    case "23514": // check_violation (append-only guards, workaround review_by…)
    case "23502": // not_null_violation
    case "23503": // foreign_key_violation
    case "23505": // unique_violation
    case "22P02": // invalid_text_representation (bad uuid/enum value)
    case "P0001": // raise_exception from a trigger or RPC
      return apiError("validation_error", error.message);
    default:
      return apiError("internal", error.message);
  }
}
