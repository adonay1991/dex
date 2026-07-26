import { canvas } from "./canvas";
import { common } from "./common";
import { decisionTypes } from "./decision-types";
import { errors } from "./errors";
import { health } from "./health";
import { output } from "./output";
import { record } from "./record";
import { settings } from "./settings";
import { shell } from "./shell";
import { status } from "./status";
import { timeline } from "./timeline";

// One namespace per surface, each in its own file. The split is not tidiness: it is what
// lets several people (or several agents) translate different screens at once without
// meeting in the same file — and it makes an orphaned string easy to spot, because the
// namespace names the place it appears.
//
// English is the reference. `es` is typed against this shape, so a missing translation is
// a type error rather than a blank on screen.

export const en = {
  common,
  status,
  decisionTypes,
  errors,
  shell,
  timeline,
  record,
  health,
  canvas,
  settings,
  output,
};

export type Dictionary = typeof en;
