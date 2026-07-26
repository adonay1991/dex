import type { Dictionary } from "../en";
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

export const es: Dictionary = {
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
