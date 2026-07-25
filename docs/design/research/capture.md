# Diseño de los flujos de captura — sistema de registro de decisiones

> Alcance de este entregable: las tres vías de captura (CLI, extracción IA, formulario), la captura retrospectiva y los principios anti-fricción. El modelo de datos completo es de otro stream; aquí solo se fijan los contratos mínimos que la captura necesita del modelo.

---

## 0. Contratos mínimos que la captura asume del modelo de datos

La captura solo funciona sin fricción si el modelo garantiza esto (si el stream de modelo de datos diverge, esto es lo que hay que renegociar):

1. **Doble fecha en todo evento**: `occurred_at` (cuándo pasó en el mundo real, editable, puede ser pasado) y `recorded_at` (cuándo se registró, inmutable, lo pone el servidor). Es la pieza que hace honesta la retrospectiva: el caso PR #470 se registra hoy con `occurred_at` de marzo sin falsear el historial.
2. **Una decisión válida = solo un `statement`**. Todo lo demás (context, rationale, alternatives, participants, tags) es opcional y enriquecible después. Sin esto, ningún objetivo de "< 20 segundos" se cumple.
3. **ID humano por proyecto** (`CAS-042`, `DRW-007`: prefijo del proyecto + secuencial) además del ULID interno. Permalink estable: `/w/{workspace_slug}/p/{project_slug}/d/{CAS-042}`. Es lo que se pega en un chat de Teams en mitad de una discusión.
4. **Eventos append-only** con enum cerrado: `proposed | decided | clarified | challenged | consequence_observed | revalidated | superseded | reverted | review_due | note`.
5. **Evidencia tipada** (`commit | pr | work_item | chat_excerpt | meeting | url | document`) enlazable a un evento concreto (no solo a la decisión), con payload normalizado (`{provider: "github"|"azure_devops", repo, number, sha, url, excerpt_text, meeting_date, ...}`).
6. **Campos de workaround**: `is_temporary: boolean` + `review_by: date` (obligatoria si `is_temporary`). El sistema genera un evento `review_due` cuando vence.
7. **Idempotencia de escritura**: toda mutación de la API acepta `Idempotency-Key`; repetir la misma key devuelve el recurso ya creado (crítico para agentes que reintentan).

---

## 1. CLI — binario `dex`

### 1.1 Nombre y principio rector

Binario: **`dex`** (DEcision indeX). Corto, tipeable con una mano, sin colisión práctica en el PATH de un dev de este stack (el `dex` de CNCF es un servidor OIDC que no se instala como CLI de escritorio; si colisionara, alias trivial). Producto y paquete en inglés: `@decisionlog/cli` o similar — el nombre de producto no es parte de este encargo.

Principio rector: **el comando por defecto es capturar**. `dex "..."` sin subcomando = alta rápida. Todo lo demás son subcomandos.

### 1.2 Superficie de comandos

**Alta rápida (una línea, el 80% del uso):**

```bash
dex "Restore same-campaign idempotency on leads ingest"
# → Created CAS-051 · decided · casara · https://app…/d/CAS-051

dex "Move 6 pro automations to TASK_FINISHED as workaround" \
  -t workaround --review-by 2026-09-01 \
  -w "CAMPAIGN_DAY_ENDED never fires; per-task completion wins the race" \
  --link "AB#274100" --with "Adonay" --with "Francisco (PO)"
```

Flags de `dex add` (alias implícito del comando raíz):

| Flag | Significado |
|---|---|
| `-p, --project <slug>` | Proyecto (si falta, se infiere — ver §1.3) |
| `-t, --type` | `architecture \| product \| agreement \| workaround \| process \| other` (default `other`) |
| `-w, --why <text>` | Rationale corto |
| `--alt "<option> :: <why rejected>"` | Repetible; alternativas descartadas |
| `--with <name>` | Repetible; participantes (miembros o texto libre: `"CRM team (Jorge)"`) |
| `--status` | `proposed \| decided` (default `decided`) |
| `--date <YYYY-MM-DD>` | Backdate del `occurred_at` del evento inicial |
| `--review-by <date>` | Marca workaround temporal con fecha de revisión (implica `is_temporary`) |
| `--link <ref>` | Repetible; evidencia con auto-detección (ver `dex link`) |
| `--tag <tag>` | Repetible |
| `--body -` | Contexto largo por stdin (`git log -1 \| dex "..." --body -`) |
| `--draft` | Crea como `proposed` sin evento `decided` |

**Consultar:**

```bash
dex ls -p casara --type workaround --status decided --since 30d
dex search "idempotency leads" -p casara      # FTS + trigram; --semantic activa embeddings
dex show CAS-051                               # timeline completo, evidencia, relaciones
dex open CAS-051                               # abre el permalink en el navegador
dex id CAS-051                                 # imprime SOLO el permalink → `dex id CAS-051 | pbcopy`
```

**Vivir el timeline (añadir evento a decisión existente):**

```bash
dex event CAS-012 consequence "Premise proved false: 0/554 historical pairs came from CRM ingest" --link PR#470
dex event CAS-012 challenged "CRM team claims same-campaign idempotency was verbally agreed in Dec 2025"
# Atajos para los dos eventos más valiosos:
dex consequence CAS-012 "..." --link PR#470    # = event … consequence
dex revalidate CAS-012 "Still holds after Q3 audit"
```

**Evidencia — un solo comando, auto-detección agresiva de formato:**

```bash
dex link CAS-012 PR#470          # PR del repo por defecto del proyecto (GitHub o ADO según config)
dex link CAS-012 163147b         # SHA → commit
dex link CAS-012 AB#267417       # Azure DevOps work item
dex link CAS-012 https://…       # URL genérica (Teams deep-link, doc, dashboard…)
dex link CAS-012 meeting:2026-07-22 --note "Hot decision during incident call"
dex link CAS-012 --excerpt -     # fragmento de chat por stdin, guardado como chat_excerpt
dex link CAS-012 PR#470 --to-event <event_id>   # anclar a un evento concreto (default: último)
```

La resolución `#470`/SHA usa la config del proyecto (`repos: [{provider, org, repo}]` definida en la app); el CLI no necesita credenciales de GitHub/ADO — el servidor resuelve título/estado del PR al renderizar.

**Relaciones y sustitución en un gesto:**

```bash
dex relate CAS-012 CAS-051 --as superseded-by     # también: depends-on | conflicts-with
dex supersede CAS-012 "One campaign per cohort; dates as attributes, not identity" -w "date-in-name caused duplicates"
# ↑ crea la decisión nueva, la relación supersedes y el evento `superseded` en la vieja: 3 escrituras, 1 comando
```

**Retrospectiva** (`dex retro`) — ver §4. **Inbox de extracción** (`dex extract`, `dex inbox`) — ver §2.

**Contexto y sesión:** `dex login`, `dex logout`, `dex whoami`, `dex use atlax/casara`, `dex token create|ls|revoke`.

### 1.3 Contexto implícito — cero fricción por repo

Resolución del proyecto, en orden: `-p` explícito → `.dex.toml` en la raíz del repo git (`workspace = "atlax"`, `project = "casara"`) → mapeo `git remote origin` → proyecto (configurado una vez en la app: "este remote pertenece a casara") → default de `dex use` → error claro pidiendo `-p`. Resultado: en un checkout de Casara, `dex "..."` nunca necesita más contexto. `.dex.toml` es commiteable (no contiene secretos) — un solo dev lo añade y todos los agentes de todas las sesiones lo heredan.

### 1.4 Salida JSON y contrato programático

- `--json` en **todos** los comandos. Shape estable con `schema_version`:

```json
{"schema_version":1,"ok":true,"data":{"id":"CAS-051","ulid":"01J…","url":"https://…/d/CAS-051","statement":"…","type":"workaround","events":[…]}}
{"schema_version":1,"ok":false,"error":{"code":"project_not_found","message":"…","hint":"run `dex use` or add .dex.toml"}}
```

- Exit codes: `0` ok · `1` error de aplicación (validación, not found) · `2` error de uso (flags) · `3` auth (token inválido/expirado) · `4` red/servidor. Un agente puede ramificar sin parsear texto.
- Sin prompts interactivos cuando no hay TTY (o con `--no-input`): todo flag-eable. Sin pager, sin colores si `NO_COLOR`/no-TTY.
- `--idempotency-key <k>` en toda mutación (default: el CLI genera una por invocación; un agente que reintenta pasa la suya).

### 1.5 Autenticación del CLI

- **Flujo de login (device authorization, hecho a mano sobre Supabase Auth):** `dex login` → `POST /api/v1/cli/device` crea `{device_code, user_code, verification_url}` → el CLI abre el navegador en `/cli/authorize?code=XXXX` (y muestra URL+código por si no puede abrirlo) → el usuario, ya logueado en el dashboard, aprueba y elige alcance (todos sus workspaces o uno) → el servidor acuña el token → el CLI, que hace polling a `POST /api/v1/cli/device/token`, lo recibe y lo guarda. Sin copiar/pegar secretos a mano.
- **Tipos de token:**
  - **PAT de usuario** (`dexp_<random>_<crc6>`): hereda los permisos del usuario vía su membership; scope opcional a un workspace. Para el CLI del humano.
  - **Token de agente** (`dexw_…`): scoped a workspace + scope `capture` (puede crear decisiones/eventos/evidencia y leer; **no** puede borrar, administrar ni gestionar miembros). Es el que se pone en el entorno de sesiones de agentes: mínimo privilegio ante un agente que alucine un comando.
- **Almacenamiento servidor:** tabla `api_tokens (id, user_id, workspace_id nullable, name, token_hash /*sha256*/, scopes text[], last_used_at, expires_at, created_at, revoked_at)`. Solo se persiste el hash; el prefijo `dexp_`/`dexw_` + checksum permite secret-scanning en repos.
- **Almacenamiento cliente:** `~/.config/dex/credentials.json` (chmod 600) con `{api_url, token, user, default_context}`. Override por entorno: `DEX_TOKEN`, `DEX_API_URL` (CI, contenedores, sesiones de agente). Keychain de macOS como opción, no default — el fichero plano es lo que funciona sin fricción en subshells de agentes.
- **Transporte:** `Authorization: Bearer …` contra **Route Handlers** de Next.js (`/api/v1/*`). El CLI es una integración externa: API HTTP versionada, no Server Actions (las Server Actions quedan para el dashboard). El handler resuelve token→usuario→membership y aplica la misma capa de autorización que las políticas RLS (módulo authz compartido); rate-limit por token.

### 1.6 Interfaz para agentes IA: CLI directo, y por qué

**Recomendación: el CLI ES la interfaz de agentes. No construir MCP server en v1.**

| Opción | Veredicto |
|---|---|
| **CLI directo** | **Elegida.** Claude Code y similares ya ejecutan CLIs de forma nativa y fiable; cero configuración por cliente; `--json` + exit codes + `--no-input` + idempotencia lo hacen determinista; el contexto de proyecto viene gratis de `.dex.toml`; una línea en el CLAUDE.md del repo basta para que el agente lo use. La captura es fire-and-forget: no necesita sesión ni estado. |
| MCP server | Aplazado. Añade config por cliente y un proceso más, para exponer 3 operaciones que el CLI ya hace en una línea. Solo tiene sentido si aparecen superficies sin shell (Claude Desktop/web, integraciones de terceros). Si llega, será un wrapper fino sobre `/api/v1` con exactamente 3 tools: `capture_decision`, `append_event`, `search_decisions`. |
| HTTP crudo | Es el sustrato (§1.5); no se expone como interfaz primaria a agentes porque obliga al agente a gestionar auth, headers e idempotencia a mano. |

**Snippet para el CLAUDE.md de cada repo cliente** (el "hook" cultural que hace que los agentes registren en el momento):

```markdown
## Decision log
Cuando en la sesión se tome o se descubra una decisión de diseño/producto/acuerdo/workaround:
`dex "<statement in English>" -t <type> -w "<why>" --link <PR/commit si existe>`
Si la decisión corrige una anterior: `dex search "<tema>"` y usa `dex supersede` o `dex consequence`.
No pidas confirmación para registrar; registrar es reversible (append-only + descarte en la app).
```

---

## 2. Vía de extracción IA (pegar chat / notas / transcripción)

### 2.1 Flujo de punta a punta

```
pegar texto (UI "Capture → From text" | `pbpaste | dex extract -p casara --source teams --date 2026-07-22`)
  → se crea source_document (metadatos: source_type, occurred_at aprox., project, paster)
  → job de extracción (Claude API, structured output)
  → N decision_candidates (estado pending) + embeddings + matching de duplicados
  → Inbox: humano confirma / edita / fusiona / descarta   ← NADA se convierte en decisión sin humano
  → al confirmar: decisión + eventos + evidencia chat_excerpt (citas textuales) enlazada
  → transcript crudo entra en retención (ver §2.5)
```

`dex extract` devuelve con `--json` los IDs de candidatas y la URL del inbox; no bloquea esperando revisión.

### 2.2 Llamada a Claude: prompt y schema de salida

Modelo: Sonnet (coste/latencia; configurable). Salida forzada vía tool use con este schema (recortado a lo esencial):

```typescript
type ExtractionResult = {
  candidates: Array<{
    statement: string;              // imperative, self-contained, ≤140 chars, English
    status: "proposed" | "decided"; // was it actually DECIDED, or just discussed?
    decision_type: "architecture" | "product" | "agreement" | "workaround" | "process" | "other";
    context_summary: string;        // what problem prompted it
    rationale: string | null;       // the stated "why", if any
    alternatives: Array<{ option: string; reason_rejected: string | null }>;
    participants: Array<{ name: string; role_hint: string | null }>;
    decided_by: string | null;
    occurred_at_hint: string | null;   // ISO date if inferable from the text
    is_temporary: boolean;             // explicit workaround / "for now" / "until X"
    review_hint: string | null;        // "until the fix lands", "next sprint"…
    involves_third_party: string | null; // e.g. "CRM integrator" → agreement candidate
    confidence: number;                // 0–1
    confidence_reasons: string;        // why the model is (un)sure
    supporting_quotes: Array<{ speaker: string | null; text: string }>; // VERBATIM
    suggested_tags: string[];
  }>;
  open_questions: string[];  // things discussed but explicitly left undecided
};
```

Núcleo del system prompt (artefacto, en inglés):

```text
You extract DECISIONS from raw conversation text (chat logs, meeting notes, transcripts).
A decision is: a choice that was made (or explicitly proposed) that constrains future work.
It INCLUDES: architecture/design choices, product choices, process choices, TEMPORARY
WORKAROUNDS ("for now we'll…"), and AGREEMENTS with third parties ("we agreed with the CRM
team that…") — verbal agreements are decisions and are the most commonly lost kind.
It EXCLUDES: status updates, task assignments, questions with no resolution (put those in
open_questions), and opinions nobody acted on.
Prefer RECALL over precision: emit borderline candidates with low confidence rather than
dropping them — a human reviews everything. Never invent rationale or participants: null is
correct when the text doesn't say. Quotes must be verbatim substrings of the input.
Statements in English, imperative, self-contained (readable without the transcript).
```

Transcripts largos: troceado por ~40k tokens con solape de 2k y pase final de fusión de candidatas entre chunks (mismo matcher de duplicados de §2.4). Nota clave del prompt: `involves_third_party` + la inclusión explícita de acuerdos verbales existe por el caso CRM — el diseño se testea contra él.

### 2.3 Inbox de revisión humana

- **Ubicación:** `/inbox` por workspace, badge con contador; filtro por proyecto/fuente. También `dex inbox [--json]` y `dex inbox confirm|discard <candidate_id>` para cerrar el ciclo desde terminal.
- **Card de candidata:** statement editable inline · badges (type, confidence como semáforo, `temporary`, `3rd-party`) · citas textuales con link que resalta el fragmento en el transcript fuente · duplicados sugeridos (top-3 con % — §2.4).
- **Acciones (keyboard-first: `j/k` navegar, `c` confirm, `e` edit, `m` merge, `x` discard):**
  - **Confirm** → decisión nueva: evento `decided` (o `proposed`) con `occurred_at` = fecha del source, evidencia `chat_excerpt` con las citas, participantes mapeados a miembros si el nombre matchea (sugerencia, no automático).
  - **Edit then confirm** → mismo camino con el form pre-relleno.
  - **Merge into existing** → picker pre-rankeado con los duplicados; la candidata se convierte en **evento** sobre la decisión existente (elige tipo: `clarified` por defecto; `consequence_observed`, `challenged`, `revalidated`) + sus citas como evidencia. Este es el camino del caso idempotencia: el acuerdo verbal con el CRM extraído de un chat viejo se fusiona como `clarified` sobre la decisión del constraint.
  - **Discard** → estado `discarded` + razón opcional en un click (`not a decision | duplicate | out of scope | wrong extraction`). Las razones alimentan la evaluación del prompt.
- **Bulk:** confirmar/descartar selección; "confirm all ≥0.8" existe pero pide un confirm explícito (la vía IA jamás escribe decisiones sin gesto humano).
- Un source_document muestra su estado agregado (5 candidatas: 3 confirmadas, 1 fusionada, 1 pendiente).

### 2.4 Detección de duplicados (misma decisión por dos vías)

Se ejecuta al crear cada candidata **y** al alta manual/CLI (aviso no bloqueante):

1. **Embeddings** de `statement + context_summary` (Voyage `voyage-3.5-lite`; pgvector + HNSW en Supabase). Candidato duplicado si cosine ≥ 0.80 contra decisiones del mismo proyecto (≥ 0.75 → "posible", se muestra sin insistir).
2. **Trigram** (`pg_trgm`) sobre statement como red para vocabulario idéntico con embeddings tibios.
3. **Solape de evidencia**: mismo PR/commit/work item ya enlazado a otra decisión → flag fuerte aunque el texto difiera (dos capturas del mismo hecho suelen compartir el artefacto).
4. **Intra-lote**: las candidatas de un mismo transcript se comparan entre sí (el LLM tiende a partir una decisión en dos).

En el CLI: `dex add` responde `warning: similar to CAS-012 (87%) — use `dex event CAS-012 …` instead?` pero **crea igualmente** (no bloquear la captura; curar después). En la UI de curaduría existe "Merge decisions" para fusionar a posteriori (los eventos de ambas se entrelazan por `occurred_at`, una queda como alias que redirige el permalink).

### 2.5 Privacidad de transcripts

- **Retención por defecto:** el raw del `source_document` se **purga a los 30 días** de resolverse todas sus candidatas; sobreviven solo las citas textuales adjuntadas como evidencia (que el humano ya validó). Configurable por workspace; banner con cuenta atrás.
- **Modo "process without storing":** el texto va al LLM y solo persisten candidatas + citas; el raw nunca toca la base de datos (para transcripciones de reuniones con terceros).
- **Redacción previa opcional:** pase regex local (emails, teléfonos, IBAN) antes de enviar a la API, con toggle.
- **API de Claude:** los datos de API no se usan para entrenamiento por defecto; opción de processing region si el workspace lo exige. Nunca se envían al prompt otras decisiones completas del workspace (la deduplicación es local en Postgres con embeddings; al modelo solo entran, como mucho, statements candidatos a fusión).
- **RLS:** `source_documents` visibles solo para miembros del workspace; rol `viewer` no los ve, solo decisiones publicadas.

---

## 3. Formulario manual (dashboard)

### 3.1 Alta rápida — el camino de 3 campos

- Accesible desde **cualquier** página: botón "New decision" + hotkey `n` + entrada en la command palette (`⌘K → "log decision"`). Modal, no navegación.
- Campos: **Statement** (único obligatorio) · **Project** (pre-seleccionado: el del contexto de navegación, o el último usado) · **Type** (chips, default último usado). Colapsados bajo "más": Why, fecha (backdate), evidencia, `temporary + review by`.
- Guardar → decisión con evento `decided` fechado ahora → toast con el ID y **botón "copy link"** (el permalink al portapapeles es parte del gesto de alta: el caso de uso es pegarlo en el chat donde se está discutiendo).

### 3.2 Alta completa y curaduría posterior

- La página de detalle **es** el formulario completo: edición in-place por secciones — Context (markdown), Rationale, Alternatives (filas repetibles `option / why rejected`), Participants (mentions de miembros + texto libre para externos: `"CRM team (Jorge)"`), Tags, Relations (picker con búsqueda), toggle Temporary → exige `review_by` y programa el evento `review_due`.
- **Timeline composer** en cabecera del hilo: chips de tipo de evento → nota markdown → fecha (default hoy, editable hacia atrás) → evidencia inline. Un evento con evidencia en ≤ 4 interacciones.
- **Evidencia con un solo input inteligente** (mismo parser que `dex link`): pegar URL de PR/commit/work item/Teams/doc, `#470`, SHA, `AB#…`, `meeting:2026-07-22`, o pegar un fragmento de chat (se guarda como `chat_excerpt`). Preview chip con título/estado del PR resuelto server-side.
- **Vistas de curaduría** (son las que convierten el registro en hábito sostenible): *Needs enrichment* (statement sin rationale ni evidencia) · *Workarounds overdue* (`review_by` vencida — el caso CAMPAIGN_DAY_ENDED viviría aquí desde el 22-07) · *Challenged, unresolved* · *Stale agreements* (agreements sin `revalidated` en N meses).

### 3.3 Asistencia IA opcional (siempre borrador, nunca auto-escritura)

- **"Draft context from evidence"**: lee los PRs/commits enlazados y redacta Context/Rationale para editar y aceptar.
- **"Summarize excerpt"**: condensa un fragmento de chat pegado en un rationale propuesto.
- **"Suggest relations/tags"**: propone `depends-on`/`conflicts-with` vía el mismo índice de embeddings.
- Toda salida IA llega como diff/borrador con botón de aceptar; el evento resultante registra `assisted_by_ai: true` en metadatos.

---

## 4. Retrospectiva — registrar el pasado y su consecuencia en un gesto

El caso PR #470: la decisión es de marzo, no está registrada, y el gap aflora hoy. El flujo debe producir **una decisión backdated + su consecuencia de hoy + evidencia + (opcional) la decisión que la sustituye**, en una sola operación.

**CLI:**

```bash
dex retro "Drop unique(campaignId, contactId) on leads" \
  -p casara --when 2026-03-04 \
  -w "premise: 96.5% of re-ingests are deliberate CRM re-sends" \
  --link 163147b \
  --consequence "Premise was false (0/554 pairs from CRM); duplicate leads in prod; idempotency restored" \
  --consequence-link PR#470 \
  --superseded-by "Same-campaign idempotency on leads ingest is a hard invariant (verbal CRM agreement, Dec 2025)"
```

Produce atómicamente: decisión A con evento `decided` (`occurred_at: 2026-03-04`, `recorded_at: hoy`) y evidencia del commit → evento `consequence_observed` (hoy) con PR #470 → decisión B nueva + relación `supersedes` + evento `superseded` en A. Sin `--consequence` ni `--superseded-by`, `dex retro` degrada a un alta backdated simple. `dex retro` sin flags abre un prompt interactivo de 3 pasos (solo con TTY).

**UI:** wizard "Log a retrospective" (entrada en el modal de alta rápida: link "this happened in the past…"): Paso 1 decisión original (fecha pasada obligatoria, evidencia opcional) → Paso 2 qué se observó (texto + evidencia, fecha default hoy) → Paso 3 opcional decisión sustituta. Un submit.

**Honestidad del timeline:** los eventos se ordenan por `occurred_at`, pero cuando `recorded_at` − `occurred_at` > 7 días el evento lleva badge `recorded 2026-07-25` — el hilo cuenta la historia real sin fingir que se registró en su momento.

**Retro desde el inbox:** la extracción IA sobre chats antiguos rellena `occurred_at_hint`; confirmar una candidata vieja ya es una retrospectiva sin flujo especial.

---

## 5. Principios anti-fricción — medibles, con umbral

1. **Alta básica CLI = 1 línea, sin campos obligatorios salvo el statement.** Latencia de `dex add` p95 < 1 s. Cero prompts interactivos sin TTY.
2. **Alta básica UI < 20 s** desde cualquier página (hotkey → 3 campos → guardar). Se mide con telemetría de foco-a-submit; mediana objetivo < 15 s.
3. **Capturar nunca espera a enriquecer:** una decisión solo-statement es válida y visible; el sistema empuja el enriquecimiento con vistas de curaduría, no con validaciones en el alta. Métrica: % de altas bloqueadas por validación = 0.
4. **Cero configuración por repo tras el login:** con `.dex.toml` commiteado o mapeo de remote, `dex "..."` funciona sin `-p` en el 100% de los repos configurados.
5. **Evidencia = pegar cualquier cosa:** un solo input/comando con auto-detección de PR/commit/work item/URL/meeting/fragmento; ≥ 95% de referencias reales resueltas sin formato especial.
6. **Permalink en 1 acción:** toast post-alta con copy, `dex id X | pbcopy`. El caso de uso "pegar el hilo en una discusión" no puede costar más de un gesto.
7. **Transcript → candidatas < 60 s** (1 h de reunión); **revisar una candidata < 15 s** (keyboard-first, citas visibles sin click).
8. **Agentes: registrar = 1 comando no interactivo**, `--json`, exit codes estables, idempotente en retry, token de mínimo privilegio (`capture`). Métrica: % de invocaciones de agente fallidas por fricción de interfaz (prompt colgado, parseo) → objetivo 0.
9. **Retrospectiva completa en 1 comando / 1 pantalla** (decisión pasada + consecuencia + evidencia + sustituta).
10. **Métricas guardián del producto** (dashboard interno): decisiones/semana por vía de captura · mediana de tiempo de captura por vía · % de decisiones con ≥1 evidencia a los 7 días (objetivo > 60%) · % de candidatas del inbox resueltas < 48 h (objetivo > 80%) · nº de workarounds vencidos sin revisar. Si la mediana de captura excede su umbral dos semanas seguidas, es un bug P1 del producto, no un problema de disciplina del usuario — la tesis del sistema es que la fricción, no la voluntad, es lo que decide si se registra.