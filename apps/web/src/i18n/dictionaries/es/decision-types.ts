import type { decisionTypes as En } from "../en/decision-types";

// "Apaño" y no "Solución temporal": un workaround en este archivo es exactamente eso, algo
// que se hizo para salir del paso y que lleva fecha de revisión encima.

export const decisionTypes: typeof En = {
  architecture: "Arquitectura",
  product: "Producto",
  agreement: "Acuerdo",
  workaround: "Apaño",
  process: "Proceso",
  other: "Otra",
};
