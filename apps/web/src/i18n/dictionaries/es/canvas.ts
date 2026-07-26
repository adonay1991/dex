import type { canvas as En } from "../en/canvas";

// Las cuatro palabras de las relaciones viven en `record.relationLabels`, no aquí: son el
// vocabulario del contrato y el lienzo las lee de allí para no poder contradecir al registro.

export const canvas: typeof En = {
  title: "Lienzo",
  intro: "Cómo se señalan entre sí los registros de este archivo.",
  backToTimeline: "Volver a la línea de tiempo",
  openTimeline: "Abrir la línea de tiempo",

  counts: {
    records: (count) => (count === 1 ? "1 registro" : `${count} registros`),
    relations: (count) => (count === 1 ? "1 relación" : `${count} relaciones`),
    // El inglés no concuerda en número; el castellano sí, así que aquí la clave sí ramifica.
    hiddenUnlinked: (count) =>
      count === 1 ? "1 oculto sin enlazar" : `${count} ocultos sin enlazar`,
    decisionCap: (limit) => `se muestran las ${limit} decisiones más recientes`,
    relationCap: (limit) => `se muestran las ${limit} primeras relaciones`,
  },

  empty: {
    nothingLogged: "Todavía no hay nada registrado en este espacio.",
    nothingLoggedBody:
      "El lienzo dibuja lo que los registros dicen unos de otros. Registra antes una decisión.",
    noRelations: "Todavía no se ha registrado ninguna relación.",
    noRelationsBody:
      "Una relación se registra desde una decisión: abre un registro y usa la columna de Relaciones para declarar que reemplaza a otra, que depende de ella, que entra en conflicto con ella o que la restituye.",
    noMatch: "No hay nada sobre la mesa con estos filtros.",
    clearFilters: "Quitar los filtros",
  },

  noRelationsInScope:
    "Estos registros no guardan ninguna relación entre sí dentro de este alcance.",
  noRelationsToDraw: "No hay relaciones que dibujar entre estos registros.",

  toolbar: {
    label: "Filtros del lienzo",
    project: "Proyecto",
    kind: "Tipo",
    show: "Mostrar",
    focus: "Foco",
    all: "todos",
    onlyWhatStands: "solo lo que sigue en pie",
    includeUnlinked: "incluir los sin enlazar",
    centredOn: "centrado en",
    showing: ", mostrando",
    depth: {
      1: "1 salto",
      2: "2 saltos",
      all: "toda la cadena",
    },
    clearFocus: "Quitar el foco",
    missing: (ref) => `${ref} no está sobre la mesa: o no existe, o queda fuera de lo cargado.`,
    clear: "Quitar",
  },

  legend: {
    key: "Leyenda",
    order: "El registro reemplazado se coloca encima del que lo reemplazó.",
    pointer: "Haz clic en una ficha para leerla; doble clic para abrir el registro.",
  },

  node: {
    links: (count) => (count === 1 ? "1 enlace" : `${count} enlaces`),
  },

  panel: {
    label: (ref) => `Resumen de ${ref}`,
    close: "Cerrar el resumen",
    project: "Proyecto",
    last: "Último",
    linked: "Enlaces",
    focus: "Enfocar",
    clearFocus: "Quitar el foco",
  },

  overview: "Vista general del lienzo",

  list: {
    label: "Las relaciones en palabras",
    title: "Las relaciones, en palabras",
  },
};
