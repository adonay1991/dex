import type { health as En } from "../en/health";

// "Apaño" y no "solución temporal": lo que el registro anota es que algo se sostiene con
// alambre y tiene fecha de revisión. "Pruebas" para lo que respalda una decisión leída de
// corrido, "evidencia" cuando se nombra el material que consta en el expediente.

export const health: typeof En = {
  actionErrors: {
    decisionNotFound: "no se encuentra la decisión",
    workspaceNotFound: "no se encuentra el espacio de trabajo",
    revalidate: (reason: string) => `no se ha podido revalidar: ${reason}`,
    extend: (reason: string) => `no se ha podido prorrogar la revisión: ${reason}`,
    extendedButNotMoved: (reason: string) =>
      `se registró el evento de revisión pero la fecha no se movió: ${reason}`,
    promote: (reason: string) => `no se ha podido promover el borrador: ${reason}`,
    promoteBulk: (reason: string) => `no se han podido promover los borradores: ${reason}`,
    discard: (reason: string) => `no se ha podido descartar el borrador: ${reason}`,
  },

  eyebrow: (date) => `Informe · a fecha de ${date}`,
  title: (workspace) => `Salud del archivo de ${workspace}`,
  intro: "Qué está en riesgo, qué ha vencido y dónde están las pruebas.",
  copySummary: "Copiar como resumen",
  allClear: "Todo en orden: nada vencido, nada en cuestión, nada en firme sin pruebas.",

  figures: {
    overdue: "Revisión vencida",
    challenged: "En cuestión",
    consequences: "Consecuencias 90 d",
    noEvidence: "Sin evidencia",
    stale: "Acuerdos sin revalidar",
    conflicts: "Conflictos",
  },

  sections: {
    overdue: "Apaños con la revisión vencida",
    challenged: "En cuestión, a la espera de resolución",
    consequences: "Consecuencias observadas en los últimos 90 días",
    noEvidence: "En firme, sin evidencia en el expediente",
    stale: "Acuerdos sin revalidar desde hace seis meses",
    conflicts: "Conflictos sin resolver",
  },

  notes: {
    due: (date) => `vencía el ${date}`,
    open: (days) => `abierta ${days} d`,
    ago: (days) => `hace ${days} d`,
    never: "nunca",
  },

  actions: {
    revalidate: "Revalidar",
    extend: "Prorrogar 30 d",
  },

  triage: {
    eyebrow: (count) => `Sin archivar · ${count}`,
    title: "Triaje",
    intro:
      "Lo que capturan los agentes y la CLI llega aquí como borrador. Promoverlo es el gesto humano que lo pone en el registro.",
    promoteAll: (count) => `Promover los ${count}`,
    emptyBeforeFlag: "Nada en espera. Los borradores que captura un agente —o los que llevan",
    emptyAfterFlag: "— aparecen aquí.",
    via: (channel) => `vía ${channel}`,
    by: (author) => `por ${author}`,
    promote: "Poner en firme",
    discard: "Descartar",
    noWorkUnit: "Todavía sin unidad de trabajo",
    setWorkUnit: "Indicar su unidad de trabajo",
  },
};
