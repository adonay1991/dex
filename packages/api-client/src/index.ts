// Typed client for /api/v1 (consumed by @dex/cli). Zero dependencies beyond @dex/core:
// the auth header contract, the error taxonomy and the wire types live here so CLI and
// server cannot drift.

export * from "./client";
export * from "./errors";
export * from "./types";
