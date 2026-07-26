import {
  DexApiError,
  DexDuplicateError,
  DexNetworkError,
  type DuplicateInfo,
} from "@dex/api-client";

/** Stable exit codes — part of the programmatic contract for agents (DESIGN §6.1). */
export const EXIT = {
  OK: 0,
  ERROR: 1,
  USAGE: 2,
  AUTH: 3,
  NETWORK: 4,
  DUPLICATE: 5,
} as const;

export type ExitCode = (typeof EXIT)[keyof typeof EXIT];

/** Every failure path ends here: a code for `--json`, a message for humans, an exit code. */
export class CliError extends Error {
  readonly code: string;
  readonly exitCode: ExitCode;
  /** Extra fields merged into the `error` object of the JSON envelope. */
  readonly extra?: Record<string, unknown>;

  constructor(
    message: string,
    code = "error",
    exitCode: ExitCode = EXIT.ERROR,
    extra?: Record<string, unknown>,
  ) {
    super(message);
    this.name = "CliError";
    this.code = code;
    this.exitCode = exitCode;
    this.extra = extra;
  }
}

export function usageError(message: string): CliError {
  return new CliError(message, "usage", EXIT.USAGE);
}

export function authError(message: string): CliError {
  return new CliError(message, "not_authenticated", EXIT.AUTH);
}

export class DuplicateCliError extends CliError {
  readonly duplicate: DuplicateInfo | null;

  constructor(message: string, duplicate: DuplicateInfo | null) {
    super(message, "duplicate_suspected", EXIT.DUPLICATE, duplicate ? { duplicate } : undefined);
    this.name = "DuplicateCliError";
    this.duplicate = duplicate;
  }
}

/** 401/403 and token-shaped API codes are auth failures; everything else is application. */
function exitCodeForApiError(error: DexApiError): ExitCode {
  if (error.status === 401 || error.status === 403) return EXIT.AUTH;
  if (["invalid_token", "token_expired", "insufficient_scope"].includes(error.code)) {
    return EXIT.AUTH;
  }
  return EXIT.ERROR;
}

/** Normalizes anything thrown during a command into a CliError. */
export function toCliError(error: unknown): CliError {
  if (error instanceof CliError) return error;
  if (error instanceof DexDuplicateError) {
    return new DuplicateCliError(error.message, error.duplicate);
  }
  if (error instanceof DexApiError) {
    return new CliError(error.message, error.code, exitCodeForApiError(error), {
      status: error.status,
    });
  }
  if (error instanceof DexNetworkError) {
    return new CliError(error.message, "network_error", EXIT.NETWORK);
  }
  if (error instanceof Error) return new CliError(error.message, "error", EXIT.ERROR);
  return new CliError(String(error), "error", EXIT.ERROR);
}
