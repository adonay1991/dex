import { Hono } from "hono";
import { authenticate } from "./auth";
import type { ApiEnv } from "./context";
import { apiError } from "./errors";
import { decisionRoutes } from "./routes/decisions";
import { exportRoutes } from "./routes/export";
import { healthRoutes } from "./routes/health";
import { meRoutes } from "./routes/me";
import { searchRoutes } from "./routes/search";

// /api/v1 — the surface the CLI and agents talk to. Mounted from the Next route
// handler; every request is authenticated by PAT and executed with a per-request
// Supabase client bridged to a short-lived JWT (see auth.ts).

export const api = new Hono<ApiEnv>().basePath("/api/v1");

api.use("*", async (c, next) => {
  await next();
  c.header("X-API-Version", "1");
});

api.use("*", authenticate);

api.route("/", meRoutes);
api.route("/", decisionRoutes);
api.route("/", searchRoutes);
api.route("/", healthRoutes);
api.route("/", exportRoutes);

api.notFound((c) => apiError("not_found", `no such endpoint: ${c.req.method} ${c.req.path}`));

api.onError((error) => {
  // Never leak a stack to a client; the message stays in the server log.
  console.error("[api/v1]", error);
  return apiError("internal", "unexpected error");
});
