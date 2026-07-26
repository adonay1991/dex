// Control styling for every form in the app. There is one visual system (components/ui.tsx);
// these names are the aliases the forms were written against, kept so a control cannot drift
// away from the archive palette by being styled locally.

import {
  buttonClass,
  fieldClass,
  fieldLabelClass,
  primaryButtonClass as inkButton,
} from "@/components/ui";

export const inputClass = fieldClass;

export const labelClass = fieldLabelClass;

export const primaryButtonClass = inkButton;

export const secondaryButtonClass = buttonClass;

/** A closed drawer in the archive: reads as a marginal note until you open it. */
export const summaryClass =
  "margin-note cursor-pointer select-none text-ink-soft transition-colors hover:text-stamp";
