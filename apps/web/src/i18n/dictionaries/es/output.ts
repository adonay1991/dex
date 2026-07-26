import type { output as En } from "../en/output";

// Castellano de boletín administrativo: esto se pega en un chat y se lee de un vistazo,
// así que la etiqueta nombra el estado del expediente, no la acción del panel. Por eso
// "En firme" (igual que en `status`) y no "Decididas", y "apaño" para `workaround`: es
// como se llama en castellano a un arreglo que funciona pero no es el definitivo, que es
// justo lo que obliga a llevar fecha de revisión.

export const output: typeof En = {
  digest: {
    title: (workspace: string) => `Boletín de Dex — ${workspace}`,
    overdue: "⌛ Apaños con la revisión vencida",
    overdueDue: (date: string) => `la revisión vencía el ${date}`,
    challenged: "⚠ En cuestión, sin resolver",
    drafts: "Borradores pendientes de depurar",
    decidedThisWeek: "En firme esta semana",
    consequences: "▣ Consecuencias observadas esta semana",
    allClear:
      "Todo en orden: ninguna revisión vencida, ninguna decisión en cuestión y ningún borrador pendiente.",
  },

  healthSummary: {
    title: "Estado de las decisiones",
    overdue: "⌛ Apaños con la revisión vencida",
    overdueDue: (date: string) => `vencía el ${date}`,
    challenged: "⚠ En cuestión, sin resolver",
    challengedAge: (days: number) => `abierta desde hace ${days} d`,
    consequences: "▣ Consecuencias observadas (90 d)",
    noEvidence: "∅ En firme, sin pruebas",
    staleAgreements: "◷ Acuerdos sin revalidar (6 m+)",
    conflicts: "⇄ Conflictos sin resolver",
    allClear: "Todo en orden.",
  },
};
