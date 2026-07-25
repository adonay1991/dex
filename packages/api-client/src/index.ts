// Typed client for /api/v1 (consumed by @dex/cli). F1 implements the endpoints;
// F0 pins the auth header contract so CLI and server cannot drift.

import { tokenKindOf } from "@dex/core";

export interface DexClientOptions {
  /** e.g. https://dex.example.app */
  baseUrl: string;
  /** dexp_… (human) or dexw_… (agent, capture scope). */
  token: string;
}

export class DexClient {
  readonly baseUrl: string;
  readonly #token: string;

  constructor(options: DexClientOptions) {
    if (tokenKindOf(options.token) === null) {
      throw new Error("token must start with dexp_ or dexw_");
    }
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.#token = options.token;
  }

  headers(): Record<string, string> {
    return {
      authorization: `Bearer ${this.#token}`,
      "content-type": "application/json",
    };
  }
}
