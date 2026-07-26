// Error taxonomy of the /api/v1 contract. Every failure the client can produce is one
// of these three, so callers (the CLI) can map them to stable exit codes without
// sniffing strings.

/** Wire shape of an API error: `{"error":{"code","message"}}` (+ optional siblings). */
export interface ApiErrorPayload {
  code: string;
  message: string;
}

/** Payload attached to a 409 `duplicate_suspected` response. */
export interface DuplicateInfo {
  ref: string;
  id: string;
  title: string;
  url: string;
}

/** The API answered with a non-2xx status. `code` comes from the body when present. */
export class DexApiError extends Error {
  readonly code: string;
  readonly status: number;
  /** Parsed response body when it was JSON, raw text otherwise, `undefined` when empty. */
  readonly body: unknown;

  constructor(args: { code: string; message: string; status: number; body?: unknown }) {
    super(args.message);
    this.name = "DexApiError";
    this.code = args.code;
    this.status = args.status;
    this.body = args.body;
  }
}

/**
 * 409 with `code: "duplicate_suspected"`. Modelled apart because it is not a failure:
 * it is the dedupe answer, and the CLI turns it into its own exit code so agents can
 * branch on "append an event instead of creating".
 */
export class DexDuplicateError extends DexApiError {
  readonly duplicate: DuplicateInfo | null;

  constructor(args: {
    message: string;
    status: number;
    body?: unknown;
    duplicate: DuplicateInfo | null;
  }) {
    super({
      code: "duplicate_suspected",
      message: args.message,
      status: args.status,
      body: args.body,
    });
    this.name = "DexDuplicateError";
    this.duplicate = args.duplicate;
  }
}

/** The request never produced a response (DNS, connection refused, TLS, abort). */
export class DexNetworkError extends Error {
  readonly url: string;

  constructor(message: string, url: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "DexNetworkError";
    this.url = url;
  }
}

export function isDexApiError(error: unknown): error is DexApiError {
  return error instanceof DexApiError;
}

export function isDexDuplicateError(error: unknown): error is DexDuplicateError {
  return error instanceof DexDuplicateError;
}

export function isDexNetworkError(error: unknown): error is DexNetworkError {
  return error instanceof DexNetworkError;
}
