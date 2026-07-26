import type { ExportFormat } from "@dex/api-client";
import { type FlagDefs, flagBool, flagString } from "../args";
import { openSession, resolveWorkspaceContext } from "../client";
import type { Ctx } from "../ctx";
import { CliError, EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk } from "../output";

export const EXPORT_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
  format: { type: "string" },
  output: { type: "string", alias: "o" },
} as const satisfies FlagDefs;

function requireFormat(value: string | undefined): ExportFormat {
  if (value === undefined) return "jsonl";
  const candidate = value.trim().toLowerCase();
  if (candidate === "jsonl" || candidate === "markdown") return candidate;
  throw usageError(`--format expects jsonl or markdown, got "${value}"`);
}

export async function runExport(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, EXPORT_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "export");
  if (positionals.length > 0) {
    throw usageError("`dex export` takes no arguments (use --workspace to pick the tenant)");
  }

  const format = requireFormat(flagString(values, "format"));
  const outputPath = flagString(values, "output");

  const { client, config } = await openSession(ctx);
  const context = await resolveWorkspaceContext(ctx, config, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const payload = await client.exportWorkspace(context.workspace, format);

  if (outputPath) {
    try {
      await Bun.write(outputPath, payload);
    } catch (error) {
      throw new CliError(`cannot write ${outputPath}: ${(error as Error).message}`, "write_failed");
    }
    if (ctx.json) {
      emitJsonOk(ctx, {
        workspace: context.workspace,
        format,
        file: outputPath,
        bytes: payload.length,
      });
    } else {
      ctx.out(`Exported ${context.workspace} (${format}) to ${outputPath}`);
    }
    return EXIT.OK;
  }

  if (ctx.json) {
    emitJsonOk(ctx, { workspace: context.workspace, format, content: payload });
    return EXIT.OK;
  }
  ctx.out(payload.replace(/\n$/, ""));
  return EXIT.OK;
}
