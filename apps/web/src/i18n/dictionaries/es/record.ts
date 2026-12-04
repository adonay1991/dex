import type { record as En } from "../en/record";

// La ficha se lee como un expediente: lo que se decidió arriba, el porqué debajo, y el hilo
// de lo que fue pasando después. Por eso "consta" y no "hay", "registrar" y no "guardar", y
// las correcciones se "añaden" — nada se reescribe.
//
// Los eventos, las relaciones y las clases de prueba están en minúscula y con la misma
// redacción que el registro compartido (settings.sharedRecord) y el lienzo: es el mismo
// hecho leído en otra pantalla, y no puede llamarse de dos maneras.

export const record: typeof En = {
  timeline: "Cronología",

  statementMissing: "Todavía no consta lo que se decidió — de momento solo está en el título.",
  contextHeading: "Por qué — el contexto de entonces",

  draftGate: {
    hint: "Escrita a lápiz. No entra en el expediente hasta que alguien lo decida.",
  },

  fields: {
    decided: "Decidida el",
    reviewBy: "Revisar antes de",
    capturedVia: "Registrada desde",
    tags: "Etiquetas",
    workUnit: "Unidad de trabajo",
    unverified: "sin comprobar",
    empty: "—",
  },

  lineage: {
    mergedInto: "Fusionada en",
    supersededBy: "Reemplazada por",
    thenCurrent: "; la decisión vigente es",
    viewCurrent: "Ver la vigente →",
    deadEndLead: "La cadena termina en",
    deadEndTail: (status: string) => `, que está ${status} — no hay ninguna decisión vigente.`,
    // "nada ocupa su lugar" y no "nada la reemplaza": con el estado "reemplazada" delante,
    // repetir el verbo deja la frase dando vueltas sobre sí misma.
    noSuccessor: (status: string) => `Esta decisión está ${status}; nada ocupa su lugar.`,
  },

  thread: {
    aria: "Hilo de la decisión",
    heading: (count: number) =>
      `Hilo — ${count} ${count === 1 ? "entrada" : "entradas"}, de la más antigua a la más reciente`,
    empty: "No se ha añadido nada desde que se abrió.",
    recordedOn: (date: string) => `registrada el ${date}`,
    retracted: "retractada",
  },

  composer: {
    heading: "Registrar lo que ha pasado",
    entryType: "Tipo de entrada",
    occurredAt: "Cuándo pasó (opcional)",
    reviewBy: "Nueva fecha de revisión",
    body: "Qué ha pasado",
    bodyPlaceholder: "Añade al registro…",
    links: "Pruebas fijadas a esta entrada (una por línea)",
    pending: "Registrando…",
    submit: "Registrar la entrada",
  },

  editor: {
    summary: "Corregir el registro",
    title: "Título",
    statement: "Qué se decidió",
    context: "Por qué (el contexto de entonces)",
    kind: "Tipo",
    reviewBy: "Revisar antes de",
    tags: "Etiquetas (separadas por comas)",
    workUnit: "Unidad de trabajo: work item de ADO o slug",
    note: "Las correcciones se añaden como una aclaración; la redacción anterior se queda en el hilo.",
    pending: "Registrando…",
    submit: "Registrar la corrección",
  },

  evidence: {
    heading: (count: number) => `Pruebas (${count})`,
    empty: "Todavía no hay pruebas — una decisión sin pruebas es de oídas.",
    untitled: "prueba",
    placeholder: "PR, SHA, AB#, URL, meeting:AAAA-MM-DD o un extracto",
    submit: "Archivar la prueba",
    submitting: "Archivando…",
  },

  relations: {
    heading: (count: number) => `Relaciones (${count})`,
    empty: "Nada más apunta aquí.",
    hidden: "(no visible para ti)",
    typeLabel: "Relación",
    dependsOn: "depende de",
    conflictsWith: "entra en conflicto con",
    reinstates: "restituye",
    targetLabel: "Decisión",
    notePlaceholder: "Nota (opcional)",
    submit: "Enlazar la decisión",
    submitting: "Enlazando…",
  },

  participants: {
    heading: (count: number) => `Participantes (${count})`,
    empty: "Todavía no consta nadie.",
    external: "parte externa",
  },

  // `heading` se cita literalmente en el estado vacío de settings.shareLinks («Crea uno
  // desde el panel "Compartir fuera"»): si cambia aquí, cambia allí el mismo día.
  share: {
    heading: "Compartir fuera",
    copy: "Copiar el enlace compartido",
    shownOnce:
      "Se muestra una sola vez. Es de solo lectura, caduca por su cuenta y se puede revocar desde Ajustes → Enlaces compartidos.",
    lifetime: "Duración del enlace",
    days: (count: number) => `${count} días`,
    issuing: "Emitiendo…",
    issue: "Emitir enlace",
  },

  // "Reemplazada" y no "sustituida": es la misma palabra que la relación (relationLabels
  // .outgoing.supersedes), y quien cierra el registro aquí lee luego esa relación en el
  // encabezado. Concuerda en femenino porque lo que se reemplaza es la decisión.
  supersede: {
    summary: "Cerrar este registro como reemplazado",
    successor: "Sucesora ya existente",
    or: "o",
    newTitle: "Título de la nueva decisión",
    newTitlePlaceholder: "Restaurar la idempotencia dentro de la misma campaña",
    note: "Nota (opcional)",
    view: "ver",
    pending: "Sellando…",
    submit: "Marcar como reemplazada",
  },

  // Lo que contestan las mutaciones. El verbo es "registrar", como en el compositor y en el
  // editor, para que la confirmación remate la frase del botón que se acaba de pulsar:
  // "Registrar la entrada" → "Entrada registrada". Por eso `headerSaved` no dice
  // "Encabezado guardado" — quien pulsa lee "Registrar la corrección".
  //
  // Los errores van en minúscula: se leen pegados al campo, no como frase suelta.
  actions: {
    errors: {
      workspaceMissing: "falta el espacio de trabajo",
      decisionMissing: "falta la decisión",
      decisionNotFound: "no se encuentra la decisión",
      workspaceNotFound: "no se encuentra el espacio de trabajo",
      pickProject: "elige un proyecto",
      projectNotFound: (slug: string) => `no se encuentra el proyecto "${slug}"`,
      workUnitInvalid: (kind: "azure_devops" | "slug"): string =>
        kind === "azure_devops"
          ? "este proyecto ata las decisiones a work items de Azure DevOps: escribe el número (284996 o AB#284996)"
          : "este proyecto ata las decisiones al slug del trabajo, en kebab-case (login-rate-limit)",
      workUnitNeededToAccept:
        "una decisión en firme necesita su unidad de trabajo: indícala, o déjala como borrador",
      workUnitCannotBeCleared:
        "esta decisión está en firme con una unidad de trabajo: puedes corregirla, pero no dejarla vacía",
      successorNeedsWorkUnit:
        "esta decisión no tiene unidad de trabajo que heredar para su sucesora: indícala primero",
      workUnitRequired: (kind: "azure_devops" | "slug"): string =>
        kind === "azure_devops"
          ? "para archivarla en firme, indica el work item de Azure DevOps al que pertenece, o guárdala como borrador"
          : "para archivarla en firme, indica el slug del trabajo del que sale, o guárdala como borrador",
      schema: {
        "title must be at least 3 characters": "el título necesita al menos 3 caracteres",
        "a workaround requires reviewBy (temporary debt must have a review date)":
          "un apaño necesita fecha de revisión: la deuda temporal sin fecha es permanente",
        "this kind of entry needs something written in it":
          "esta clase de entrada necesita algo escrito: una nota en blanco no registra nada",
        "a retraction must target a concrete event (retractsEventId)":
          "una retractación tiene que nombrar la entrada que retira",
        "extending a review requires the new reviewBy date":
          "prorrogar una revisión necesita la fecha nueva",
      } as Record<string, string>,
      invalidInput: "datos no válidos",
      memberAccess: "necesitas ser miembro de este espacio de trabajo",
      createdByMigration:
        "la migración del dominio deja created_by sin valor por defecto — todavía no se pueden escribir pruebas, relaciones ni partes externas desde el cliente",
      signIn: {
        create: "inicia sesión para registrar decisiones",
        append: "inicia sesión para añadir entradas",
        evidence: "inicia sesión para adjuntar pruebas",
        edit: "inicia sesión para corregir esta decisión",
        relate: "inicia sesión para relacionar decisiones",
        supersede: "inicia sesión para reemplazar decisiones",
      },
      evidenceMissing: "pega una referencia o un extracto",
      // Las tres relaciones, con la misma redacción que relationLabels.outgoing.
      relationType: "elige depende de, entra en conflicto con o restituye",
      relationTarget: "el destino tiene que ser una referencia como DEC-141",
      notInWorkspace: (ref: string) => `${ref} no está en este espacio de trabajo`,
      selfRelation: "una decisión no puede relacionarse consigo misma",
      relationExists: "esa relación ya existe",
      supersedeTarget: "da una referencia existente (DEC-141) o un título para la nueva decisión",
      successorRef: "la referencia de la sucesora tiene que parecerse a DEC-141",
      selfSupersede: "una decisión no puede reemplazarse a sí misma",
      noSuccessor: "no se ha resuelto ninguna sucesora",
      createDecision: "no se ha podido crear la decisión",
      extendReview: "no se ha podido ampliar la fecha de revisión",
      appendEvent: "no se ha podido añadir la entrada",
      attachEvidence: "no se ha podido adjuntar la prueba",
      saveHeader: "no se ha podido guardar la corrección",
      addRelation: "no se ha podido añadir la relación",
      createSuccessor: "no se ha podido crear la sucesora",
      successorLeftDraft: "la sucesora se ha quedado en borrador",
      supersede: "no se ha podido reemplazar la decisión",
    },

    warnings: {
      initialEvent: "no se ha registrado la entrada inicial",
      evidence: "no se han adjuntado las pruebas",
      participants: "no se han registrado los participantes",
      clarification: "no se ha registrado la aclaración",
    },

    done: {
      eventAdded: "Entrada registrada.",
      evidenceAttached: "Prueba adjuntada.",
      headerSaved: "Corrección registrada.",
      relatedTo: (ref: string) => `Relacionada con ${ref}.`,
      supersededBy: (ref: string) => `Reemplazada por ${ref}.`,
    },
  },

  lastActivity: (age: string) => `Última actividad ${age}`,

  events: {
    proposed: "propuesta",
    decided: "decidida",
    clarified: "aclarada",
    noted: "anotada",
    implemented: "implementada",
    consequence_observed: "consecuencia observada",
    challenged: "cuestionada",
    reaffirmed: "reafirmada",
    superseded: "reemplazada",
    reverted: "revertida",
    retracted: "retractada",
    review_extended: "revisión ampliada",
    review_due: "revisión vencida",
  },

  relationLabels: {
    outgoing: {
      supersedes: "reemplaza a",
      depends_on: "depende de",
      conflicts_with: "entra en conflicto con",
      reinstates: "restituye",
    },
    incoming: {
      supersedes: "reemplazada por",
      depends_on: "requerida por",
      conflicts_with: "entra en conflicto con",
      reinstates: "restituida por",
    },
  },

  evidenceKinds: {
    commit: "commit",
    pull_request: "pull request",
    work_item: "work item",
    chat_excerpt: "extracto de chat",
    meeting: "reunión",
    url: "url",
    document: "documento",
  },

  roles: {
    decider: "decisor",
    consulted: "consultado",
    informed: "informado",
    affected: "afectado",
  },

  channels: {
    cli: "cli",
    dashboard: "panel",
    extraction: "extracción",
    api: "api",
  },
};
