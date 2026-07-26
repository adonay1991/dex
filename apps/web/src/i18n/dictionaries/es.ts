import type { Dictionary } from "./en";

// Castilian, written rather than translated: the archive's voice is an archivist's, not a
// dashboard's. `decided` is "En firme" and not "Decidida" because the record states that
// the decision stands, which is the whole point of the ink it is written in.

export const es: Dictionary = {
  common: {
    appName: "Dex",
    tagline: "Un registro de decisiones: qué se decidió, por qué y qué pasó después.",
    recordADecision: "Registrar una decisión",
    openRecord: "Abrir el registro",
    close: "Cerrar",
    cancel: "Cancelar",
    copy: "Copiar",
    copied: "Copiado",
    copyLink: "Copiar enlace",
    open: "Abrir",
    tryAgain: "Reintentar",
    language: "Idioma",
    spanish: "Español",
    english: "English",
    light: "Claro",
    dark: "Oscuro",
    settings: "Ajustes",
    signOut: "Cerrar sesión",
    onTheRecord: "en el registro",
  },
  status: {
    draft: "Borrador",
    decided: "En firme",
    challenged: "En cuestión",
    superseded: "Reemplazada",
    reverted: "Revertida",
    merged: "Fusionada",
  },
  error: {
    eyebrow: "Errata",
    title: "Eso no ha salido adelante.",
    reference: "Referencia",
  },
};
