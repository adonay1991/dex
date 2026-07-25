# Sistema de registro de decisiones — Arquitectura de información y concepto de UI

Stack asumido: Next.js App Router (Server Components primero), shadcn/ui + Tailwind v4, Supabase Auth/Postgres/RLS, Bun. Copy de UI en inglés; nombres de entidades en inglés. Nombre de trabajo del producto en los wireframes: **Declog** (placeholder, no es una decisión).

---

## 1. Principios de experiencia (derivados del problema, no decorativos)

1. **Capture-first, curate-later.** Registrar una decisión nunca exige más de un campo obligatorio (título). Todo lo demás es curaduría posterior. Un registro imperfecto hoy vale más que un ADR perfecto que nunca se escribe. El sistema distingue `draft` (capturado, sin curar) de `decided` y lo hace visible sin castigar.
2. **El timeline es el producto; la decisión es un hilo, no un documento.** La cabecera de una decisión ("what was decided") es estable; todo lo demás es un feed append-only. La UI separa visualmente ambas capas siempre.
3. **Permalink como arma de conversación.** Cada vista está pensada para el momento "estamos discutiendo en Teams y pego el enlace". Copiar enlace es una acción de primer nivel en todas partes.
4. **La evidencia es un ciudadano de primera.** Un SHA, un PR o un fragmento de chat no es un adjunto: es lo que convierte "me suena que acordamos X" en "aquí está". La búsqueda global indexa evidencia (buscar "PR #470" encuentra la decisión).
5. **Estados nunca solo por color.** Icono/letra + label + color, siempre (accesibilidad y escaneo en proyector).

### Vocabulario del dominio (enums que la UI expone)

- `decision_status` (ciclo de vida, derivado del último evento de ciclo): `draft → proposed → decided → superseded | reverted`
- Overlays (flags derivados, coexisten con el status): `questioned` (hay `questioned` sin `clarified`/`revalidated` posterior), `review_due` (workaround con `review_by` vencido), `unverified` (cero evidencia)
- `decision_type`: `architecture` `product` `agreement` `workaround` `process` — badges de texto: `[ARCH] [PROD] [AGRM] [WKRD] [PROC]`
- `event_type`: `proposed` `decided` `clarified` `questioned` `consequence_observed` `revalidated` `superseded_by` `reverted` `note`
- `evidence_type`: `commit` `pull_request` `work_item` `chat_fragment` `meeting_note` `url` `document`
- `relation_type`: `supersedes` `depends_on` `conflicts_with`

Identidad legible: `DEC-<seq>` por proyecto. Permalink: `/{workspace}/{project}/d/{seq}` (p. ej. `/atlax/casara/d/18`), con forma corta pegable `casara#DEC-18`.

---

## 2. Mapa de navegación

```
App shell (persistente)
├─ Sidebar
│  ├─ Workspace switcher (top)          →  "Atlax ▾" · lista de workspaces + "Create workspace"
│  ├─ Home                              →  /{ws}                 actividad cross-proyecto
│  ├─ Inbox (badge: candidatas)         →  /{ws}/inbox           candidatas IA de todo el ws
│  ├─ Health (badge: riesgos)           →  /{ws}/health          impacto/salud cross-proyecto
│  ├─ PROJECTS
│  │  ├─ Casara                         →  /{ws}/casara          Timeline (vista por defecto)
│  │  │  ├─ Timeline (default)          →  /{ws}/casara
│  │  │  ├─ Decision detail             →  /{ws}/casara/d/{seq}  (permalink)
│  │  │  ├─ Health (scoped)             →  /{ws}/casara/health
│  │  │  └─ Project settings            →  /{ws}/casara/settings (tags, CLI token, integrations)
│  │  ├─ Drawbridge …
│  │  └─ + New project
│  └─ Settings (bottom, junto al avatar)→  /{ws}/settings        members, invitations, roles, billing
├─ Topbar
│  ├─ ⌘K  Global search / command palette   (omnipresente)
│  ├─ [+ Log decision]  quick-add           (omnipresente, atajo ⌘J o tecla `c`)
│  └─ User menu (theme, account, sign out)
└─ Rutas sin chrome: /join/{invite_token}, /login
```

Roles (workspace-level, vía RLS): `owner` `admin` `member` `viewer`. `viewer` ve todo, no escribe (útil para PO/integradores externos con acceso de lectura al hilo de un acuerdo).

---

## 3. Vista estrella: PROJECT TIMELINE (`/{ws}/{project}`)

**Pregunta que responde:** "¿Qué hemos decidido en este proyecto y qué se ha movido últimamente?" — y en reunión: "¿qué decidimos sobre X?" (filtro/búsqueda) y "recorre conmigo lo de esta semana" (orden por actividad).

Lista de **decisiones** (no de eventos) ordenada por `last_event_at` desc, agrupada por recencia (`Today / This week / Earlier`). Cada fila son exactamente 2 líneas — línea 1: identidad y qué es; línea 2: último evento (el "pulso"). Altura ~48px, densidad para escanear 30+ decisiones en un proyector.

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◧ Atlax ▾  │  ⌘K  Search decisions, evidence, people…          [ + Log decision ]   Adonay ▾  │
├────────────┼───────────────────────────────────────────────────────────────────────────────────┤
│ Home       │  Casara — Timeline                                        47 decisions · 3 drafts │
│ Inbox   3  │ ┌───────────────────────────────────────────────────────────────────────────────┐ │
│ Health  5  │ │ [Status ▾] [Type ▾] [Tag ▾] [People ▾] [More ▾]   ⚠ Questioned ×  ⌛ Due ×    │ │
│ ────────── │ │                                                    Sort: [Recent activity ▾]  │ │
│ PROJECTS   │ └───────────────────────────────────────────────────────────────────────────────┘ │
│ ● Casara   │  ── This week ──────────────────────────────────────────────────────────────────  │
│ ○ Drawbr.  │ ┌───────────────────────────────────────────────────────────────────────────────┐ │
│ ○ + New    │ │ DEC-141 [ARCH] ● DECIDED   Wave identity: one campaign per cohort, dates as   │ │
│            │ │                            attributes                                          │ │
│            │ │   last: superseded DEC-096 · PR #480 · 1d ago · Adonay      ev 2 · rel 1 · eng│ │
│            │ ├───────────────────────────────────────────────────────────────────────────────┤ │
│            │ │ DEC-018 [ARCH] ◌ SUPERSEDED  Drop unique(campaign, contact) on leads          │ │
│            │ │   last: consequence observed → idempotency restored in PR #470 · 2d ago       │ │
│            │ │         · Adonay                                          ev 4 · rel 2 · leads│ │
│            │ ├───────────────────────────────────────────────────────────────────────────────┤ │
│            │ │ DEC-139 [WKRD] ● DECIDED  ⌛ review by Aug 5   Move 6 prod automations to     │ │
│            │ │                            TASK_FINISHED (temporary)                           │ │
│            │ │   last: decided · 3d ago · Adonay + Francisco (PO)          ev 1 · rel 1 · ops│ │
│            │ ├───────────────────────────────────────────────────────────────────────────────┤ │
│            │ │ DEC-009 [AGRM] ● DECIDED  ⚠ QUESTIONED   CRM guarantees same-campaign        │ │
│            │ │                            idempotency on lead ingest (verbal, CRM team)      │ │
│            │ │   last: questioned "was this ever confirmed in writing?" · 2d ago · Adonay    │ │
│            │ │                                                          ev 1 · rel 1 · crm   │ │
│            │ ├── Earlier ────────────────────────────────────────────────────────────────────┤ │
│            │ │ DEC-096 [ARCH] ◌ SUPERSEDED by DEC-141   Campaign identity = date in name    │ │
│            │ │   last: superseded_by DEC-141 · 1d ago                     ev 3 · rel 1 · eng│ │
│            │ │ …                                                                             │ │
│            │ └───────────────────────────────────────────────────────────────────────────────┘ │
│ Settings   │   j/k navigate · Enter open · c capture · f filter · Space preview               │
└────────────┴───────────────────────────────────────────────────────────────────────────────────┘
```

Anatomía de fila y decisiones de diseño:

- **Línea 1:** `DEC-id` (monoespaciado, `tabular-nums`) + badge tipo + badge estado (● activo / ◌ terminal, color+forma+texto) + overlays (`⚠ QUESTIONED`, `⌛ review by <date>`, `∅ no evidence`) + título truncado a 2 líneas máx.
- **Línea 2 (el pulso):** `last: <event_type> <resumen corto> · <edad relativa> · <actor>`, y a la derecha contadores compactos `ev N · rel N · <primary tag>`. Es la línea que hace útil la vista en reunión: sin abrir nada ves que DEC-018 "explotó" hace 2 días.
- **Filtros** (Popover + Command por facet): multi-select de status, type, tag, participant; chips activos removibles en la barra; presets rápidos como toggles: `⚠ Questioned`, `⌛ Review due`, `∅ No evidence`, `Drafts`. Los filtros se serializan en la URL (`?status=decided&type=workaround`) → una vista filtrada también es pegable en un chat.
- **Sort:** `Recent activity` (default) · `Date decided` · `Created`.
- **Hover/Space → HoverCard preview:** "what was decided" completo + 3 últimos eventos, sin navegar. Clave para recorrer la lista en reunión sin perder el sitio.
- **Fila = enlace** (`<a>` real hacia el permalink; prefetch desactivado en filas — lección aprendida).
- Drafts capturados por CLI/quick-add aparecen intercalados con badge `DRAFT` atenuado, y un banner colapsable arriba: `3 drafts waiting for curation → Review`.

---

## 4. DECISION DETAIL (`/{ws}/{project}/d/{seq}`)

**Pregunta que responde:** "¿Por qué hicimos esto, quién lo decidió, con qué base, qué alternativas se descartaron — y qué ha pasado desde entonces?" Es la página que pegas en un chat para "volver allí y hablar con base".

Jerarquía en tres capas: **(A) cabecera estable** (qué se decidió — lo único que se edita in-place, con historial), **(B) rail de contexto** (evidencia, relaciones, metadatos), **(C) hilo cronológico** (append-only, nunca editable, con composer).

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│ ← Casara / Timeline                                  [ Copy link ]  [ Watch ]  [ ⋯ ]          │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│  DEC-018   [ARCH]   ◌ SUPERSEDED by DEC-142                          declog.app/atlax/casara/  │
│                                                                       d/18   [copy]            │
│  Drop unique(campaignId, contactId) constraint on leads                                        │
│                                                                                                │
│  WHAT WAS DECIDED                                    │  DECIDED BY   Adonay · with CRM team    │
│  Remove the unique(campaignId, contactId)            │  DATE         Mar 12, 2026              │
│  constraint; duplicate leads per campaign are        │  TAGS         leads · ingest · crm      │
│  allowed at DB level.                                │  ─────────────────────────────────────  │
│                                                      │  EVIDENCE (4)            [ + Link ]     │
│  WHY (CONTEXT AT THE TIME)                           │  ◆ chat  Teams excerpt, Mar 2026        │
│  "96.5% of re-ingests are deliberate CRM             │  ◆ commit 163147b  drop constraint      │
│  re-sends" — premise later disproved (see            │  ◆ PR #470  restore idempotency         │
│  thread, Jul 23).                                    │  ◆ note  analysis: 0/554 pairs had      │
│                                                      │     ingest notification                 │
│  ALTERNATIVES CONSIDERED (2)                 [show]  │  ─────────────────────────────────────  │
│                                                      │  RELATIONS (2)           [ + Add ]      │
│                                                      │  ⇄ conflicts_with DEC-009               │
│                                                      │     CRM same-campaign idempotency       │
│                                                      │     agreement (verbal)                  │
│                                                      │  ⇄ superseded_by DEC-142                │
│                                                      │     Restore same-campaign idempotency   │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│  THREAD (5 events, oldest first)                       [ + Add event ▾ ] [ Question ]          │
│                                                        [ Mark superseded ]                     │
│  │                                                                                             │
│  ●─ PROPOSED · Mar 10, 2026 · Adonay                                                           │
│  │   Constraint blocks CRM re-ingestion flows; proposal to drop it.                            │
│  │   ▸ evidence: Teams excerpt                                                                 │
│  ●─ DECIDED · Mar 12, 2026 · Adonay                                                            │
│  │   Dropped in commit 163147b. Premise: 96.5% of duplicate pairs are deliberate CRM sends.    │
│  ●─ QUESTIONED · Jul 22, 2026 · Adonay                                                         │
│  │   Duplicate leads reported in prod. Was the 96.5% premise ever verified?                    │
│  ●─ CONSEQUENCE OBSERVED · Jul 23, 2026 · Adonay                                               │
│  │   Premise disproved: 0/554 historical pairs came from CRM (all internal flows). A verbal    │
│  │   same-campaign idempotency agreement with the CRM team existed and was never recorded      │
│  │   → now DEC-009. Idempotency restored.                                                      │
│  │   ▸ evidence: PR #470 · analysis note                                                       │
│  ●─ SUPERSEDED BY DEC-142 · Jul 23, 2026 · Adonay                                              │
│                                                                                                │
│  ┌──────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ Add to the thread…            [Event type: note ▾]  [Attach evidence]        [ Post ]    │  │
│  └──────────────────────────────────────────────────────────────────────────────────────────┘  │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Decisiones de diseño:

- **Permalink prominente:** URL visible + `[Copy link]` en la esquina superior (y `⌘⇧C` copia la forma corta `casara#DEC-18`). Copiar dispara un toast `Link copied — paste it in the chat.`
- **La cabecera es la única zona editable** ("What was decided", "Why", "Alternatives"); cada edición genera un evento `clarified` automático en el hilo (la append-only-ness no se negocia, tampoco para la cabecera).
- **Acciones del hilo** con semántica, no un textarea genérico: `+ Add event ▾` (menú: clarified / consequence observed / revalidated / note / reverted), `Question` (crea `questioned` y activa el overlay), `Mark superseded` (diálogo: elegir/crear la decisión sucesora; crea `superseded_by` aquí y la relación `supersedes` allí, simétrica y atómica).
- **Evidencia:** `[+ Link]` abre un input único inteligente: pegas una URL de GitHub/ADO y detecta tipo (PR/commit/work item) y trae título; pegas texto plano y ofrece guardarlo como `chat_fragment`/`meeting_note` con fecha. Fricción mínima: pegar y Enter.
- **Workarounds:** si `type=workaround`, la cabecera muestra un bloque propio: `TEMPORARY — review by Aug 5, 2026 · Real fix: [link/decision]`. Vencido → banner ámbar arriba del hilo: `Review overdue by 3 days. Revalidate, supersede, or extend.` con las tres acciones inline (así DEC-139 no se convierte en permanente por inercia).
- **Relaciones renderizadas con dirección y consecuencia:** `conflicts_with` sin resolver pinta un aviso en ambas decisiones. En DEC-018 el conflicto con DEC-009 es exactamente el caso real: la decisión contradecía un acuerdo que nadie registró.
- **Estados terminales** (`superseded`, `reverted`): cabecera atenuada + banner superior `Superseded by DEC-142 → view current decision`, porque el 90% de quien aterriza aquí desde un enlace viejo quiere la verdad vigente a un clic.

---

## 5. INBOX de candidatas IA (`/{ws}/inbox`)

**Pregunta que responde:** "¿Qué decisiones se tomaron en ese chat/reunión que todavía no están registradas?" Convierte la vía de captura (b) en un flujo de revisión humana obligatoria: la IA propone, una persona confirma.

Entrada: `[+ Paste source]` (chat de Teams, notas de reunión, transcripción). Un job de extracción produce `candidates` con confianza. Layout master-detail: lista a la izquierda, revisión a la derecha con la fuente original siempre visible (la persona verifica contra el texto crudo, nunca confía en el resumen a ciegas).

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Inbox — AI candidates (3 pending)                    [ + Paste source ]   [ Dismiss all low ] │
├──────────────────────────────────┬─────────────────────────────────────────────────────────────┤
│ ▸ PENDING (3)                    │  CANDIDATE 2 of 3                    from "Teams · Jul 22"  │
│ ┌──────────────────────────────┐ │                                                             │
│ │ ● Move prod automations to   │ │  SOURCE EXCERPT (verbatim)                                  │
│ │   TASK_FINISHED              │ │  ┌───────────────────────────────────────────────────────┐  │
│ │   conf ████████░░ high (86%) │ │  │ [11:42] Adonay: CAMPAIGN_DAY_ENDED never fires, in    │  │
│ │   from: Teams · Jul 22       │ │  │ any env. Proposal: switch the 6 prod automations to   │  │
│ ├──────────────────────────────┤ │  │ TASK_FINISHED for now.                                │  │
│ │ ● Fix PER_No answer AND      │ │  │ [11:44] Francisco: ok, but temporary — I want the     │  │
│ │   condition to OR            │ │  │ real fix planned.                                     │  │
│ │   conf ██████░░░░ med (61%)  │ │  │ [11:45] Adonay: agreed, revisit in ~2 weeks           │  │
│ │   from: Teams · Jul 22       │ │  └───────────────────────────────────────────────────────┘  │
│ ├──────────────────────────────┤ │                                                             │
│ │ ● Callback automation left   │ │  EXTRACTED FIELDS (editable)         confidence: high (86%) │
│ │   inactive on purpose (?)    │ │  Title      [ Move 6 prod automations to TASK_FINISHED ]   │
│ │   conf ███░░░░░░░ low (34%)  │ │  Type       [ workaround ▾ ]   ← detected "for now",       │
│ │   from: Teams · Jul 22       │ │                                  "temporary"                │
│ └──────────────────────────────┘ │  Project    [ Casara ▾ ]                                    │
│                                  │  Statement  [ Switch the 6 production automations from     ]│
│ ▸ PROCESSED (12)          [show] │             [ CAMPAIGN_DAY_ENDED to TASK_FINISHED as a     ]│
│                                  │             [ temporary workaround; real fix to be planned.]│
│                                  │  Review by  [ Aug 5, 2026 ]    ← suggested from "~2 weeks"  │
│                                  │  People     [ Adonay ] [ Francisco (PO) ]                   │
│                                  │  Evidence   [x] Attach source excerpt as chat_fragment      │
│                                  │                                                             │
│                                  │  Similar existing decision found:                           │
│                                  │  ▸ DEC-131 "Automation triggers cleanup" (Jul 10)  [view]   │
│                                  │                                                             │
│                                  │  [ ✓ Confirm & create ]  [ Merge into existing… ]           │
│                                  │  [ Discard ▾ (reason) ]              ← / → prev / next      │
├──────────────────────────────────┴─────────────────────────────────────────────────────────────┤
│  n next · p prev · e focus fields · ⏎ confirm · m merge · x discard                            │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Decisiones de diseño:

- **Confianza** con barra + label textual (`high/med/low` + %), nunca solo color. Orden por confianza desc dentro de cada fuente. `low` colapsadas por defecto con acción bulk `Dismiss all low`.
- **Confirm** crea la decisión con evento `decided` (o `proposed`, seleccionable), adjunta el excerpt como `chat_fragment` automáticamente (checkbox marcado por defecto — la evidencia nace enlazada, caso CRM resuelto de raíz) y navega a la siguiente candidata sin salir del flujo.
- **Merge into existing…** abre un picker (Command) de decisiones del proyecto; el contenido de la candidata se convierte en un **evento** del hilo existente (tipo elegible: `clarified` / `consequence_observed` / `note`) con el excerpt como evidencia. Deduplicación asistida: el sistema muestra `Similar existing decision found` por similitud semántica antes de que confirmes un duplicado.
- **Discard** exige razón de un clic (`not a decision` / `duplicate` / `wrong project` / `other`) — alimenta la mejora del extractor.
- **Todo el flujo es operable solo con teclado** (revisar 10 candidatas tras una reunión debe costar 2 minutos).
- Procedencia siempre trazable: cada candidata conserva el `source` completo; el excerpt guardado como evidencia enlaza a él.

---

## 6. Vista IMPACTO / SALUD (`/{ws}/health`, y scoped `/{ws}/{project}/health`)

**Pregunta que responde:** "¿Qué está en riesgo, qué está caducando y dónde tengo la munición para la conversación 'os lo dije con base'?" Es la vista que abres antes de la reunión con el PO o con el equipo del CRM.

```
┌────────────────────────────────────────────────────────────────────────────────────────────────┐
│  Health — Atlax (all projects ▾)                                        [ Copy as summary ]    │
├────────────────────────────────────────────────────────────────────────────────────────────────┤
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐          │
│  │ QUESTIONED   │ │ REVIEW DUE   │ │ CONSEQUENCES │ │ NO EVIDENCE  │ │ CONFLICTS    │          │
│  │ open      2  │ │ overdue   1  │ │ last 90d  3  │ │ decided   4  │ │ unresolved 1 │          │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘ └──────────────┘          │
│                                                                                                │
│  ⌛ WORKAROUNDS PAST REVIEW DATE (1)                                                            │
│  ┌──────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ casara DEC-139  Move 6 prod automations to TASK_FINISHED     review was due Aug 5        │  │
│  │                 decided Jul 22 · real fix parked → DEC-140   [Revalidate] [Extend] [Open]│  │
│  └──────────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                                │
│  ⚠ QUESTIONED, AWAITING ANSWER (2)                                                             │
│  ┌──────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ casara DEC-009  CRM same-campaign idempotency agreement      questioned 2d ago · Adonay  │  │
│  │                 "was this ever confirmed in writing?"        open for 2 days      [Open] │  │
│  │ casara DEC-102  Retry budget per provider                    questioned 12d ago · —      │  │
│  └──────────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                                │
│  ▣ CONSEQUENCES OBSERVED — LAST 90 DAYS (3)             ← the "told you so, with receipts" list│
│  ┌──────────────────────────────────────────────────────────────────────────────────────────┐  │
│  │ casara DEC-018  Drop unique(campaign, contact)   → premise disproved, restored in PR #470│  │
│  │ casara DEC-096  Date-in-name campaign identity   → duplicates in prod, redesigned PR #480│  │
│  │ casara DEC-114  CAMPAIGN_DAY_ENDED trigger       → never fired in any env               │  │
│  └──────────────────────────────────────────────────────────────────────────────────────────┘  │
│                                                                                                │
│  ∅ DECIDED WITHOUT EVIDENCE (4)                                              [show] ─────────  │
│  ⇄ UNRESOLVED CONFLICTS (1)                                                  [show] ─────────  │
│  ◷ STALE AGREEMENTS — not revalidated in 6 months (2)                        [show] ─────────  │
└────────────────────────────────────────────────────────────────────────────────────────────────┘
```

Decisiones de diseño:

- Stat tiles arriba = agenda de la reunión en 5 números; cada tile filtra la página al hacer clic.
- Cada sección lista filas accionables **con la acción correctora inline** (`Revalidate` / `Extend` / `Open`): la vista no solo señala deuda, la deja saldar.
- **`Copy as summary`**: genera un resumen markdown pegable en Teams (títulos + permalinks + edades). La munición sale de la herramienta hacia donde ocurre la conversación.
- `Stale agreements` existe porque los acuerdos verbales (tipo `agreement`) caducan socialmente: si nadie los revalida, la vista los saca a flote antes de que muerdan.
- Ordenación dentro de cada sección: por antigüedad del riesgo (lo más vencido primero).

---

## 7. Home del workspace (`/{ws}`)

**Pregunta que responde:** "¿Qué ha pasado esta semana en todos los proyectos?" (vuelta de vacaciones, lunes por la mañana, onboarding de un compañero).

- Feed cross-proyecto de **eventos** (no decisiones) agrupado por día: `Jul 23 — casara DEC-018 · consequence observed · Adonay`. Cada ítem enlaza al hilo con anchor al evento (`/d/18#e-5`).
- Rail derecho: `Inbox: 3 candidates pending`, `Health: 5 items need attention`, mini-cards por proyecto (`Casara — 47 decisions · last activity 2h ago`).
- Filtro rápido `Only my mentions` (eventos donde participas o te citan).

---

## 8. Búsqueda global (⌘K) y quick-add (⌘J)

**⌘K — Command palette** (shadcn `Command` en `Dialog`), dos modos en un solo input:

- **Search:** indexa títulos, statements, cuerpos de eventos y **evidencia** (números de PR, SHAs, work items, texto de fragments). `PR #470` → `casara DEC-018 — evidence: PR #470 (restore idempotency)`. `idempot` → decisiones + eventos que lo mencionan. Resultados agrupados: `Decisions / Events / Evidence / People / Projects`, con badges de estado en línea.
- **Commands** (prefijo `>` o directamente): `Log decision`, `Paste source to Inbox`, `Go to Casara`, `Open Health`, `Copy link to current page`, `Toggle theme`.
- Responde a la pregunta transversal: "¿dónde está aquello de X?" sin saber en qué proyecto vive.

**Quick-add (⌘J, botón `[+ Log decision]` siempre visible, y tecla `c` en listas):** Sheet lateral, no página — no pierdes contexto.

```
┌ Log a decision ──────────────────────────────────┐
│ Title *      [ ______________________________ ]  │
│ Project      [ Casara ▾ ]   (defaults to current)│
│ Type         [ architecture ▾ ]                  │
│ What was decided (optional, one line is fine)    │
│ [ __________________________________________ ]  │
│ ▸ More: tags, people, evidence, review-by        │
│                     [ Save draft ]  [ Decided ✓ ]│
└──────────────────────────────────────────────────┘
```

- Un solo campo obligatorio. `Save draft` = capturado en 5 segundos, aparece en el timeline como `DRAFT` y en la cola de curaduría. `Decided ✓` crea el evento `decided` directamente.
- Paridad con la CLI: `declog add "..." -p casara -t workaround --review-by 2026-08-05` produce exactamente el mismo draft; el dashboard es donde se cura, no la única puerta de entrada.

---

## 9. Estados vacíos y onboarding (evitar el desierto del día 1)

Principio: **cada estado vacío es un formulario de arranque, no una ilustración.**

- **Workspace nuevo → wizard de 3 pasos:** (1) name workspace, (2) invite teammates (emails, rol por defecto `member`; skippable), (3) create first project.
- **Timeline vacío → "Backfill kit"** (el momento crítico; tres caminos accionables in situ):
  ```
  ┌─────────────────────────────────────────────────────────────────┐
  │            No decisions yet — let's fix that in 10 minutes      │
  │                                                                 │
  │  1 ▸ Log the 3 decisions you already argue about               │
  │      "Which recent decision do you wish was written down?"      │
  │      [ + Log the first one ]                                    │
  │  2 ▸ Paste a meeting or chat and let AI extract candidates     │
  │      [ Paste source → Inbox ]                                   │
  │  3 ▸ Import your existing ADRs (markdown)                      │
  │      [ Import ADRs ]                                            │
  │                                                                 │
  │  Working with AI agents? Wire the CLI:                          │
  │  $ bunx declog login && declog add "…" -p casara     [Copy]     │
  └─────────────────────────────────────────────────────────────────┘
  ```
- **Inbox vacío:** `Nothing to review. Paste a chat excerpt or meeting notes to try extraction.` + textarea inline (probar la feature sin fe previa).
- **Health vacío:** `All clear — no overdue reviews, open questions, or unevidenced decisions.` (el vacío aquí es el éxito; se celebra, no se rellena).
- **Ritual de la primera semana:** nudge dismissible en Home — `Team habit: end each meeting by asking "did we just decide something?" — logging takes 10 seconds (⌘J).` Un solo nudge, desactivable; el hábito se construye con fricción mínima, no con gamificación.
- **Onboarding de un invitado:** al aceptar la invitación aterriza en Home con un tour de 3 tooltips (Timeline → Detail → ⌘K) y un CTA `Read the 5 most recent decisions of <project>`.

---

## 10. Accesibilidad y modo oscuro (requisitos, no extras)

- **Tokens semánticos** en Tailwind v4 `@theme` (oklch), con par claro/oscuro por token: `--color-status-decided`, `--color-status-superseded`, `--color-status-questioned`, `--color-status-draft`, `--color-review-due`, más los estándar shadcn (`background/foreground/muted/accent/destructive/ring`). Dark mode por clase (`@custom-variant dark`), toggle en user menu + `prefers-color-scheme` como default, persistido por usuario.
- **Estado = forma + texto + color, siempre:** `● DECIDED` / `◌ SUPERSEDED` / `⚠ QUESTIONED` / `⌛ REVIEW DUE`. En dark, los badges suben lightness del texto y bajan la del fondo manteniendo contraste ≥ 4.5:1 (verificado con validador en CI de diseño). Nunca `dark:` implícito vía twMerge sobre variantes: variantes `dark:` explícitas en los badges (gotcha conocido).
- **Teclado completo:** `⌘K` palette, `⌘J` quick-add, `j/k/Enter/Space` en listas, `n/p/⏎/m/x` en Inbox, `Esc` cierra sheets/dialogs con focus-return. Skip link `Skip to timeline`. Focus visible con `--color-ring` (nunca `outline: none` sin reemplazo).
- **Semántica ARIA:** timeline de proyecto como `feed` de `article`s; hilo de decisión como lista ordenada con headings por evento (`h3` visualmente ocultos: `Consequence observed, July 23, by Adonay`); toasts y actualizaciones del feed en `aria-live="polite"`; iconos decorativos `aria-hidden`, contadores con label (`4 evidence items`, no `ev 4` a secas para lectores).
- **Motion:** transiciones de sheets/hover-cards bajo `prefers-reduced-motion: reduce` → sin animación, solo aparición.
- **Densidad accesible:** targets ≥ 40px de alto en filas pese a la densidad visual; truncados siempre con `title`/tooltip accesible; `tabular-nums` en IDs y fechas.

---

## 11. Mapa vista → pregunta del usuario (resumen)

| Vista | Pregunta que responde |
|---|---|
| Project Timeline | "¿Qué decidimos sobre X? ¿Qué se ha movido últimamente en este proyecto?" |
| Decision Detail | "¿Por qué hicimos esto, quién, con qué base, qué se descartó, y qué pasó después?" |
| AI Inbox | "¿Qué se decidió en esa reunión/chat que aún no está registrado?" |
| Health / Impact | "¿Qué está en riesgo, qué caducó, dónde está mi munición con recibos?" |
| Workspace Home | "¿Qué ha pasado esta semana en todos los proyectos?" |
| ⌘K Search | "¿Dónde está aquello de X? ¿Qué decisión toca el PR #470?" |
| Quick-add / CLI | (No responde: elimina la excusa de no registrar — captura en <10 segundos desde cualquier sitio) |

## 12. Mapeo a componentes shadcn/ui (para la fase de implementación)

`Sidebar` (shell + workspace switcher con `DropdownMenu`) · `Command`+`Dialog` (⌘K, pickers de merge/supersede) · `Sheet` (quick-add, paste-source) · `Badge` (status/type/overlays, variantes custom con `dark:` explícito) · `HoverCard` (preview de decisión en filas y en menciones `DEC-nn`) · `Popover`+`Command` (filtros facetados) · `Tabs` (Pending/Processed en Inbox) · `Card` (stat tiles de Health, project cards de Home) · `Alert` (banners superseded/review-overdue) · `Textarea`+`Select`+`DatePicker` (composer y campos de candidata) · `Toast/Sonner` (copy-link, confirmaciones) · `Avatar` (actores en eventos) · `Separator` (agrupadores temporales del timeline). El hilo de eventos y las filas del timeline son composiciones custom (border-l + dot markers), no componentes de catálogo.