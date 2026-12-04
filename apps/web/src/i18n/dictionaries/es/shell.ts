import type { shell as En } from "../en/shell";

// El armazón, en castellano de archivo: «Triaje» es la cola de lo que aún no está
// clasificado, y archivar una decisión es «archivarla», no «guardarla» — lo que se guarda
// se puede volver a tocar, lo que se archiva queda.

export const shell: typeof En = {
  emptyWorkspace: {
    eyebrow: "Estantes vacíos",
    title: "No hay ningún proyecto en este espacio de trabajo.",
    body: "Cada decisión se archiva en un proyecto, así que este espacio necesita uno antes de poder registrar nada.",
    cta: "Abrir un proyecto →",
  },

  nav: {
    archiveLabel: "Archivo",
    sections: "Secciones",
    triage: "Triaje",
    health: "Salud",
    canvas: "Lienzo",
    projects: "Proyectos",
    noProjects: "Ninguno todavía",
    newProject: "+ Proyecto nuevo",
    workspaces: "Espacios de trabajo",
    newWorkspace: "+ Espacio de trabajo nuevo",
  },

  palette: {
    label: "Buscar en el archivo",
    placeholder: "Busca decisiones, eventos y evidencias — «>» para comandos",
    typeToSearch: "Escribe para buscar",
    noMatches: "Sin coincidencias",
    foundVia: (via: string) => `evidencia · ${via}`,
    goToTriage: "Ir a Triaje",
    openHealth: "Abrir Salud",
    openCanvas: "Abrir el Lienzo",
    settingsTokens: "Ajustes · tokens",
    settingsMembers: "Ajustes · miembros",
    settingsShares: "Ajustes · enlaces compartidos",
    goToProject: (project: string) => `Ir a ${project}`,
  },

  quickAdd: {
    filed: "está en el registro.",
    titleLabel: "Título — el único campo obligatorio",
    titlePlaceholder: "Restaurar la idempotencia por campaña en la ingesta de leads",
    project: "Proyecto",
    noProjects: "Aún no hay proyectos",
    type: "Tipo",
    statement: "Qué se decidió",
    reviewBy: "Revisar antes de — obligatorio en un apaño",
    workUnit: "Unidad de trabajo — obligatoria para archivar en firme",
    workUnitPlaceholder: "284996 o login-rate-limit",
    filing: "Archivando…",
    fileAsDecided: "Archivar en firme",
    saveAsDraft: "Guardar como borrador",
  },

  theme: {
    switch: "Cambiar el modo de lectura",
  },

  marks: {
    overdue: {
      title: "Revisión vencida",
      since: (date: string) => `desde ${date}`,
    },
  },

  newWorkspace: {
    title: "Crea tu espacio de trabajo",
    intro: "Un espacio de trabajo guarda proyectos; cada proyecto guarda sus decisiones.",
    numberingBefore: "Las decisiones se numeran",
    numberingAfter: "en todo el espacio de trabajo.",
    workspaceName: "Nombre del espacio de trabajo",
    workspaceSlug: "Identificador del espacio de trabajo",
    firstProject: "Primer proyecto",
    projectSlug: "Identificador del proyecto",
    creating: "Creando…",
    submit: "Crear el espacio de trabajo",
    errors: {
      slugFormat: "letras minúsculas, dígitos y guiones",
      slugLength: "entre 2 y 50 caracteres",
      nameLength: "entre 1 y 100 caracteres",
      invalidInput: "datos no válidos",
      slugTaken: "ese identificador ya está ocupado",
    },
  },
};
