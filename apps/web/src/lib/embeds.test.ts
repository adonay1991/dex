import { describe, expect, test } from "bun:test";
import { EMBEDS } from "./embeds";

/**
 * Runs every embed the app depends on against the real PostgREST. A composite foreign key
 * embedded by column name answers PGRST200, and the app's `data ?? []` turns that into an
 * empty section with no error — the failure mode that kept Health blank from day one.
 *
 * Needs the local stack (`bun run db:start`). Skipped when it is not reachable, so the
 * unit suite still runs on a laptop with Docker off. Whoever runs this file with a
 * database in reach says so with DEX_REQUIRE_DB=1, and then skipping is a failure —
 * `bun run test:embeds` and the `db` job of the CI both set it.
 */

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.SUPABASE_SERVICE_ROLE_KEY ?? readLocalKey();

function readLocalKey(): string {
  try {
    const env = require("node:fs").readFileSync(
      new URL("../../.env.local", import.meta.url).pathname,
      "utf8",
    ) as string;
    return /^SUPABASE_SERVICE_ROLE_KEY=(.+)$/m.exec(env)?.[1]?.trim() ?? "";
  } catch {
    return "";
  }
}

/**
 * Three attempts before giving up. One 1.5s probe was enough to skip the whole suite when
 * the local stack was merely busy — the run still said "pass", just five tests lighter,
 * which is the same silent degradation this file exists to catch.
 */
async function reachable(): Promise<boolean> {
  if (!key) return false;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const res = await fetch(`${url}/rest/v1/`, {
        headers: { apikey: key },
        signal: AbortSignal.timeout(4000),
      });
      if (res.ok) return true;
    } catch {
      // Busy or starting: fall through to the next attempt.
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

const up = await reachable();

if (!up) {
  // A laptop with Docker off may skip these; a run that promised a database never may,
  // because an unreachable stack there means the guard is not running — and a guard that
  // quietly stops running is worse than no guard, because the suite still reads green.
  //
  // The promise is DEX_REQUIRE_DB, not CI: GitHub sets CI=true in every job, including
  // the one that deliberately has no database, so keying on it demanded a stack from a
  // job that was never meant to have one. Now the job that provides the database is the
  // job that asks for the check.
  const required = Boolean(process.env.DEX_REQUIRE_DB);
  test(
    required
      ? "PostgREST embeds — DEX_REQUIRE_DB is set, so an unreachable stack is a failure"
      : "PostgREST embeds — SKIPPED, local stack unreachable (bun run db:start)",
    () => {
      expect(required).toBe(false);
    },
  );
}

describe("PostgREST embeds", () => {
  for (const embed of EMBEDS) {
    if (!up) continue;
    test(`${embed.table}: ${embed.note}`, async () => {
      const res = await fetch(
        `${url}/rest/v1/${embed.table}?select=${encodeURIComponent(embed.select)}&limit=1`,
        { headers: { apikey: key, Authorization: `Bearer ${key}` } },
      );
      const body = (await res.json()) as unknown;

      // PostgREST reports an unresolvable relationship as an object with a code, not an
      // array — and the app would swallow it as an empty list.
      if (!Array.isArray(body)) {
        const error = body as { code?: string; message?: string; hint?: string };
        throw new Error(
          `embed rejected (${error.code}): ${error.message}\n` +
            `  hint: ${error.hint ?? "—"}\n` +
            `  select: ${embed.select}\n` +
            "  composite FKs must be embedded by TABLE name, never by column (see embeds.ts)",
        );
      }
      expect(res.status).toBe(200);
    });
  }
});

test("every embed is registered in one place", () => {
  // A guard against the next one being written inline: if this number changes, the new
  // embed belongs in embeds.ts so it gets exercised too.
  expect(EMBEDS.length).toBe(6);
});
