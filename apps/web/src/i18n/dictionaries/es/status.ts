import type { status as En } from "../en/status";

// "En firme" y no "Decidida": lo que el registro afirma es que la decisión SIGUE en pie,
// que es justo lo que distingue este estado de los tres cierres.

export const status: typeof En = {
  draft: "Borrador",
  decided: "En firme",
  challenged: "En cuestión",
  superseded: "Reemplazada",
  reverted: "Revertida",
  merged: "Fusionada",
};
