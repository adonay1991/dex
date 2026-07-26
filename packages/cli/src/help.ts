import type { Ctx } from "./ctx";
import { EXIT, type ExitCode } from "./errors";
import { messages as enMessages, type Messages } from "./i18n/en";
import { emitJsonOk } from "./output";

// The help text is the CLI's manual, so it lives with the rest of the words, in i18n/.
// English stays the reference: the topic list is derived from it, so a language can never
// silently offer — or lose — a topic the other one does not have.

export const HELP_TOPICS = Object.keys(enMessages.help.topics);

type HelpTopic = keyof Messages["help"]["topics"];

function isHelpTopic(name: string): name is HelpTopic {
  return Object.hasOwn(enMessages.help.topics, name);
}

export function commandHelp(t: Messages, name: string): string | null {
  return isHelpTopic(name) ? t.help.topics[name] : null;
}

/** `--help` answers in the envelope too, so `--json` output is always parseable. */
export function emitHelp(ctx: Ctx, topic?: string): ExitCode {
  const text = (topic ? commandHelp(ctx.t, topic) : null) ?? ctx.t.help.general;
  if (ctx.json) emitJsonOk(ctx, { help: text });
  else ctx.out(text);
  return EXIT.OK;
}
