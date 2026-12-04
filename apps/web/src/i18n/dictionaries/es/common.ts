import type { common as En } from "../en/common";

// Castellano escrito, no traducido: la voz del archivo es la de un archivero, no la de un
// panel de control. Por eso "Registrar" y no "Crear", y "en el registro" y no "guardado".

export const common: typeof En = {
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
  workUnitKind: "Las decisiones se atan a",
  workUnitKinds: {
    slug: "el slug del trabajo (sin tickets)",
    azure_devops: "work items de Azure DevOps",
  },
};
