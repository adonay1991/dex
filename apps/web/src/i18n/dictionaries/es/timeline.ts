import type { timeline as En } from "../en/timeline";

// La cronología del proyecto se lee como un libro de registro: la fecha en el margen, el
// asiento debajo. De ahí el vocabulario: se "registra", no se "guarda"; hay "entradas", no
// "elementos"; y lo que consta, consta — "Todavía no consta nada" y no "Sin resultados".

export const timeline: typeof En = {
  header: {
    onTheRecord: (count: number) =>
      `${count} ${count === 1 ? "decisión" : "decisiones"} en el registro`,
    drafts: (count: number) => `${count} en borrador`,
    shown: (count: number) => `${count} a la vista`,
  },

  filters: {
    aria: "Filtrar el registro",
    status: "Estado",
    kind: "Tipo",
    all: "Todas",
    find: "Localizar",
    searchPlaceholder: "Buscar en los títulos…",
    search: "Buscar",
    clear: "Quitar",
  },

  bands: {
    today: "Hoy",
    week: "Esta semana",
    earlier: "Antes",
  },

  empty: {
    filteredTitle: "Ninguna entrada coincide con este filtro.",
    filteredHint: "Amplía el filtro o busca en todo el espacio de trabajo con ⌘K.",
    filteredAction: "Quitar los filtros",
    title: "Todavía no consta nada en el registro.",
    hint: "Con un título basta para abrir una entrada — el porqué, las pruebas y lo que pasó después se van añadiendo según llegan.",
    action: "Registrar la primera decisión",
  },

  pulse: {
    opened: (age: string) => `Abierta ${age}`,
    entryCount: (count: number) => `${count} ${count === 1 ? "entrada" : "entradas"}`,
  },

  age: {
    unknown: "—",
    scheduled: "programada",
    justNow: "ahora mismo",
    minutes: (count: number) => `hace ${count} min`,
    hours: (count: number) => `hace ${count} h`,
    days: (count: number) => `hace ${count} d`,
    weeks: (count: number) => `hace ${count} sem`,
  },

  actor: {
    system: "sistema",
    agent: "agente",
    unknown: "sin identificar",
  },
};
