import { DECISION_TYPES, USER_APPENDABLE_EVENT_TYPES } from "@dex/core";
import { VERSION } from "../version";
import type { Messages } from "./en";

// Castellano escrito, no traducido. La terminal es el mismo archivo visto de perfil, así
// que la voz es la misma que en la aplicación: "registrar" y no "crear", "prueba" y no
// "evidencia" (un falso amigo: en castellano jurídico lo que se adjunta a un expediente
// es una prueba), "apaño" para `workaround`, "cronología" para el timeline.
//
// Los nombres de comandos y de opciones (`--review-by`, `dex ls`), las referencias DEC-n,
// los slugs y todo valor que venga de la base de datos o de la API (estado, tipo de
// decisión, tipo de evento, clase de prueba, clase de token) se quedan como están: son
// identificadores, y traducirlos convertiría la salida en una mentira.

export const messages: Messages = {
  args: {
    unknownFlag: (flag: string) => `opción desconocida: ${flag}`,
    noValueAllowed: (flag: string) => `la opción ${flag} no admite valor`,
    valueRequired: (flag: string) => `la opción ${flag} necesita un valor`,
  },

  flags: {
    expectsDate: (flag: string, value: string) =>
      `${flag} espera una fecha AAAA-MM-DD; ha recibido "${value}"`,
    notARealDate: (flag: string, value: string) => `${flag}: "${value}" no es una fecha real`,
    unknownDecisionType: (value: string) =>
      `tipo de decisión desconocido "${value}" — se esperaba uno de: ${DECISION_TYPES.join(", ")}`,
    unknownStatus: (value: string) => `--status espera draft o decided; ha recibido "${value}"`,
    unknownLang: (value: string, locales: readonly string[]) =>
      `--lang espera ${locales.join(" o ")}; ha recibido "${value}"`,
  },

  config: {
    unreadable: (path: string, reason: string) => `no se puede leer ${path}: ${reason}`,
    invalidJson: (path: string) =>
      `${path} no es JSON válido — corrígelo o vuelve a ejecutar \`dex login\``,
    unwritable: (path: string, reason: string) => `no se puede escribir ${path}: ${reason}`,
    notAuthenticated: "sin autenticar — ejecuta `dex login --token <token>` o define DEX_TOKEN",
  },

  // `reason` llega del sistema operativo (ECONNREFUSED, getaddrinfo…) y se deja tal cual:
  // es justo la cadena que uno pega en un buscador, y traducirla la volvería inútil.
  api: {
    unreachable: (baseUrl: string, reason: string) =>
      `no se ha podido contactar con la API de dex en ${baseUrl} (${reason})`,
    interrupted: (url: string) => `la respuesta de ${url} se ha interrumpido`,
    networkFailure: (detail: string) => `no se ha podido contactar con la API de dex: ${detail}`,
  },

  context: {
    noWorkspace:
      "no hay espacio de trabajo en el contexto — pasa --workspace <slug>, añade un .dex.toml " +
      'a este repositorio (workspace = "…") o fija uno por defecto con `dex use <workspace>`',
    // `dex use` no se ofrece a propósito: lo que guarda es justo el valor por defecto que
    // este error se niega a aplicar, y nombrarlo mandaría al lector al único camino que
    // no arregla nada.
    noFileInRepo: (repoRoot: string) =>
      `no hay .dex.toml en ${repoRoot} — dentro de un repositorio dex no recurre al espacio ` +
      "de trabajo por defecto: pasa --workspace <slug> [--project <slug>] para este comando, " +
      'o añade un .dex.toml en la raíz del repositorio (workspace = "…", project = "…")',
  },

  refs: {
    notADecisionRef: (input: string) =>
      `"${input}" no es una referencia de decisión (se esperaba DEC-<n> o un uuid)`,
  },

  dispatch: {
    noHelpTopic: (topic: string) => `no hay ayuda para "${topic}"`,
    unknownFlag: (flag: string) => `opción desconocida: ${flag}`,
    unknownCommand: (input: string) => `comando desconocido: ${input}`,
    unknownCommandDidYouMean: (input: string, suggestion: string) =>
      `comando desconocido: ${input} (¿querías decir \`dex ${suggestion}\`?)`,
    flagsGoAfterCommand: (command: string, flag: string) =>
      `las opciones van detrás del comando: prueba \`dex ${command} … ${flag}\``,
    flagsGoAfterCommandOrTitle:
      'las opciones van detrás del comando o del título: dex "<título>" --json',
    quoteTheTitle: 'para registrar una decisión, entrecomilla el título entero: dex "<título>"',
    usageHint: "ejecuta `dex help <comando>` para ver el uso",
  },

  // Unidades, no prosa: caben en una celda de la tabla. "min", "h" y "d" son los símbolos
  // habituales en castellano; meses y años no tienen símbolo, así que van con la palabra.
  age: {
    unknown: "-",
    now: "ahora",
    minutes: (n: number) => `${n} min`,
    hours: (n: number) => `${n} h`,
    days: (n: number) => `${n} d`,
    months: (n: number) => `${n} ${n === 1 ? "mes" : "meses"}`,
    years: (n: number) => `${n} ${n === 1 ? "año" : "años"}`,
  },

  table: {
    ref: "REF",
    status: "ESTADO",
    type: "TIPO",
    title: "TÍTULO",
    age: "EDAD",
    slug: "SLUG",
    name: "NOMBRE",
    role: "ROL",
  },

  add: {
    titleTooShort: "el título necesita al menos 3 caracteres",
    workaroundNeedsReview:
      "un apaño necesita --review-by AAAA-MM-DD (la deuda temporal se registra con fecha de revisión)",
    missingTitle: 'falta el título — dex "<título>" [opciones]',
    extraArguments: (extra: string) =>
      `sobran argumentos (${extra}) — entrecomilla el título entero`,
    duplicateFound: (ref: string, title: string) =>
      `Ya existe una decisión similar: ${ref} ${title}`,
    duplicateAdvice: (ref: string) =>
      `Usa --force para registrarla igualmente, o \`dex event ${ref} noted "<qué ha cambiado>"\``,
    duplicateAdviceShort: "Usa --force para registrarla igualmente.",
    created: (ref: string, status: string, scope: string) =>
      `Registrada ${ref} · ${status} · ${scope}`,
    workUnitTyped: (ref: string) => `unidad de trabajo: ${ref} (indicada)`,
    workUnitFromBranch: (ref: string, branch: string) =>
      `unidad de trabajo: ${ref} (deducida de la rama ${branch}; usa --unit para cambiarla)`,
    noWorkUnit: (ref: string) =>
      `sin unidad de trabajo: sigue como borrador hasta \`dex unit ${ref} <unidad>\``,
    unitVerifiedNeedsUnit:
      "--unit-verified necesita --unit: indica qué unidad de trabajo has comprobado",
  },

  ls: {
    limitNotPositive: (value: string) =>
      `--limit espera un entero positivo; ha recibido "${value}"`,
    takesNoArguments: (first: string) =>
      `\`dex ls\` no admite argumentos (¿querías decir \`dex search "${first}"\`?)`,
    empty: "Todavía no hay decisiones.",
  },

  search: {
    missingQuery: 'falta la consulta — dex search "<consulta>"',
    noMatch: (query: string) => `Ninguna decisión coincide con "${query}".`,
  },

  show: {
    missingRef: "falta la referencia de la decisión — dex show DEC-42",
    context: "Contexto",
    reviewBy: (date: string) => `revisión el ${date}`,
    tags: (list: string) => `etiquetas: ${list}`,
    mergedInto: (ref: string) => `fusionada en ${ref}`,
    evidence: (count: number) => `Pruebas (${count})`,
    relations: (count: number) => `Relaciones (${count})`,
    timeline: (count: number) => `Cronología (${count})`,
    retracted: " (retirado)",
    workUnit: (ref: string, verified: boolean) =>
      `unidad de trabajo: ${ref}${verified ? " (comprobada)" : " (sin comprobar)"}`,
  },

  unit: {
    missingArguments: "faltan argumentos — dex unit DEC-42 <unidad de trabajo>",
    extraArguments: (extra: string) => `sobran argumentos (${extra})`,
    set: (ref: string, unit: string, verified: boolean) =>
      `${ref} queda atada a ${unit}${verified ? " (comprobada)" : ""}`,
  },

  id: {
    missingRef: "falta la referencia de la decisión — dex id DEC-42",
  },

  open: {
    missingRef: "falta la referencia de la decisión — dex open DEC-42",
    commandFailed: (command: string, code: number, url: string) =>
      `\`${command}\` ha terminado con código ${code} — abre ${url} a mano`,
    cannotLaunch: (reason: string, url: string) =>
      `no se puede abrir un navegador (${reason}) — abre ${url} a mano`,
    opened: (ref: string, url: string) => `Abierta ${ref} — ${url}`,
  },

  event: {
    unknownType: (value: string) =>
      `tipo de evento desconocido "${value}" — se esperaba uno de: ${USER_APPENDABLE_EVENT_TYPES.join(", ")}`,
    missingRefForShortcut: (command: string) =>
      `falta la referencia de la decisión — dex ${command} DEC-42 "<texto>"`,
    missingRef: 'falta la referencia de la decisión — dex event DEC-42 <tipo> "<texto>"',
    retractedNeedsTarget:
      "`retracted` necesita --retracts <eventId> (una retirada apunta a un único evento)",
    reviewExtendedNeedsDate: "`review_extended` necesita --review-by AAAA-MM-DD",
    appended: (eventType: string, ref: string, seq: number) =>
      `Añadido ${eventType} a ${ref} (seq ${seq})`,
  },

  link: {
    missingRef: "falta la referencia de la decisión — dex link DEC-42 PR#470",
    nothingToLink: "no hay nada que adjuntar — pasa referencias de pruebas o --excerpt",
    unrecognized: (list: string) =>
      `pruebas no reconocidas: ${list} — se esperaba PR#470, una URL de github o de ADO, ` +
      "un SHA de commit, AB#1234, meeting:AAAA-MM-DD o cualquier URL https:// " +
      "(usa --excerpt para texto libre)",
    excerptNeedsStdin: "--excerpt - lee de la entrada estándar, pero no le llega nada",
    excerptEmptyStdin: "--excerpt - ha recibido una entrada estándar vacía",
    linked: (count: number, ref: string) =>
      `Adjuntada${count === 1 ? "" : "s"} ${count} prueba${count === 1 ? "" : "s"} a ${ref}`,
    evidenceFallbackKind: "prueba",
  },

  supersede: {
    missingArguments: 'faltan argumentos — dex supersede DEC-12 "<título nuevo>"',
    extraArguments: (extra: string) =>
      `sobran argumentos (${extra}) — entrecomilla el título entero`,
    relationFailed: (ref: string, url: string, reason: string) =>
      `${ref} se ha registrado (${url}) pero la relación de reemplazo ha fallado: ${reason}. ` +
      `Cuando esté resuelto, repite \`dex supersede\` sobre ${ref}.`,
    recorded: (ref: string, predecessorRef: string) => `${ref} reemplaza a ${predecessorRef}`,
  },

  // Los títulos de sección dicen lo mismo que la página /health de la aplicación, con las
  // palabras del CLI: "apaño", "en cuestión", "en firme", "prueba".
  health: {
    takesNoArguments: (first: string) =>
      `\`dex health\` no admite argumentos (¿querías decir \`dex health -p ${first}\`?)`,
    nothingPending: "No hay nada pendiente.",
    section: (title: string, count: number) => `${title} (${count})`,
    overdue: "Apaños con la revisión vencida",
    challenged: "En cuestión, sin resolver",
    // El recuento se añade entre paréntesis, así que los títulos no llevan ninguno.
    consequences: "Consecuencias observadas en los últimos 90 días",
    noEvidence: "En firme, sin pruebas",
    staleAgreements: "Acuerdos sin revalidar en seis meses",
    conflicts: "Conflictos sin resolver",
    due: "VENCÍA",
    detail: "DETALLE",
  },

  export: {
    unknownFormat: (value: string) => `--format espera jsonl o markdown; ha recibido "${value}"`,
    takesNoArguments:
      "`dex export` no admite argumentos (usa --workspace para elegir el espacio de trabajo)",
    writeFailed: (path: string, reason: string) => `no se puede escribir ${path}: ${reason}`,
    written: (workspace: string, format: string, path: string) =>
      `Exportado ${workspace} (${format}) a ${path}`,
  },

  auth: {
    loginTakesNoArguments: "`dex login` no admite argumentos — pasa --token <token>",
    missingToken:
      "falta el token — crea uno en la aplicación (Ajustes → tokens de API) y ejecuta " +
      "`dex login --token dexp_…`",
    unusualTokenPrefix: "aviso: los tokens suelen empezar por dexp_ (persona) o dexw_ (agente)",
    loggedIn: (apiUrl: string, displayName: string) =>
      `Sesión iniciada en ${apiUrl} como ${displayName}`,
    tokenLine: (kind: string, scopes: string) => `Token: ${kind} · ámbitos: ${scopes}`,
    tokenLineWithSource: (kind: string, source: string, scopes: string) =>
      `Token: ${kind} (desde ${source}) · ámbitos: ${scopes}`,
    noScopes: "ninguno",
    savedTo: (path: string) => `Guardado en ${path} (modo 600)`,
    tokenRemoved: (path: string) => `Token eliminado de ${path}`,
    noStoredToken: (path: string) => `No hay ningún token guardado en ${path}`,
    envTokenStillSet: "Nota: DEX_TOKEN sigue definida en este entorno y tiene prioridad.",
    defaultContext: (scope: string) => `Contexto por defecto: ${scope}`,
    missingUseTarget: "falta el destino — dex use <workspace>[/<proyecto>]",
    invalidUseTarget: (target: string) =>
      `"${target}" no es un destino <workspace>[/<proyecto>] válido`,
    workspaceNotFound: (slug: string, available: string) =>
      `no existe el espacio de trabajo "${slug}" — disponibles: ${available}`,
    projectNotFound: (slug: string, workspace: string, available: string) =>
      `no existe el proyecto "${slug}" en ${workspace} — disponibles: ${available}`,
    noneAvailable: "ninguno",
    defaultContextSet: (scope: string) => `Contexto por defecto fijado en ${scope}`,
    savedUnverified: (path: string) => `Guardado en ${path} (sin verificar: todavía no hay token)`,
  },

  help: {
    general: `dex ${VERSION} — CLI del registro de decisiones

Uso
  dex "<título>" [opciones]         registrar una decisión (\`add\` implícito)
  dex <comando> [args] [opciones]

Comandos
  add          registrar una decisión
  ls           listar decisiones
  search       búsqueda por texto completo
  show         ver una decisión con su cronología
  id           imprimir solo el enlace permanente (para encadenar con tuberías)
  open         abrir una decisión en el navegador
  event        añadir un evento a una decisión
  consequence  atajo de \`event <ref> consequence_observed\`
  reaffirm     atajo de \`event <ref> reaffirmed\`
  link         adjuntar pruebas (PR, commit, work item, URL, cita)
  supersede    registrar una decisión que reemplaza a otra
  unit         atar una decisión a su unidad de trabajo (ticket o slug)
  health       qué reclama atención: revisiones vencidas, conflictos, decisiones sin pruebas
  export       exportar un espacio de trabajo (jsonl | markdown)
  login        guardar un token de API
  logout       olvidar el token guardado
  whoami       ver la identidad autenticada y sus espacios de trabajo
  use          fijar el espacio de trabajo[/proyecto] por defecto
  help         ver la ayuda de un comando

Opciones globales
  -W, --workspace <slug>   espacio de trabajo (manda sobre .dex.toml y los valores por defecto)
  -p, --project <slug>     proyecto
      --lang <en|es>       idioma de esta ejecución (manda sobre DEX_LANG y LANG/LC_ALL)
      --json               salida de una línea para máquinas: {"schema_version":1,"ok":…}
      --no-input           se acepta en todas partes (dex nunca pregunta, haya TTY o no)
  -h, --help               ayuda de un comando
  -v, --version            imprimir la versión

Resolución del contexto
  --workspace/--project → .dex.toml en el directorio actual o en uno superior → valores
  por defecto del fichero de configuración.

Entorno
  DEX_TOKEN y DEX_API_URL mandan sobre la configuración guardada. DEX_LANG (y después
  LC_ALL/LC_MESSAGES/LANG) elige el idioma. NO_COLOR desactiva el color.

Códigos de salida
  0 correcto · 1 error · 2 uso · 3 autenticación · 4 red · 5 posible duplicado`,

    topics: {
      add: `dex add "<título>" [opciones]   (la palabra \`add\` es opcional)

Registra una decisión. Un borrador solo necesita el título; una decisión en firme
necesita además su unidad de trabajo: el work item de Azure DevOps o el slug del trabajo,
según el proyecto.

Opciones
  -t, --type <tipo>        ${DECISION_TYPES.join(" | ")}
  -w, --why <texto>        contexto: por qué se decidió esto
  -s, --statement <texto>  la decisión misma, enunciada en una frase
      --status <s>         draft | decided (por defecto: decided)
      --draft              equivale a --status draft
      --date AAAA-MM-DD    antedatar (se envía como mediodía UTC)
      --review-by FECHA    fecha de revisión (obligatoria con --type workaround)
      --link <ref>         prueba: PR#470, un SHA, AB#1234, una URL… (repetible)
      --tag <etiqueta>     (repetible)
      --with <nombre>      participante, registrado como \`consulted\` (repetible)
      --force              registrar aunque ya exista una decisión parecida
      --idempotency-key K  sustituir la Idempotency-Key generada
  -u, --unit <ref>         unidad de trabajo: 284996, AB#284996 o un slug (login-rate-limit)
      --unit-verified      has comprobado que la unidad de trabajo existe
  -W, --workspace / -p, --project / --json

Notas
  Sin --unit, la unidad de trabajo sale de la rama de git actual cuando sigue el patrón
  <tipo>/<slug> (feat/284996-login → 284996 en un proyecto de Azure DevOps).
  Un duplicado (409) sale con código 5 e imprime la referencia existente — añade un
  evento a esa decisión en lugar de registrar otra.
  Los tokens de agente (dexw_) siempre crean borradores, diga lo que diga --status.`,

      ls: `dex ls [opciones]

Lista las decisiones, de la más reciente a la más antigua.

Opciones
      --status <s>   filtrar por estado
      --type <t>     filtrar por tipo de decisión
      --limit <n>    número máximo de filas
  -q, --query <q>    filtrar por texto
  -W, --workspace / -p, --project / --json`,

      search: `dex search "<consulta>" [opciones]

Búsqueda por texto completo en el espacio de trabajo (enunciados y pruebas).

Opciones
  -W, --workspace / --json`,

      show: `dex show <ref> [opciones]

Muestra una decisión: cabecera, pruebas, relaciones y cronología de eventos.

Opciones
  -W, --workspace / --json`,

      id: `dex id <ref> [opciones]

Imprime SOLO el enlace permanente, para tuberías: \`dex id DEC-42 | pbcopy\`.

Opciones
  -W, --workspace / --json`,

      open: `dex open <ref> [opciones]

Abre la decisión en el navegador predeterminado.

Opciones
  -W, --workspace / --json`,

      event: `dex event <ref> <tipo> ["<texto>"] [opciones]

Añade un evento a la cronología (solo se añade; nunca se edita nada).

Tipos
  ${USER_APPENDABLE_EVENT_TYPES.join(", ")}

Opciones
      --date AAAA-MM-DD   cuándo ocurrió (antedatar)
      --link <ref>        prueba adjunta al evento (repetible)
      --review-by FECHA   nueva fecha de revisión (para review_extended)
      --retracts <id>     id del evento que se retira (para retracted)
  -W, --workspace / --json

Atajos
  dex consequence <ref> "…"   → event <ref> consequence_observed
  dex reaffirm <ref> "…"      → event <ref> reaffirmed`,

      consequence: `dex consequence <ref> "<texto>" [opciones]

Atajo de \`dex event <ref> consequence_observed "<texto>"\`.`,

      reaffirm: `dex reaffirm <ref> "<texto>" [opciones]

Atajo de \`dex event <ref> reaffirmed "<texto>"\`.`,

      link: `dex link <ref> <pruebas...> [opciones]

Adjunta pruebas. Cada argumento se detecta solo: PR#470, URLs de github, un SHA de
commit, AB#1234, meeting:2026-07-23 o cualquier URL.

Opciones
      --excerpt <texto|->  guardar texto literal como prueba chat_excerpt
                           ("-" lee de la entrada estándar)
  -W, --workspace / --json`,

      supersede: `dex supersede <refAnterior> "<título nuevo>" [opciones]

Registra la decisión nueva y deja constancia de que reemplaza a la anterior.

Opciones
      --note <texto>   nota adjunta a la relación de reemplazo
  más todas las opciones de \`dex add\` (-t, -w, -s, --date, --link, --tag, --with…)`,

      health: `dex health [opciones]

Qué reclama atención ahora mismo, el mismo informe que la aplicación muestra en /health:
apaños con la fecha de revisión vencida, decisiones en cuestión todavía sin resolver,
consecuencias observadas en los últimos 90 días, decisiones en firme sin ninguna prueba,
acuerdos que nadie ha revalidado en seis meses y conflictos sin resolver. Las secciones
vacías no se imprimen.

Opciones
  -W, --workspace / -p, --project / --json`,

      export: `dex export [opciones]

Exporta el espacio de trabajo entero, legible sin la aplicación.

Opciones
      --format <f>   jsonl (por defecto) | markdown
  -o, --output <f>   escribir en un fichero en lugar de la salida estándar
  -W, --workspace / --json`,

      login: `dex login --token <token> [--api-url <url>]

Valida el token contra /me y lo guarda en el fichero de configuración (chmod 600).`,

      logout: `dex logout

Elimina el token guardado. Se conservan los valores por defecto y la URL de la API.`,

      whoami: `dex whoami [--json]

Muestra la identidad detrás del token actual, sus ámbitos y sus espacios de trabajo.`,

      use: `dex use <workspace>[/<proyecto>]

Guarda el contexto por defecto que se usa cuando no hay opción ni .dex.toml que apliquen.`,

      unit: `dex unit <ref> <unidad de trabajo> [opciones]

Ata una decisión a su unidad de trabajo, o la corrige. Un borrador la necesita antes de
poder aceptarse. El proyecto decide el tipo: un work item de Azure DevOps (284996,
AB#284996, la URL del work item) o el slug del trabajo (login-rate-limit). Los tokens de
agente pueden usarlo: no promociona el borrador.

Opciones
      --verified       has comprobado que la unidad de trabajo existe
  -W, --workspace / --json`,

      help: `dex help [comando]`,
    },
  },
};
