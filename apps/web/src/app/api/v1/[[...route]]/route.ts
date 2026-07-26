import { handle } from "hono/vercel";
import { api } from "@/lib/api/app";

// Node runtime: the PAT bridge signs a JWT with node:crypto/jose and reads the service
// role key. Never Edge here.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = handle(api);
export const POST = handle(api);
