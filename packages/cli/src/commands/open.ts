import { type FlagDefs, flagBool, flagString } from "../args";
import type { Ctx } from "../ctx";
import { CliError, EXIT, usageError } from "../errors";
import { COMMON_FLAGS, CONTEXT_FLAGS, parseCommandArgs } from "../flags";
import { emitHelp } from "../help";
import { emitJsonOk } from "../output";
import { resolvePermalink } from "./id";

export const OPEN_FLAGS = {
  ...COMMON_FLAGS,
  ...CONTEXT_FLAGS,
} as const satisfies FlagDefs;

function browserCommand(url: string): string[] {
  if (process.platform === "darwin") return ["open", url];
  if (process.platform === "win32") return ["cmd", "/c", "start", "", url];
  return ["xdg-open", url];
}

export async function runOpen(ctx: Ctx): Promise<number> {
  const { positionals, values } = parseCommandArgs(ctx, OPEN_FLAGS);
  if (flagBool(values, "help")) return emitHelp(ctx, "open");

  const target = positionals[0];
  if (!target) throw usageError("missing decision ref — dex open DEC-42");

  const { url, refLabel } = await resolvePermalink(ctx, target, {
    workspace: flagString(values, "workspace"),
    project: flagString(values, "project"),
  });

  const command = browserCommand(url);
  try {
    const child = Bun.spawn(command, { stdout: "ignore", stderr: "ignore" });
    const code = await child.exited;
    if (code !== 0) {
      throw new CliError(
        `\`${command[0]}\` exited with ${code} — open ${url} manually`,
        "open_failed",
      );
    }
  } catch (error) {
    if (error instanceof CliError) throw error;
    throw new CliError(
      `cannot launch a browser (${(error as Error).message}) — open ${url} manually`,
      "open_failed",
    );
  }

  if (ctx.json) emitJsonOk(ctx, { ref: refLabel, url, opened: true });
  else ctx.out(`Opened ${refLabel} — ${url}`);
  return EXIT.OK;
}
