# Dex — Diseño consolidado

> **Estado**: diseño aprobado · **nombre decidido: Dex** (2026-07-25) · scaffold F0 ejecutado.
> **Fecha**: 2026-07-25 · **Autoría**: diseño producido por workflow de 8 agentes (5 diseño
> paralelo + 3 crítica adversarial, 24 hallazgos aplicados) y sintetizado/actualizado en sesión.
> **Material fuente**: `research/` (prior-art, domain-model, capture, architecture, ui, critiques).
> Producto: **Dex** · CLI: `dex` · paquetes: `@dex/*` · repo: `~/Documents/workspace/personal/dex`.

---

## 1. Problema y motivación

Las decisiones de diseño/arquitectura/producto se toman al vuelo — chats de Teams, reuniones,
conversaciones con el PO o con integradores externos — y no quedan registradas en ningún sitio
consultable. Meses después afloran los trade-offs y gaps, hay que corregir a ciegas, y no hay
forma de "volver allí y hablar con base".

Tres casos reales (Casara, julio 2026) que sirven de test permanente del diseño:

1. **Idempotencia de leads**: en marzo se eliminó `unique(campaignId, contactId)` sobre la
   premisa "96,5% de re-ingestas son deliberadas del CRM". Premisa falsa + acuerdo verbal con el
   CRM jamás registrado → restaurada el 23-07 (PR #470).
2. **Wave identity**: el motor de automatismos usaba fechas en el nombre de campaña como
   identidad. Decisión al vuelo → duplicados → rediseño 24-07 (PR #480).
3. **Workaround CAMPAIGN_DAY_ENDED**: trigger que jamás se emitió; el 22-07 se pasaron 6
   automatizaciones de pro a TASK_FINISHED en caliente. Decisión temporal + fix real aparcado,
   sin registro consultable.

**Tesis** (validada por prior art, ver `research/prior-art.md`): los ADRs mueren por fricción de
captura + documento estático + sin vista transversal. Diferencial de este sistema: timeline
event-sourced por decisión, evidencia de ingeniería tipada (commit/PR/work item), y captura por
agentes IA en el flujo real. Préstamos: modelo bitemporal de Graphiti (`occurred_at`/`recorded_at`),
estado "postponed" de Rust RFCs, Y-statements como techo de captura en caliente, campos
`expected_outcome`/review del decision journal de Farnam Street (fase posterior).

## 2. Decisiones cerradas (no reabrir)

- **Forma**: app web propia. Next.js App Router + Supabase (Auth + Postgres + RLS) + Vercel.
  Monorepo Bun. UI shadcn/ui + Tailwind v4. TypeScript estricto.
- **Usuarios**: equipo desde el día 1. Multi-workspace (p. ej. Atlax, Personal) → proyectos →
  decisiones. Roles `owner/admin/member/viewer`, invitaciones.
- **Captura**: tres vías — (a) CLI usable por agentes IA, (b) pegar chat/notas con extracción IA
  + confirmación humana, (c) formulario manual. Más la cuarta vía (Teams) en fase 3.
- **Extracción IA opcional y sin API al inicio** *(decisión 2026-07-25)*: la extracción in-app
  es un feature-flag activado por la presencia de `ANTHROPIC_API_KEY`; sin key, la app funciona
  completa (solo se oculta "Paste source"). Vía alternativa a coste cero: skill de Claude Code
  `dex-extract` sobre la suscripción existente (ver §6.3). Batch API y prompt caching quedan
  descartados para la extracción (volumen ocasional: batch es asíncrono y el caching nunca
  acertaría con TTL de 5 min).
- **Código siempre en inglés** (schema, types, claves de i18n, comentarios); prosa de docs en
  español. Esta regla se refiere a los ARTEFACTOS de código, no a lo que lee una persona.
- **Producto bilingüe español/inglés** *(decisión 2026-07-26, pedida por el dueño; enmienda la
  línea anterior, que hasta hoy decía "UI copy en inglés")*: el idioma vive en la URL
  (`/es/…`, `/en/…`) para que un enlace pegado en un chat abra en el idioma en que se
  compartió, y no en el que prefiera el navegador de quien lo recibe. Sin dependencias nuevas:
  segmento `[locale]`, un diccionario por superficie y un envoltorio de `Link` que antepone el
  idioma, de modo que ningún `href` lo lleva escrito y `@dex/core` —que comparte el CLI— sigue
  sin saber nada de prefijos web.
  Lo que NO cambia: las claves, los comentarios, los identificadores y el diccionario de
  referencia siguen en inglés, y el inglés es el idioma contra el que se tipa el español, así
  que una traducción que falte es un error de compilación y no un hueco en blanco.
  Excepciones deliberadas: el permalink inmutable `/d/{uuid}` no lleva idioma (uno que cambia
  con el lector no sería inmutable) y las rutas de máquina (`/api`, `/auth`) tampoco.
  Lo que sale del producto sin URL de la que deducir el idioma lo resuelve su propio canal: el
  digest semanal por variable de entorno por despliegue, el CLI por `DEX_LANG`/`LC_ALL`/`LANG`,
  y las Server Actions por la cookie que el proxy escribe en cada petición.

## 3. Contrato canónico (congelado — fuente única `@decis/core`)

Las cuatro secciones de diseño divergían en estos contratos; esta tabla es la reconciliación.
Cualquier implementación se corrige contra esto.

| Contrato | Valor canónico |
|---|---|
| ID humano | `DEC-{n}`, secuencia por **workspace** (no por proyecto) |
| Permalink canónico | `/{ws}/d/DEC-141` + uuid inmutable `/d/{uuid}`; ruta con proyecto = cortesía que redirige |
| `decision_status` | `draft, decided, challenged, superseded, reverted, merged` |
| `decision_event_type` | `proposed, decided, clarified, noted, implemented, consequence_observed, challenged, reaffirmed, superseded, reverted, retracted, review_extended` + `review_due` (sistema) |
| Overlays derivados (no estados) | `review_overdue`, `no_evidence` — `review_due` NO transiciona a challenged; `challenged` se reserva a humanos |
| `decision_type` | `architecture, product, agreement, workaround, process, other` |
| Workaround | `type='workaround'` + CHECK `review_by IS NOT NULL` (sin boolean `is_temporary`) |
| Relaciones | `supersedes, depends_on, conflicts_with, reinstates` |
| Evidencia | `commit, pull_request, work_item, chat_excerpt, meeting, url, document`; `provider` como text, no enum |
| Tokens | `dexp_` humano (alta en settings, se muestra una vez; sin device-flow en v1) · `dexw_` agente (scope `capture`, TTL 30–90 días; JAMÁS el PAT humano en sesiones de agente) |
| Scopes de token | `capture` (único scope de `dexw_`) · `decisions:read`, `decisions:write`, `extract:run` (asignables a `dexp_`; default del CLI humano: los tres) — enmendado 2026-07-25 al detectar drift en la revisión del scaffold |
| Candidatas IA | modelo relacional (`capture_source` + `decision_candidate`), no jsonb |
| `confidence` | numeric 0–1 (la UI la muestra como high/med/low) |
| Dedupe v1 | `pg_trgm` + solape de evidencia (mismo PR/commit/work item) + comparación intra-lote léxica; pgvector en fase 2 con criterio: corpus > ~500 decisiones+eventos Y fallos de recall reproducibles |
| Búsqueda | FTS config `simple` + trigram (statements en inglés, queries en castellano) + fixture de recall en CI con los 3 casos |
| Participantes | rol default `consulted` (nunca `decider` por defecto); contrapartes externas como entidad `external_party` (find-or-create) |
| Unidad de trabajo *(2026-12-04, propuesta C7)* | `work_unit_kind` = `azure_devops` (número de work item) \| `slug` (slug de la unidad de trabajo del harness, kebab-case ≤ 100); el tipo es del **proyecto** (`project.work_unit_kind`, elegido al crearlo) y se copia en la decisión al fijar la referencia; obligatoria **al aceptar** (`decided` o `challenged`) y para seguir viva una vez puesta; descartar, sustituir o fusionar un borrador sin ella sigue permitido |

## 4. Modelo de dominio

```
workspace → project → decision ─┬─ decision_event   (timeline append-only; fuente de verdad)
                                ├─ evidence         (tipada; pinnable a evento vía FK compuesta)
                                ├─ decision_participant (miembros Y externos vía external_party)
                                └─ decision_relation
inbox: capture_source → decision_candidate (pending → accepted | merged | discarded)
```

Principios y correcciones de la crítica ya incorporadas:

1. **Estado = proyección del log.** `decision.status` lo materializa una función
   `recompute_decision_status(decision_id)` que ordena eventos transicionales por
   `(occurred_at, recorded_at, seq)` y deriva el status del último — NO máquina incremental
   contra el estado presente. Esto hace el **backdating** seguro: eventos históricos se aceptan
   con cualquier tipo sin pasar validación incremental (los 3 casos de Casara son registros
   retroactivos). Render del timeline por `(occurred_at, recorded_at)`; `seq` es solo orden de
   registro. Badge "recorded <fecha>" cuando `recorded_at − occurred_at > 7 días`.
2. **Doble reloj bitemporal** en eventos y evidencia: `occurred_at` (mundo real, backdatable) vs
   `recorded_at` (inserción, inmutable).
3. **Append-only con válvulas**: sin UPDATE/DELETE de eventos (trigger + RLS sin policies de
   UPDATE/DELETE), PERO: evento `retracted` (corregir es un acto de registro; la proyección
   ignora retractados; la UI los muestra tachados) + función admin SECURITY DEFINER
   `redact_event_body` / `redact_evidence_excerpt` (sustituye contenido por placeholder + sha256,
   audita quién/cuándo — GDPR art. 17, secretos filtrados). Borrado de basura de agentes:
   hard-delete admin si <N eventos y <24h; soft-delete el resto.
4. **Merge de duplicados = redirección, no fusión física**: status `merged` (terminal) +
   `decision.merged_into_id`; eventos y evidencia NO se mueven; la vista de la superviviente
   agrega los timelines merged-in por `occurred_at` con badge de procedencia; el permalink del
   duplicado redirige.
5. **Identidad desacoplada de ubicación**: numeración por workspace; `project_id` = single-home
   del timeline + tabla ligera `decision_project` para proyectos afectados adicionales (decisiones
   de proceso/acuerdos cross-proyecto). Move intra-workspace = UPDATE de `project_id`.
   Move cross-workspace: fuera de alcance v1 (escotilla: export/re-import).
6. **Cadena de supersedes robusta**: al morir una sucesora, el sistema appendea `noted` en sus
   predecesoras; la UI resuelve el banner caminando la cadena hasta la última no-terminal ("successor
   was reverted — no current decision" si acaba en reverted); `reinstates` para "C restaura lo que
   decía A"; `supersedes` hacia terminales permitido sin re-emitir transición (documenta linaje).
7. **Mínimo obligatorio = título** (+ proyecto inferido) **para un borrador; para aceptarlo, además,
   su unidad de trabajo** *(enmendado 2026-12-04, propuesta C7)*: el work item de ADO en un
   proyecto `azure_devops`, el slug del trabajo en uno `slug`. Lo impone Postgres
   (`guard_decision_work_unit`) al aceptar (`decided` o `challenged`) o al quitar la
   referencia de una decisión viva; descartar (`reverted`), sustituir o fusionar un borrador
   sin unidad no acepta nada y no la pide. La API y el panel lo comprueban antes de escribir
   para no dejar un borrador huérfano. Quién comprobó que la referencia existe se guarda en
   `work_unit_verified_by` (`agent:<token>` o `user:<uuid>`): lo deriva el trigger del
   llamante (el nombre del token viaja como claim del JWT), nunca se toma del cliente, y se
   borra cuando cambia la referencia. Todo lo demás es curaduría posterior.
   Recortes v1 anti-sobre-ingeniería: `drivers`/`tradeoffs` arrays fusionados en `context`/`rationale`
   markdown; sin `position` en alternativas; `decided_at` solo escribible por la función de
   recompute; `expected_outcome`/`confidence`/`non_goals` explícitamente descartados de v1.
8. **Capturas de agente nacen `draft`** con cola de triage propia (espejo del inbox, operable en
   bulk); promoción a `decided` = gesto humano de un clic. Ante duplicado ≥ umbral, el CLI sin TTY
   devuelve el ID existente con exit code propio y sugiere `dex event` en vez de crear.

DDL de referencia completo (pre-reconciliación, corregir contra §3): `research/domain-model.md`,
con el walkthrough de los 3 casos de Casara evento a evento.

## 5. Coste y dependencia de la API de Anthropic *(añadido 2026-07-25)*

Precios verificados 2026-07-25: `claude-sonnet-5` 3 $/1M input · 15 $/1M output (intro 2 $/10 $
hasta 2026-08-31). Coste por extracción: fragmento de chat ~0,01–0,05 $; notas de reunión largas
~0,10–0,15 $. A uso ocasional (10–20 extracciones/mes): **< 0,50 €/mes**; la recarga mínima de la
API (5 $) cubre ~1 año. `claude-haiku-4-5` sería ~3× más barato pero peor detectando decisiones
implícitas y acuerdos verbales → descartado como default.

Implicaciones de diseño:

- **Feature-flag**: la extracción in-app (UI "Paste source" + `POST /api/v1/extractions`) solo se
  activa si `ANTHROPIC_API_KEY` está configurada. Sin key: UI oculta, endpoint responde
  `feature_disabled`. Ninguna otra parte del sistema depende de la key.
- **Sin Batch API** (asíncrono, incompatible con el flujo interactivo pegar→revisar) y **sin
  prompt caching** (TTL 5 min nunca acierta con uso esporádico). Reevaluar solo si el volumen
  cambia de orden de magnitud.
- **Límite honesto de input en v1** (~25–30k caracteres, con error claro y guía de trocear);
  la cola para transcripciones de 1 h queda en fase posterior.

## 6. Captura (el factor crítico: si registrar cuesta, no se registra)

### 6.1 CLI `dex` (interfaz de humanos Y agentes; sin MCP en v1)

- El comando por defecto es capturar: `dex "<statement>" -t workaround --review-by 2026-09-01 -w "..." --link PR#470`.
- Subcomandos: `add` (implícito), `ls`, `search`, `show`, `open`, `id`, `event` (+ atajos
  `consequence`, `reaffirm`), `link` (auto-detección: PR#, SHA, AB#, URL, meeting:, --excerpt),
  `relate`, `supersede` (3 escrituras, 1 comando), `retro` (fase 2), `export`, `login/token/use`.
- Contexto cero-fricción: `.dex.toml` commiteado en cada repo → `dex "..."` sin `-p`.
- Unidad de trabajo *(2026-12-04)*: `dex add --unit <ref>` (`284996`, `AB#284996`, la URL del
  work item o un slug) y `--unit-verified`; sin `--unit`, el CLI envía la rama actual (leída de
  los ficheros de git, también en un worktree) y el servidor la deduce con el tipo del proyecto
  (`feat/284996-login` → `284996`; `feat/login-rate-limit` → `login-rate-limit`). Solo valen
  ramas `<tipo>/<slug>` de un nivel con `feat|fix|chore|docs|refactor|test|perf`: `main`,
  `release/…` o `dependabot/…` no dan nada. `dex add` imprime la unidad que quedó y de dónde
  salió, o avisa de que no hay. `dex unit DEC-n <ref>` la fija o corrige; con token de agente,
  solo en borradores.
  El tipo no va en `.dex.toml`: vive solo en el proyecto, que es lo que valida el servidor.
- Contrato programático: `--json` con `schema_version`, exit codes estables (0/1/2/3/4 + código
  propio para "duplicado detectado"), `--no-input` sin TTY, `Idempotency-Key` en toda mutación.
- Mutaciones compuestas contra funciones SQL vía RPC (transacción real) — nunca multi-request.
- Snippet para CLAUDE.md de repos cliente (bidireccional — el payoff diario):
  registrar decisiones al tomarlas (`dex add` → nace draft), **leer antes de tocar** áreas con
  decisiones (`dex search`) y citar `DEC-nn` en PRs/commits.

### 6.2 Extracción IA in-app (feature-flag, ver §5)

Pegar texto → `capture_source` → `claude-sonnet-5` con structured outputs (schema Zod en
`@decis/core`: statement, type, context, alternatives, participants, counterparty, occurred_at_hint,
review_hint, supporting_quotes verbatim, confidence 0–1) → `decision_candidate` pending → inbox
master-detail con la fuente siempre visible, keyboard-first → Confirm / Edit / **Merge into
existing** (la candidata se vuelve evento de una decisión existente — el camino del caso
idempotencia) / Discard con razón.

Anti-atasco (crítica de adopción): candidatas `low` auto-descartadas a 7 días; `pending` expiran a
14 días (estado recuperable, resumidas en digest); cap top-N por fuente; purga del raw a 30 días
desde el submit, resueltas o no. Privacidad: redacción PII **por defecto** (opt-out), aviso "this
text will be sent to Anthropic", modo process-without-storing para reuniones con terceros.

### 6.3 Skill `dex-extract` — extracción vía suscripción, coste cero *(añadido 2026-07-25)*

Para el operador con Claude Code (en la práctica, quien pega los transcripts): una skill del
harness que replica la vía (b) sin API:

1. Pegar el chat/notas en la sesión de Claude Code (o pasarla como fichero).
2. El agente aplica **el mismo prompt de extracción** del diseño (mantenido en la skill,
   sincronizado con `@decis/core` — misma definición de "decisión", mismos campos).
3. Por cada candidata: `dex add "<statement>" --draft -t <type> --date <occurred_at_hint>`
   + `dex link <id> --excerpt -` (las citas verbatim como evidencia `chat_excerpt`).
4. Las capturas entran por la vía de agente: nacen `draft`, aparecen en la cola de triage, y la
   revisión humana ocurre en la app exactamente igual que con el inbox.

Diferencia operativa con la vía (b): no usa `capture_source`/`decision_candidate` (no hay API que
persista el job) — usa el camino agente estándar (draft + triage). La dedupe la hace el CLI
(exit code de duplicado → el agente convierte la candidata en `dex event` sobre la existente).

### 6.4 Formulario manual y retro

Quick-add omnipresente (⌘J, un campo obligatorio, toast con copy-link — el permalink pegable ES
parte del gesto). Detalle = formulario de curaduría (cabecera editable genera `clarified`
automático). Retrospectiva: v1 = `dex add --date` + `dex event` (cubre el backfill);
`dex retro` compuesto + wizard UI en fase 2. Cuarta vía (fase 3): Teams message extension →
`POST /api/v1/extractions`; share-links read-only por decisión (token expirable) para contrapartes
externas sin cuenta; permalink pegado en Teams como ritual barato de validación (👍 → `reaffirmed`).

## 7. Arquitectura técnica

- **Monorepo Bun**: `apps/web` (Next.js: dashboard + API) + `packages/core` (Zod, enums, tipos,
  `parseEvidenceRef()` — cero deps de Supabase/Next) + `packages/cli` + `packages/api-client`.
- **Datos**: Supabase JS (HTTP) en el 100% del runtime — cero drivers TCP (la clase de bug del
  pooler desaparece; la HARD RULE drizzle-pooler ni aplica). Queries complejas como funciones SQL
  `SECURITY INVOKER` vía `rpc`. Migraciones: `supabase` CLI, SQL plano (RLS/triggers primera
  clase); `supabase gen types` regenerado y diff-eado en CI. drizzle-kit descartado también en tooling.
- **Tenancy/RLS**: `workspace_id NOT NULL` denormalizado en toda tabla + helper
  `has_workspace_role(ws, min_role)` SECURITY DEFINER con `search_path` pinneado;
  `(select auth.uid())`, `TO authenticated`, índices por `(workspace_id, …)`. Fixes de la crítica:
  `user_profile` legible solo si se comparte workspace (`shares_workspace`); `workspace_member`
  SELECT para rol ≥ member (los members ven a su equipo); `capture_source`/candidatas con SELECT
  min member (viewer no ve raws). **Tests de RLS en CI** (matriz rol × tabla × cross-workspace) —
  con un solo mantenedor es la única garantía.
- **Mutaciones**: Server Actions (Zod de `@decis/core` → server client → RPC → `revalidatePath`).
  Columnas derivadas (`status`, `status_changed_at`, `decided_at`, `number`) protegidas por
  column-grants/trigger — solo escribibles por `apply_decision_event`/recompute. Numeración por
  trigger BEFORE INSERT con row-lock.
- **API del CLI**: Hono montado en `app/api/v1/[[...route]]/route.ts` (runtime Node). Middleware:
  PAT (hash sha256, prefijo identificable) → JWT Supabase efímero **con scopes como claim,
  verificados TAMBIÉN en policies** (`auth.jwt()->'scopes'`) — olvidar un check en un handler no
  escala privilegios. Verificar día 1 que el proyecto Supabase expone el legacy JWT secret; plan B
  documentado como ADR (clave propia third-party auth o capa service-role con authz central).
  Rate limit fixed-window en Postgres (60 req/min; 10 req/min extractions).
- **Auth**: Supabase Auth — email + OAuth Google y Microsoft (tenant common; el equipo vive en
  Teams). Invitaciones con token_hash + enlace copiable; inserción de membership con admin client.
- **Evidencia**: enlaces profundos + `parseEvidenceRef()`; hidratación de título/estado vía API de
  GitHub/ADO solo fase 2, nunca requisito.
- **Export/backup como feature v1** (el valor es memoria a largo plazo): `dex export` + endpoint
  por workspace → JSONL + un markdown estilo ADR por decisión (timeline incluido; legible sin la
  app — neutraliza lock-in) + GitHub Action semanal de `pg_dump` a storage propio (R2/B2, retención N).
- **Entornos**: local (supabase Docker) + **un** proyecto cloud de producción en plan Pro
  (~25 $/mes: backups diarios desde el día 1 — free tier no tiene backups y se pausa por
  inactividad). Staging solo cuando duela; previews de Vercel contra local/producción-demo.
- **Realtime: no en v1.** `revalidatePath` + navegación cubren la frescura a esta escala.
- **Digest semanal push por Teams incoming webhook** (fase 2): tarjeta con overdue / challenged /
  inbox pendiente / drafts de agente, con permalinks. Es el ÚNICO canal push fiable — Health sin
  push es un dashboard que nadie abre. Evento `review_extended` para la acción "Extend".

## 8. UI (resumen; wireframes en `research/ui.md`)

| Vista | Pregunta que responde |
|---|---|
| Project Timeline (default) | "¿Qué decidimos sobre X? ¿Qué se movió esta semana?" — filas de 2 líneas (identidad + último evento), filtros en URL (vista filtrada pegable), hover-preview |
| Decision Detail | "¿Por qué, quién, con qué base, qué se descartó, qué pasó después?" — 3 capas: cabecera estable / rail de evidencia+relaciones / hilo cronológico con composer. Permalink prominente |
| Inbox candidatas | "¿Qué se decidió en ese chat que no está registrado?" — master-detail, fuente visible, keyboard-first, dedupe sugerida |
| Triage de agentes | drafts de capturas de agente, bulk, promoción 1-clic |
| Health / Impact | "¿Qué está en riesgo y dónde está mi munición con recibos?" — workarounds vencidos, challenged sin resolver, consequences 90d, acuerdos rancios, conflictos; acción correctora inline + "Copy as summary" (markdown pegable en Teams) |
| Home workspace | feed cross-proyecto de eventos por día |
| ⌘K | búsqueda global que indexa TAMBIÉN evidencia ("PR #470" encuentra la decisión) |

Requisitos no negociables: estado = forma + texto + color (nunca solo color); teclado completo;
dark mode por tokens semánticos con variantes `dark:` explícitas en badges (gotcha twMerge);
`prefetch={false}` en filas de listas (gotcha prefetch storm); ARIA (feed/articles, aria-live).

## 9. Fasificación (gates por evidencia de uso, no por calendario)

- **F0 — contrato**: este documento + `@decis/core` con los enums/IDs/tokens de §3. Hecho al scaffold.
- **F1 — walking skeleton (2-3 semanas)**: auth + invitación por enlace; 1 workspace, proyectos;
  quick-add + timeline + detalle (eventos + evidencia + relaciones); `dex add/show/link/search/event`
  con PAT pegado a mano; export básico + pg_dump action. **Sin API de Anthropic.**
  **Día 1: backfill de los 3 casos de Casara** como contenido semilla — el sistema nace con su
  mejor demo dentro.
- **F2**: skill `dex-extract` (extracción vía suscripción) + cola de triage de agentes;
  `dex retro`/`supersede`; dedupe trgm + solape de evidencia; digest semanal Teams webhook;
  sección "Decisions this week" para el informe semanal; aging del inbox.
  **Extracción in-app solo si/cuando el equipo la pida**: key de API (5 $ crédito) + flag.
- **F3**: Health completo; Teams message extension; share-links externos; import de ADRs;
  ⌘K completo; hidratación de evidencia; pgvector si se cumple el criterio de §3.
- **KPI kill-switch** (4-6 semanas tras F1): *capturas por persona ≠ operador*. Si ~0 → congelar
  inversión en superficies multi-usuario y doblar en captura vía agentes (que funciona aunque el
  equipo no escriba).

## 10. Riesgos aceptados y vigilados

1. **Mono-escritor de facto** (el PO no instalará un CLI): mitigado por vía Teams (F3), permalinks
   como ritual, share-links, y el KPI kill-switch. Asumido: el sistema es valioso incluso mono-escritor
   si los agentes leen y citan.
2. **Puente PAT→JWT depende del legacy JWT secret de Supabase**: verificación día 1 + plan B como ADR.
3. **Privacidad de transcripts** (PII de leads/terceros hacia Anthropic): redacción por defecto,
   aviso explícito, process-without-storing, redacción retroactiva (`redact_*`). Si se procesan
   datos de clientes reales de forma habitual: DPA/ZDR antes de escalar el uso.
4. **Un solo mantenedor**: tests de RLS en CI, export legible sin la app, backups automatizados,
   y alcance v1 deliberadamente pequeño son las defensas estructurales.

## 11. Estado de ejecución

- [x] Nombre del producto/repo: **Dex** (decidido 2026-07-25).
- [x] Scaffold F0 (2026-07-25): monorepo Bun (`@dex/core` + stubs `@dex/cli`/`@dex/api-client`),
      el contrato de §3 como código en `packages/core` (enums, `recomputeStatus` de referencia
      con los 3 casos de casara como spec compartida con el futuro SQL, ids, tokens,
      `parseEvidenceRef`, schemas Zod — 31 tests verdes), migración
      `20260725120000_tenancy.sql` (tenancy + grants explícitos + RLS) aplicada desde cero en
      local y `supabase/tests/rls_tenancy_test.sql` con la matriz de aislamiento en **PASS**,
      CI (`ci.yml`: lint/typecheck/test + db start + test RLS). Nota aprendida: la imagen local
      de Supabase no aplica default privileges a `authenticated` — los GRANTs por tabla van
      explícitos en la migración (el GRANT es el techo, RLS el filtro; sin INSERT sobre
      `workspace`: creación solo vía RPC).
- [x] Revisión adversarial del scaffold (2026-07-25, 3 lentes: contrato/SQL-RLS/higiene,
      29 hallazgos — todos aplicados): `recomputeStatus` ordena por INSTANTE (`Date.parse`,
      no comparación de strings — con offsets divergía del timestamptz de SQL), cortocircuito
      de `merged`, resolución de cadenas de retracción, refines condicionales
      (retracted→target, review_extended→fecha), `initialStatus` default `draft` (lado seguro
      para agentes), parser de evidencia endurecido (dígitos ambiguos → null, fechas imposibles
      → null), **column-grants** en la migración (decision_seq/created_by/token_hash/accepted_*
      inalcanzables desde clientes), sin INSERT directo de membership (solo RPC/invitación),
      trigger de signup saneado (metadata hostil no rompe el alta), EXECUTE pinneado en helpers,
      índice de invitaciones case-insensitive, tipos de bun por paquete. Matriz RLS ampliada con
      negativos de UPDATE/DELETE/INSERT + anon + RPC sin auth. Estado final: 38 tests verdes,
      migración desde cero + RLS **PASS**.
- [x] **F1 — walking skeleton** (2026-07-26, commit `c1065fe`): migración de dominio
      (`decision`, `decision_event` append-only, `evidence`, participantes con
      `external_party`, relaciones, inbox de captura) con `recompute_decision_status`
      espejo del reference TS y su propio suite de comportamiento
      (`supabase/tests/domain_behavior_test.sql`, que re-ejecuta el spec de `@dex/core`
      con INSERTs reales); RPCs `supersede_decision`/`merge_decision`/`redact_*`/
      `emit_review_due`; app Next.js (auth, shell, timeline con filtros en URL, detalle en
      3 capas con composer, quick-add, permalink uuid); API `/api/v1` en Hono (PAT→JWT con
      scopes, rate limit, idempotencia, dedupe 409, export JSONL/markdown); CLI `dex` con
      envelope `--json` y exit codes estables (5 = duplicado, la clave para agentes);
      **backfill de los 3 casos de casara** como semilla (DEC-1..DEC-6, con el
      `conflicts_with` entre el drop del constraint y el acuerdo del CRM, y las dos cadenas
      de supersede).
- [x] **F2 — captura asistida**: skill `dex-extract` (extracción por sesión de Claude, sin
      API key, mismo contrato que la vía in-app), cola de triage de drafts de agente
      (promoción = gesto humano), digest semanal (markdown + webhook de Teams opcional)
      tras `CRON_SECRET`, con `vercel.json` declarando el cron.
- [x] **F3 — superficie de equipo**: Health (workarounds vencidos, challenged, consecuencias
      90d, decididas sin evidencia, conflictos, acuerdos rancios) con acciones inline y
      "Copy as summary"; share-links de solo lectura para contrapartes sin cuenta;
      importador de ADRs; ⌘K que encuentra también por referencia de evidencia.
- [x] Verificación e2e (2026-07-26): lint limpio, typecheck 4/4, 136 tests, `next build`,
      3 suites SQL en PASS, y smoke real CLI→API→BD (crear, idempotencia, dedupe 409,
      eventos, export, exit codes 0/1/3/4/5). Hallazgo corregido en el smoke: el trigger
      append-only bloqueaba también el DELETE en cascada, dejando las decisiones
      imborrables incluso para admin/service-role (migración `20260726090000`).
- [x] **Revisión adversarial final** (2026-07-26, commit `9564b82`): 5 lentes
      (seguridad, contrato, corrección, integridad de la vista, operación) con cada
      hallazgo verificado por un refutador independiente — 44 confirmados de 51, todos
      aplicados. El grave: **un token de agente podía promocionar su propia captura**
      (el gate de draft solo existía en la creación; añadiendo un evento transicional se
      saltaba el triage) — cerrado en el handler *y* con policy RLS restrictiva, para que
      olvidar el check no vuelva a escalar privilegios. Otros de calado: el export
      truncaba silenciosamente los hijos pasado el max-rows de PostgREST (una copia de
      seguridad incompleta que parece completa); `supersede_decision` resucitaba
      decisiones terminales y admitía ciclos; el shape de `relations` no coincidía con lo
      que lee el CLI; carrera de idempotencia; "Revalidate" no limpiaba nunca el
      vencimiento; `vercel.json` en la raíz nunca habría registrado el cron.
- [x] **Identidad visual + canvas de relaciones** (2026-07-26, commit `cc1049b`): la UI pasa
      de gris por defecto a un lenguaje de ARCHIVO derivado del propio dominio — papel con
      pauta, expediente y fecha en la marginalia, tintas archivísticas por estado, y un
      SELLO sobreimpreso reservado a los registros cerrados (el único elemento ruidoso);
      las retracciones se tachan como erratas. Newsreader para el registro, Geist para el
      chrome, JetBrains Mono para los expedientes; claro primario, oscuro derivado.
      Rediseñadas todas las superficies. **Canvas nuevo** `/{ws}/canvas` con React Flow +
      dagre: fichas de archivo y aristas distinguibles sin depender del color
      (`supersedes` sólida con flecha, `depends_on` discontinua, `conflicts_with` doble en
      tinta roja y SIN flecha por simétrica, `reinstates` punteada), filtros en la URL y
      lista textual de relaciones para quien no use ratón. Defectos encontrados MIRANDO
      las pantallas: los embeds de FK compuesta devolvían PGRST200 y `?? []` los convertía
      en secciones vacías (Health sin consecuencias ni conflictos, digest sin
      consecuencias — en silencio desde el día uno); los badges de estado salían sin color
      en toda la app; el script de tema disparaba un error de React.
- [x] **Guardas de los embeds + revisión adversarial de la iteración visual** (2026-07-26):
      los embeds de PostgREST que usa la app viven ahora en un solo sitio (`lib/embeds.ts`,
      importado por Health y el digest) con dos suites que los ejercitan de verdad —
      `embeds.test.ts` contra el PostgREST real y `supabase/tests/embeds_test.sql`, que fija
      las FK compuestas y los dos nombres de constraint que la consulta de conflictos lleva
      escritos. Comprobado por mutación: al reescribir el embed en la forma antigua, el test
      falla. Después, 5 lentes adversariales (datos, contrato-UI, canvas, visual, regresión)
      con un refutador independiente por hallazgo: 21 hallazgos, 15 confirmados, 6 refutados
      con reproducción. Lo aplicado, por orden de daño:
      **(1)** la marginalia — la firma del rediseño — estaba a 2,36:1 sobre papel (49 de 92
      elementos de texto del timeline por debajo de AA) y el sello a 3,96:1 por atenuar la
      tinta dos veces; tintas corregidas y sello a alfa plena: 0 elementos por debajo de AA
      medidos en timeline y ficha, en claro y oscuro.
      **(2)** el banner "esta decisión fue reemplazada" solo seguía la cadena si el estado
      era exactamente `superseded`, pero `supersede_decision` registra linaje contra
      cualquier terminal sin re-transicionarlo (§4.6): un registro `reverted` con sucesora
      viva decía "nothing replaces it" dos dedos por encima del rail que la nombraba. Y
      atribuía al final de la cadena el verbo del primer salto ("superseded by" la decisión
      con la que se fusionó dos saltos después). Cubierto por `current-decision.test.ts`,
      también verificado por mutación.
      **(3)** la regla de revisión vencida vivía duplicada y divergente: Health perdonaba la
      revalidación posterior a la fecha y el timeline no, así que el botón "Revalidate" no
      podía apagar nunca la marca que él mismo ofrecía apagar. Ahora es una sola regla en
      `@dex/core` (`isReviewOverdue` + `latestRevalidation`, 10 tests) que consumen las tres
      vistas y el digest; comprobado en vivo con una decisión desechable: las tres coinciden
      antes y después de revalidar.
      **(4)** Health y el digest citaban consecuencias RETRACTADAS — literalmente el texto
      que la ficha tacha como errata, en el markdown que se pega en Teams. Verificado en vivo
      insertando y retractando: 3 → 2 y el cuerpo desaparece.
      **(5)** el canvas era solo-ratón (Enter sobre una ficha enfocada seleccionaba pero no
      abría el panel), las aristas se anunciaban como "Edge from <uuid> to <uuid>", y la capa
      de etiquetas competía a z-index 4 contra el 1000 que React Flow da a la ficha
      seleccionada, cortando las palabras a media letra.
      **(6)** el flujo de invitación se quedó fuera del rediseño: CTA a 1,02:1 sobre el papel
      nuevo, es decir un botón que dejaba de existir como forma.
      **(7)** el panel de captura rápida se quedaba pegado al acuse de recibo de la captura
      anterior hasta recargar (vive en el layout y sobrevive a la navegación).
      Refutados con prueba, y por tanto NO tocados: el merge como quinta arista del canvas
      (§3 congela el vocabulario a cuatro y §4.4 define el merge como redirección), quitar el
      foco de las aristas (es la paridad de teclado del clic), y el glifo de estado en ⌘K.
- [x] **Repositorio publicado** (2026-08-07): `adonay1991/dex`, privado, para poder trabajar
      el proyecto desde dos máquinas. Con ello, **primera ejecución de
      `.github/workflows/ci.yml` en la vida del proyecto** — y roja en los dos jobs, por una
      causa común: ninguno siembra la base de datos que exigen `supabase/tests/embeds_test.sql`
      (guarda en la línea 67) y `apps/web/src/lib/embeds.test.ts` (línea 62), dos guardas
      escritas para abortar antes que pasar en verde sobre una base vacía. El fallo es del
      workflow, no del producto: las suites de RLS y de dominio pasan, y `bun run ci:local`
      sigue verde en local. Lección: un CI que nunca se ha ejecutado no es un CI que
      funcione — es una hipótesis.
- [x] **CI en verde** (2026-08-07, PR #1, run `31173527475`): `checks` en 51 s y `db` en
      2 min 39 s. El job `db` levanta el stack completo (`supabase start`, no `supabase db
      start` — `embeds.test.ts` necesita PostgREST, no solo Postgres), siembra y ejecuta
      allí las dos guardas que afirman contra filas reales; `checks` se queda con lo que no
      necesita base de datos. El obstáculo que se había dado por bueno no existía:
      `scripts/dev-seed.sh` **sí** es reutilizable en CI, porque el runner tiene Docker, el
      nombre `supabase_db_dex` lo deriva la CLI del `project_id` en cualquier máquina, y el
      propio script genera `apps/web/.env.local` llamando a `dev-env.sh` cuando falta. Lo
      que hubo que cambiar fue la otra mitad, y no estaba en el diagnóstico: la guarda de
      embeds se colgaba de `CI`, que GitHub pone en **todos** los jobs, así que exigía una
      base de datos al job que por diseño no la tiene — ahora se cuelga de
      `DEX_REQUIRE_DB`, que pone quien la provee.
      Corolario de la lección anterior: el verde tampoco se da por bueno solo. Se leyó el
      log del job antes de declararlo — el seed crea el usuario, las cuatro suites SQL
      pasan y `test:embeds` ejecuta 7 pruebas contra PostgREST, que es lo contrario de un
      salto silencioso.
- [x] **Unidad de trabajo obligatoria** (2026-12-04, propuesta C7): migración
      `20261204100000_work_unit.sql` (enum, `project.work_unit_kind`, columnas en `decision`,
      trigger `guard_decision_work_unit` y permisos por columna), `@dex/core/work-unit`
      (normalización y deducción por rama, mismas formas que el SQL), API (`workUnit`/`branch`/
      `workUnitVerified` en el alta, `PUT /decisions/:id/work-unit`), CLI (`--unit`,
      `--unit-verified`, rama automática, `dex unit`, línea en `dex show`) y panel (campo en el
      alta rápida y en la corrección del registro, columna en la ficha, triaje que solo
      promociona borradores con unidad y selector del tipo al crear un proyecto). Las semillas
      usan su clave como slug: los work items reales de esos casos no están a mano e inventar
      números pasaría por reales. Pruebas: bloque nuevo en `domain_behavior_test.sql`,
      `work-unit.test.ts` en core, ocho casos del CLI y `work-unit.db.test.ts`, que recorre la
      API contra la base sembrada (script `test:api-db`, también en el job `db` del CI).
- [ ] **Los 6 hallazgos de seguridad de casara aplazados el 09-07** siguen sin revisar: su
      condición de revisión venció y por eso Salud abre con 3 deudas vencidas. Es
      contenido, no código.
- [ ] **Si se importan los 18 ADRs de casara**: ninguno lleva fecha y el importador cae en
      `mtime`, así que los 18 aterrizarían el mismo día. Habría que derivar la fecha del
      primer commit de git de cada fichero antes de importarlos.
- [ ] Acciones del operador antes del despliegue real: ver `docs/OPERATOR.md` §3
      (proyecto Supabase cloud + Pro, Vercel, OAuth Microsoft/Google, webhook de Teams,
      `ANTHROPIC_API_KEY` si se quiere extracción in-app). El repo remoto ya está hecho.
