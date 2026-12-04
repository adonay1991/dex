import {
  type ApiErrorPayload,
  DexApiError,
  DexDuplicateError,
  DexNetworkError,
  type DuplicateInfo,
} from "./errors";
import type {
  AddEvidenceInput,
  AppendEventInput,
  CreateDecisionInput,
  CreatedDecision,
  CreatedEvent,
  CreatedEvidence,
  DecisionDetail,
  DecisionListItem,
  ExportFormat,
  HealthReport,
  ListDecisionsParams,
  MeResponse,
  MutationOptions,
  ProjectSummary,
  SearchResult,
  SetWorkUnitInput,
  SetWorkUnitResult,
  SupersedeInput,
  SupersedeResult,
  WorkspaceSummary,
} from "./types";

/** Minimal fetch surface; injectable so the CLI can be tested without network. */
export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export interface DexClientOptions {
  /** App origin, e.g. `https://dex.example.app`. A trailing `/api/v1` is tolerated. */
  baseUrl: string;
  /** `dexp_…` (human) or `dexw_…` (agent). Format is validated by the server, not here. */
  token: string;
  fetch?: FetchLike;
  userAgent?: string;
}

const API_PREFIX = "/api/v1";

/** Strips trailing slashes and a redundant `/api/v1` suffix from a configured base URL. */
export function normalizeBaseUrl(input: string): string {
  const base = input.trim().replace(/\/+$/, "");
  return base.endsWith(API_PREFIX) ? base.slice(0, -API_PREFIX.length) : base;
}

type QueryValue = string | number | boolean | undefined | null;

interface RequestOptions {
  query?: Record<string, QueryValue>;
  body?: unknown;
  idempotencyKey?: string;
  accept?: "json" | "text";
}

export class DexClient {
  /** App origin without the `/api/v1` prefix — also the base for permalinks. */
  readonly baseUrl: string;
  readonly #token: string;
  readonly #fetch: FetchLike;
  readonly #userAgent: string;

  constructor(options: DexClientOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.#token = options.token;
    this.#fetch = options.fetch ?? ((input, init) => fetch(input, init));
    this.#userAgent = options.userAgent ?? "dex-cli";
  }

  // ---- identity & tenancy -------------------------------------------------

  me(): Promise<MeResponse> {
    return this.#request<MeResponse>("GET", "/me");
  }

  async listWorkspaces(): Promise<WorkspaceSummary[]> {
    const res = await this.#request<{ workspaces: WorkspaceSummary[] }>("GET", "/workspaces");
    return res.workspaces ?? [];
  }

  async listProjects(workspaceSlug: string): Promise<ProjectSummary[]> {
    const res = await this.#request<{ projects: ProjectSummary[] }>(
      "GET",
      `/workspaces/${encodeURIComponent(workspaceSlug)}/projects`,
    );
    return res.projects ?? [];
  }

  // ---- decisions ----------------------------------------------------------

  /**
   * Creates a decision. Throws `DexDuplicateError` on the 409 dedupe answer unless
   * `force` is set (which skips the check server-side).
   */
  async createDecision(
    input: CreateDecisionInput,
    options: MutationOptions & { force?: boolean } = {},
  ): Promise<CreatedDecision> {
    const res = await this.#request<{ decision: CreatedDecision }>("POST", "/decisions", {
      body: input,
      query: options.force ? { force: "true" } : undefined,
      idempotencyKey: options.idempotencyKey,
    });
    return res.decision;
  }

  async listDecisions(params: ListDecisionsParams): Promise<DecisionListItem[]> {
    const res = await this.#request<{ decisions: DecisionListItem[] }>("GET", "/decisions", {
      query: {
        workspace: params.workspace,
        project: params.project,
        status: params.status,
        type: params.type,
        q: params.q,
        limit: params.limit,
      },
    });
    return res.decisions ?? [];
  }

  /** `ref` is either `DEC-42` or a decision uuid. */
  async getDecision(ref: string, workspaceSlug?: string): Promise<DecisionDetail> {
    const res = await this.#request<DecisionDetail>(
      "GET",
      `/decisions/${encodeURIComponent(ref)}`,
      { query: { workspace: workspaceSlug } },
    );
    return {
      decision: res.decision,
      events: res.events ?? [],
      evidence: res.evidence ?? [],
      relations: res.relations ?? [],
    };
  }

  async appendEvent(
    decisionId: string,
    input: AppendEventInput,
    options: MutationOptions = {},
  ): Promise<CreatedEvent> {
    const res = await this.#request<{ event: CreatedEvent }>(
      "POST",
      `/decisions/${encodeURIComponent(decisionId)}/events`,
      { body: input, idempotencyKey: options.idempotencyKey },
    );
    return res.event;
  }

  async addEvidence(
    decisionId: string,
    input: AddEvidenceInput,
    options: MutationOptions = {},
  ): Promise<CreatedEvidence> {
    const res = await this.#request<{ evidence: CreatedEvidence }>(
      "POST",
      `/decisions/${encodeURIComponent(decisionId)}/evidence`,
      { body: input, idempotencyKey: options.idempotencyKey },
    );
    return res.evidence;
  }

  /** Set or correct the unit of work of a decision (`DEC-42` or a uuid). */
  setWorkUnit(
    decisionId: string,
    input: SetWorkUnitInput,
    workspaceSlug?: string,
  ): Promise<SetWorkUnitResult> {
    return this.#request<SetWorkUnitResult>(
      "PUT",
      `/decisions/${encodeURIComponent(decisionId)}/work-unit`,
      { body: input, query: { workspace: workspaceSlug } },
    );
  }

  supersede(
    decisionId: string,
    input: SupersedeInput,
    options: MutationOptions = {},
  ): Promise<SupersedeResult> {
    return this.#request<SupersedeResult>(
      "POST",
      `/decisions/${encodeURIComponent(decisionId)}/supersede`,
      { body: input, idempotencyKey: options.idempotencyKey },
    );
  }

  // ---- search, health & export ---------------------------------------------

  /**
   * The health report of a workspace, optionally narrowed to one project. Every section
   * is filled in: a leaner response must not turn into `undefined.length` at the caller.
   */
  async health(workspaceSlug: string, projectSlug?: string): Promise<HealthReport> {
    const res = await this.#request<Partial<HealthReport>>("GET", "/health", {
      query: { workspace: workspaceSlug, project: projectSlug },
    });
    return {
      overdue: res.overdue ?? [],
      challenged: res.challenged ?? [],
      consequences: res.consequences ?? [],
      noEvidence: res.noEvidence ?? [],
      conflicts: res.conflicts ?? [],
      staleAgreements: res.staleAgreements ?? [],
    };
  }

  async search(workspaceSlug: string, q: string): Promise<SearchResult[]> {
    const res = await this.#request<{ results: SearchResult[] }>("GET", "/search", {
      query: { workspace: workspaceSlug, q },
    });
    return res.results ?? [];
  }

  /** Returns the raw export payload (JSONL or markdown), not parsed. */
  exportWorkspace(workspaceSlug: string, format: ExportFormat = "jsonl"): Promise<string> {
    return this.#request<string>("GET", "/export", {
      query: { workspace: workspaceSlug, format },
      accept: "text",
    });
  }

  // ---- transport ----------------------------------------------------------

  url(path: string, query?: Record<string, QueryValue>): string {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query ?? {})) {
      if (value === undefined || value === null || value === "") continue;
      search.set(key, String(value));
    }
    const qs = search.toString();
    return `${this.baseUrl}${API_PREFIX}${path}${qs ? `?${qs}` : ""}`;
  }

  async #request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = this.url(path, options.query);
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.#token}`,
      accept: options.accept === "text" ? "text/plain, application/json" : "application/json",
      "user-agent": this.#userAgent,
    };
    if (options.body !== undefined) headers["content-type"] = "application/json";
    if (options.idempotencyKey) headers["idempotency-key"] = options.idempotencyKey;

    let response: Response;
    try {
      response = await this.#fetch(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch (cause) {
      throw new DexNetworkError(
        `cannot reach the dex API at ${this.baseUrl} (${describeCause(cause)})`,
        url,
        { cause },
      );
    }

    let text: string;
    try {
      text = await response.text();
    } catch (cause) {
      throw new DexNetworkError(`the response from ${url} was interrupted`, url, { cause });
    }

    if (!response.ok) throw toApiError(response.status, text);
    if (options.accept === "text") return text as T;
    if (text.trim() === "") return undefined as T;

    try {
      return JSON.parse(text) as T;
    } catch {
      throw new DexApiError({
        code: "invalid_response",
        message: `the API returned a non-JSON body (HTTP ${response.status})`,
        status: response.status,
        body: text,
      });
    }
  }
}

function describeCause(cause: unknown): string {
  if (cause instanceof Error) return cause.message;
  return String(cause);
}

function defaultCodeForStatus(status: number): string {
  if (status === 401) return "invalid_token";
  if (status === 403) return "forbidden";
  if (status === 404) return "not_found";
  if (status === 429) return "rate_limited";
  return `http_${status}`;
}

function extractErrorPayload(body: unknown): ApiErrorPayload | null {
  if (typeof body !== "object" || body === null) return null;
  const error = (body as { error?: unknown }).error;
  if (typeof error !== "object" || error === null) return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== "string") return null;
  return { code, message: typeof message === "string" ? message : code };
}

function extractDuplicate(body: unknown): DuplicateInfo | null {
  if (typeof body !== "object" || body === null) return null;
  const duplicate = (body as { duplicate?: unknown }).duplicate;
  if (typeof duplicate !== "object" || duplicate === null) return null;
  const { ref, id, title, url } = duplicate as Record<string, unknown>;
  if (typeof ref !== "string") return null;
  return {
    ref,
    id: typeof id === "string" ? id : "",
    title: typeof title === "string" ? title : "",
    url: typeof url === "string" ? url : "",
  };
}

function toApiError(status: number, text: string): DexApiError {
  let body: unknown;
  try {
    body = text.trim() === "" ? undefined : JSON.parse(text);
  } catch {
    body = text;
  }
  const payload = extractErrorPayload(body);
  const code = payload?.code ?? defaultCodeForStatus(status);
  const message = payload?.message ?? (text.trim().slice(0, 300) || `HTTP ${status}`);

  if (code === "duplicate_suspected") {
    return new DexDuplicateError({ message, status, body, duplicate: extractDuplicate(body) });
  }
  return new DexApiError({ code, message, status, body });
}
