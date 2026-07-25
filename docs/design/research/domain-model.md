# Modelo de dominio y schema — Sistema de registro de decisiones

## 1. Visión del modelo

El agregado raíz operativo es la **decisión**, que vive dentro de `workspace → project`. Una decisión NO es un documento: es una fila ligera + un **timeline append-only de eventos** que es la fuente de verdad de su historia, + **evidencia tipada** colgable de la decisión o de eventos concretos, + **relaciones** con otras decisiones. El estado (`status`) de la decisión es una **materialización derivada del último evento transicional**, mantenida por trigger: la máquina de estados vive en una única función Postgres y un evento cuyo tipo no sea legal desde el estado actual se rechaza en el INSERT.

Principios que gobiernan el schema:

1. **Captura mínima = 2 campos**: `project` + `title`. Todo lo demás es NULL-able o tiene default. El fast-path del CLI crea la decisión ya en `decided` con un solo evento (sin pasar por draft).
2. **Doble reloj en todo lo histórico**: `occurred_at` (cuándo pasó en el mundo real, backdatable — imprescindible para registrar en julio una decisión de marzo) vs `recorded_at` (cuándo se insertó, inmutable). Los tres casos de Casara son registros retroactivos; sin esta separación el modelo no los cubre.
3. **Append-only real**: `decision_event` no admite UPDATE ni DELETE (trigger que lanza excepción). Corregir = añadir otro evento.
4. **Participantes pueden ser externos**: el acuerdo con el equipo del CRM exige participantes sin `user_id` (nombre + organización). Un modelo "participante = usuario del sistema" no cubre el caso 1.
5. **Integridad polimórfica sin polimorfismo sucio**: la evidencia pinneada a un evento garantiza por FK compuesta que el evento pertenece a la misma decisión (`decision_event` expone `UNIQUE (id, decision_id)` y la evidencia referencia el par). Mismo truco con `workspace_id` denormalizado para RLS barata y para garantizar que las relaciones decision↔decision no cruzan workspaces.
6. **Las candidatas de IA no son decisiones**: viven en un inbox aparte (`decision_candidate`), no consumen numeración, y al confirmarse pueden (a) materializar una decisión nueva o (b) fundirse como evento/evidencia en una decisión existente (`merged`). El caso "pego un chat viejo y resulta que documenta una consecuencia de una decisión ya registrada" exige la vía (b).
7. **Permalink doble**: humano `/{workspace_slug}/{project_slug}/D-{number}` (numeración secuencial por proyecto, estilo ADR/issue) e inmutable `/d/{uuid}`. `D-41` es pegable en un chat de Teams y legible en voz alta.

---

## 2. Enums

```sql
CREATE TYPE workspace_role AS ENUM ('owner', 'admin', 'member', 'viewer');

CREATE TYPE decision_type AS ENUM (
  'architectural',  -- diseño técnico / arquitectura
  'product',        -- comportamiento de producto / negocio
  'agreement',      -- acuerdo con un tercero (CRM, proveedor, cliente)
  'workaround',     -- parche temporal consciente; casi siempre con review_by
  'process',        -- forma de trabajar (branching, releases, ownership)
  'other'
);

CREATE TYPE decision_status AS ENUM (
  'draft',       -- propuesta/incompleta, aún no vinculante
  'decided',     -- vigente
  'challenged',  -- cuestionada; vigente pero bajo sospecha
  'superseded',  -- reemplazada por otra decisión (terminal)
  'reverted'     -- deshecha sin reemplazo (terminal)
);

CREATE TYPE decision_event_type AS ENUM (
  'proposed',             -- nace como propuesta
  'decided',              -- se toma la decisión
  'clarified',            -- se precisa alcance/condiciones; no cambia validez
  'noted',                -- anotación libre (flecos, contexto, correcciones)
  'implemented',          -- se ejecutó en el mundo (PR mergeada, deploy)
  'consequence_observed', -- afloró un gap/trade-off/efecto (bueno o malo)
  'challenged',           -- alguien cuestiona formalmente su validez
  'reaffirmed',           -- revisada y confirmada como vigente
  'superseded',           -- reemplazada (auto-emitido al crear la relación supersedes)
  'reverted',             -- deshecha
  'review_due'            -- SISTEMA: venció review_by (deuda/workaround caducado)
);

CREATE TYPE actor_kind AS ENUM ('user', 'agent', 'system');

CREATE TYPE participant_role AS ENUM ('decider', 'consulted', 'informed', 'affected');

CREATE TYPE evidence_kind AS ENUM (
  'commit', 'pull_request', 'work_item', 'chat_excerpt', 'meeting', 'url', 'document'
);

CREATE TYPE evidence_provider AS ENUM (
  'github', 'azure_devops', 'teams', 'slack', 'email', 'other'
);

CREATE TYPE decision_relation_type AS ENUM ('supersedes', 'depends_on', 'conflicts_with');

CREATE TYPE capture_channel AS ENUM ('cli', 'dashboard', 'extraction', 'api');

CREATE TYPE capture_source_kind AS ENUM (
  'chat_paste', 'meeting_notes', 'agent_session', 'document'
);

CREATE TYPE candidate_status AS ENUM ('pending', 'accepted', 'merged', 'discarded');
```

### Semántica de cada tipo de evento y transición que dispara

| event_type | Semántica | Estados origen válidos | Estado destino |
|---|---|---|---|
| `proposed` | La decisión entra al sistema como propuesta (form guardado como borrador, candidata aceptada en modo draft) | (creación) | `draft` |
| `decided` | Se toma la decisión. Fast-path del CLI: primer y único evento inicial | (creación), `draft` | `decided` |
| `clarified` | Precisión de alcance ("aplica solo a same-campaign", "el AND debía ser OR"). No cambia validez | cualquiera | sin cambio |
| `noted` | Anotación libre: flecos, contexto tardío, referencia cruzada | cualquiera | sin cambio |
| `implemented` | La decisión se materializó (PR mergeada, migración aplicada, deploy) | `decided`, `challenged` | sin cambio |
| `consequence_observed` | **El evento estrella**: afloró un efecto — gap, trade-off que muerde, premisa desmentida, o efecto positivo. Se permite incluso sobre `superseded`/`reverted` (consecuencias póstumas) | cualquiera | **sin cambio automático** (es señal, no veredicto; el humano decide si escala a `challenged`) |
| `challenged` | Cuestionamiento formal: "esta decisión ya no se sostiene" | `decided` | `challenged` |
| `reaffirmed` | Revisión con resultado "sigue válida". Resetea el reloj de revisión (puede actualizar `review_by`) | `challenged`, `decided` | `decided` |
| `superseded` | Reemplazada por otra. **No se inserta a mano**: lo emite el trigger de `decision_relation` al crear `supersedes`, con `payload.superseded_by` | `decided`, `challenged` | `superseded` |
| `reverted` | Deshecha sin sucesora | `decided`, `challenged` | `reverted` |
| `review_due` | Emitido por el job programado cuando `review_by < today` y status `decided`. La deuda vencida se auto-cuestiona | `decided` | `challenged` |

Los estados terminales (`superseded`, `reverted`) solo admiten `clarified` / `noted` / `consequence_observed`. Revivir una decisión muerta = crear una decisión nueva relacionada, nunca reabrir.

### Máquina de estados (diagrama)

```
                    proposed
        (nada) ───────────────▶ ┌───────┐
                                │ draft │
        (nada) ──────┐          └───┬───┘
          decided    │              │ decided
        (fast-path)  │              ▼
                     │   ┌───────────────────┐  challenged │ review_due(sys)  ┌────────────┐
                     └──▶│      decided      │ ───────────────────────────────▶│ challenged │
                         └───────────────────┘ ◀───────────────────────────────└────────────┘
                              │         ▲            reaffirmed                  │        │
                    reverted  │         └── reaffirmed (re-validación directa)   │        │
                              ▼                                                  │        │
                        ┌──────────┐            reverted                         │        │
                        │ reverted │ ◀───────────────────────────────────────────┘        │
                        └──────────┘                                                      │
                        ┌────────────┐          superseded (auto, vía relación)           │
                        │ superseded │ ◀───────── desde decided ──────── y desde ─────────┘
                        └────────────┘
   Terminales: superseded, reverted → solo clarified / noted / consequence_observed.
```

---

## 3. DDL

```sql
-- ============ Identidad y tenancy ============

CREATE TABLE user_profile (
  id           uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  avatar_url   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug       text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name       text NOT NULL,
  created_by uuid NOT NULL REFERENCES user_profile(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE workspace_member (
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  user_id      uuid NOT NULL REFERENCES user_profile(id) ON DELETE CASCADE,
  role         workspace_role NOT NULL DEFAULT 'member',
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workspace_id, user_id)
);

CREATE TABLE workspace_invitation (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  email        text NOT NULL,
  role         workspace_role NOT NULL DEFAULT 'member',
  token_hash   text NOT NULL UNIQUE,
  invited_by   uuid NOT NULL REFERENCES user_profile(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  accepted_at  timestamptz,
  accepted_by  uuid REFERENCES user_profile(id),
  CHECK (role <> 'owner')                      -- owner no se otorga por invitación
);

CREATE TABLE project (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  slug         text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name         text NOT NULL,
  description  text,
  decision_seq integer NOT NULL DEFAULT 0,     -- contador para numeración D-n
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, slug)
);

-- ============ Decisión ============

CREATE TABLE decision (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id      uuid NOT NULL REFERENCES workspace(id),   -- denormalizado (RLS + FKs de consistencia)
  project_id        uuid NOT NULL REFERENCES project(id) ON DELETE CASCADE,
  number            integer NOT NULL,                          -- por proyecto: permalink D-{number}
  -- ---- mínimo obligatorio (fricción cero) ----
  title             text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  -- ---- enriquecible después ----
  statement         text,            -- frase normativa completa (si NULL, la UI muestra title)
  context           text,            -- situación / porqué
  drivers           text[],          -- fuerzas que la motivaron
  tradeoffs         text[],          -- trade-offs ACEPTADOS conscientemente
  tags              text[] NOT NULL DEFAULT '{}',
  decision_type     decision_type NOT NULL DEFAULT 'other',
  review_by         date,            -- workarounds/deuda: fecha límite de revisión
  -- ---- derivado / operativo ----
  status            decision_status NOT NULL DEFAULT 'draft',  -- materializado por trigger de eventos
  status_changed_at timestamptz NOT NULL DEFAULT now(),
  decided_at        timestamptz,     -- espejo del occurred_at del evento 'decided'
  captured_via      capture_channel NOT NULL DEFAULT 'dashboard',
  created_by        uuid NOT NULL REFERENCES user_profile(id),
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (project_id, number),
  UNIQUE (id, workspace_id)          -- target de FKs compuestas (evidence, relation, event)
);

CREATE INDEX decision_project_status_idx ON decision (project_id, status);
CREATE INDEX decision_tags_idx           ON decision USING gin (tags);
CREATE INDEX decision_review_due_idx     ON decision (review_by)
  WHERE status = 'decided' AND review_by IS NOT NULL;

-- Numeración por proyecto sin huecos por carrera:
--   UPDATE project SET decision_seq = decision_seq + 1 WHERE id = $1 RETURNING decision_seq
-- en la misma transacción del INSERT (el row-lock del UPDATE serializa).

CREATE TABLE decision_alternative (      -- alternativas descartadas (enriquecible)
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id     uuid NOT NULL REFERENCES decision(id) ON DELETE CASCADE,
  label           text NOT NULL,
  reason_rejected text,
  position        smallint NOT NULL DEFAULT 0
);

CREATE TABLE decision_participant (      -- internos (user_id) y EXTERNOS (display_name/org)
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id  uuid NOT NULL REFERENCES decision(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES user_profile(id),
  display_name text,                     -- obligatorio si no hay user_id ("CRM integration team")
  organization text,                     -- "Proveedor CRM", "Atlax"...
  role         participant_role NOT NULL DEFAULT 'decider',
  CHECK (user_id IS NOT NULL OR display_name IS NOT NULL)
);

-- ============ Timeline append-only ============

CREATE TABLE decision_event (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  decision_id   uuid NOT NULL,
  workspace_id  uuid NOT NULL,
  seq           integer NOT NULL,              -- orden monotónico por decisión
  event_type    decision_event_type NOT NULL,
  body          text,                          -- narrativa humana del evento
  payload       jsonb NOT NULL DEFAULT '{}',   -- estructurado: {"superseded_by": "...", "review_by": "..."}
  occurred_at   timestamptz NOT NULL DEFAULT now(),  -- mundo real; BACKDATABLE
  recorded_at   timestamptz NOT NULL DEFAULT now(),  -- inserción; inmutable
  actor_kind    actor_kind NOT NULL DEFAULT 'user',
  actor_user_id uuid REFERENCES user_profile(id),
  actor_agent   text,                          -- 'claude-code', 'extraction-pipeline'...
  UNIQUE (decision_id, seq),
  UNIQUE (id, decision_id),                    -- target de la FK compuesta de evidence
  FOREIGN KEY (decision_id, workspace_id)
    REFERENCES decision (id, workspace_id) ON DELETE CASCADE,
  CHECK (actor_kind <> 'user'  OR actor_user_id IS NOT NULL),
  CHECK (actor_kind <> 'agent' OR actor_agent  IS NOT NULL)
);

CREATE INDEX decision_event_decision_idx ON decision_event (decision_id, seq);

-- Inmutabilidad:
CREATE FUNCTION forbid_event_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'decision_event is append-only'; END $$;
CREATE TRIGGER decision_event_immutable
  BEFORE UPDATE OR DELETE ON decision_event
  FOR EACH ROW EXECUTE FUNCTION forbid_event_mutation();

-- Máquina de estados (esqueleto): valida transición y materializa status en decision.
CREATE FUNCTION apply_decision_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cur decision_status;
BEGIN
  SELECT status INTO cur FROM decision WHERE id = NEW.decision_id FOR UPDATE;
  -- rechaza si NEW.event_type no es legal desde cur (tabla de transiciones de §2);
  -- si el evento es transicional, actualiza decision.status, status_changed_at
  -- y, para 'decided', decision.decided_at := NEW.occurred_at.
  RETURN NEW;
END $$;
CREATE TRIGGER decision_event_apply
  BEFORE INSERT ON decision_event
  FOR EACH ROW EXECUTE FUNCTION apply_decision_event();

-- ============ Evidencia tipada ============

CREATE TABLE evidence (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL,
  decision_id  uuid NOT NULL,                  -- siempre pertenece a una decisión
  event_id     uuid,                           -- opcional: pinneada a un evento del timeline
  kind         evidence_kind NOT NULL,
  provider     evidence_provider,              -- github | azure_devops | teams | ...
  external_ref text,                           -- SHA, nº de PR, id de work item
  url          text,
  title        text,
  excerpt      text,                           -- fragmento VERBATIM de chat / acta de reunión
  occurred_at  timestamptz,                    -- cuándo ocurrió lo referenciado
  attrs        jsonb NOT NULL DEFAULT '{}',    -- extras por kind: {repo, branch, attendees, work_item_type}
  created_by   uuid NOT NULL REFERENCES user_profile(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (decision_id, workspace_id)
    REFERENCES decision (id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (event_id, decision_id)          -- garantiza: el evento es de LA MISMA decisión
    REFERENCES decision_event (id, decision_id) ON DELETE SET NULL (event_id),
  CHECK (kind NOT IN ('commit','pull_request','work_item') OR external_ref IS NOT NULL),
  CHECK (kind <> 'url'          OR url IS NOT NULL),
  CHECK (kind <> 'chat_excerpt' OR excerpt IS NOT NULL),
  CHECK (kind NOT IN ('meeting','document') OR title IS NOT NULL)
);

CREATE INDEX evidence_decision_idx ON evidence (decision_id);
CREATE INDEX evidence_lookup_idx   ON evidence (kind, provider, external_ref);
-- (búsqueda inversa: "¿qué decisiones tocan la PR #470?")

-- ============ Relaciones decisión↔decisión ============

CREATE TABLE decision_relation (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id     uuid NOT NULL,
  from_decision_id uuid NOT NULL,
  to_decision_id   uuid NOT NULL,
  relation_type    decision_relation_type NOT NULL,
  note             text,
  created_by       uuid NOT NULL REFERENCES user_profile(id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (from_decision_id <> to_decision_id),
  -- conflicts_with es simétrica: se almacena normalizada (menor uuid primero)
  CHECK (relation_type <> 'conflicts_with' OR from_decision_id < to_decision_id),
  UNIQUE (from_decision_id, to_decision_id, relation_type),
  FOREIGN KEY (from_decision_id, workspace_id) REFERENCES decision (id, workspace_id) ON DELETE CASCADE,
  FOREIGN KEY (to_decision_id,   workspace_id) REFERENCES decision (id, workspace_id) ON DELETE CASCADE
  -- ambas FKs comparten workspace_id ⇒ imposible relacionar entre workspaces;
  -- entre proyectos del mismo workspace SÍ se permite.
);
```

**Reglas de las relaciones** (trigger `AFTER INSERT ON decision_relation`):
- `supersedes` — dirección: `from` = sucesora, `to` = predecesora. Al insertarla, el sistema **auto-appendea** en la predecesora un evento `superseded` (`actor_kind='system'`, `payload = {"superseded_by": from_id}`) → su status pasa a `superseded`. Si la predecesora ya está terminal, la inserción se rechaza. Las cadenas (A←B←C) son lícitas; los ciclos se rechazan (check de alcanzabilidad en el trigger o en la Server Action).
- `depends_on` — direccional, sin efecto de estado. Cuando la dependida (`to`) transiciona a terminal, el sistema appendea un `noted` de sistema en cada dependiente ("una decisión de la que dependes fue superseded/reverted") — señal en el dashboard, sin cambio de estado.
- `conflicts_with` — simétrica (fila única normalizada). Sin efecto automático; es señal de curaduría: dos decisiones vigentes en conflicto se muestran juntas y una revisión debería resolverla (reafirmar una, sustituir/revertir la otra).

```sql
-- ============ Inbox de extracción IA ============

CREATE TABLE capture_source (        -- el blob pegado / la sesión de agente
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  project_id   uuid REFERENCES project(id) ON DELETE SET NULL,  -- sugerencia, no obligación
  kind         capture_source_kind NOT NULL,
  raw_text     text NOT NULL,
  submitted_by uuid NOT NULL REFERENCES user_profile(id),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  model        text,                 -- id del modelo extractor
  meta         jsonb NOT NULL DEFAULT '{}'
);

CREATE TABLE decision_candidate (    -- borrador extraído, pendiente de confirmación humana
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id          uuid NOT NULL REFERENCES workspace(id) ON DELETE CASCADE,
  project_id            uuid REFERENCES project(id) ON DELETE SET NULL,
  source_id             uuid NOT NULL REFERENCES capture_source(id) ON DELETE CASCADE,
  status                candidate_status NOT NULL DEFAULT 'pending',
  suggested_title       text NOT NULL,
  suggested_statement   text,
  suggested_context     text,
  suggested_type        decision_type,
  suggested_participants text[],
  suggested_tags        text[],
  suggested_occurred_at timestamptz,       -- la IA data la decisión por el contenido del chat
  source_excerpt        text NOT NULL,     -- cita mínima verbatim que la sustenta
  confidence            numeric(3,2) CHECK (confidence BETWEEN 0 AND 1),
  resolved_by           uuid REFERENCES user_profile(id),
  resolved_at           timestamptz,
  decision_id           uuid REFERENCES decision(id) ON DELETE SET NULL,
  merged_event_id       uuid REFERENCES decision_event(id) ON DELETE SET NULL,
  CHECK (status <> 'accepted' OR decision_id IS NOT NULL),
  CHECK (status <> 'merged'   OR merged_event_id IS NOT NULL)
);

CREATE INDEX candidate_inbox_idx ON decision_candidate (workspace_id, status)
  WHERE status = 'pending';
```

**Ciclo del inbox**: `pending` → una de: **`accepted`** (se materializa `decision` nueva — eventos backdatados con `suggested_occurred_at`, evidencia `chat_excerpt` auto-creada desde `source_excerpt`, `captured_via='extraction'`); **`merged`** (no era decisión nueva: se appendea como evento — típicamente `consequence_observed`, `clarified` o `decided`-retroactivo — sobre una decisión existente, con la evidencia colgada del evento); **`discarded`** (falso positivo). El humano siempre confirma; la IA nunca escribe en `decision` directamente.

**Roles**: `owner` (borra workspace, gestiona todo) · `admin` (miembros, invitaciones, proyectos) · `member` (crear/editar decisiones, eventos, evidencia, resolver candidatas) · `viewer` (solo lectura). RLS: todas las tablas llevan `workspace_id`; política base `workspace_id IN (SELECT workspace_id FROM workspace_member WHERE user_id = (SELECT auth.uid()))` para SELECT, + check de rol ≥ member para INSERT (nunca UPDATE/DELETE en `decision_event`). El evento `review_due` lo inserta un job (pg_cron o cron de Vercel con service role) que barre `decision_review_due_idx`; idempotente comprobando que el último evento no sea ya `review_due`.

---

## 4. Validación — los 3 casos de Casara, evento a evento

Notación: `D-n` = `decision.number` en el proyecto **casara** (workspace **atlax**). Columnas irrelevantes omitidas.

### Caso 1 — Idempotencia de leads (constraint eliminado sobre premisa falsa + acuerdo verbal no registrado)

**23-07-2026, durante el incidente.** Adonay pega en el inbox el hilo de Teams de marzo y las notas del acuerdo de diciembre:

| Tabla | Fila |
|---|---|
| `capture_source` | `kind='chat_paste'`, `raw_text=<hilo Teams>`, `submitted_by=adonay` |
| `decision_candidate` | C1: `suggested_title="Drop unique(campaign_id, contact_id) on leads"`, `suggested_occurred_at=2026-03-04`, `confidence=0.93`, `source_excerpt=<quote premisa 96,5%>` |
| `decision_candidate` | C2: `suggested_title="Same-campaign lead idempotency agreement with CRM team"`, `suggested_type='agreement'`, `suggested_occurred_at=2025-12-15`, `confidence=0.87` |

**Acepta C1** → decisión retroactiva:

| Tabla | Fila |
|---|---|
| `decision` | **D-41** `title="Drop unique(campaign_id, contact_id) on leads"`, `type='architectural'`, `context="Premise: 96.5% of re-ingests are deliberate CRM re-sends"`, `captured_via='extraction'`, `status='decided'`, `decided_at=2026-03-04` |
| `decision_event` | seq 1 `decided`, **`occurred_at=2026-03-04`**, `recorded_at=2026-07-23` ← doble reloj |
| `decision_alternative` | `label="Keep constraint + upsert on re-ingest"`, `reason_rejected="premisa de re-ingestas deliberadas"` |
| `decision_participant` | `user_id=adonay`, `role='decider'` |
| `evidence` | `kind='commit'`, `provider='github'`, `external_ref='163147b'` · `kind='chat_excerpt'`, `excerpt=<quote>`, `occurred_at=2026-03` (auto desde C1) |

**Acepta C2** → el acuerdo con el tercero, por fin registrado:

| Tabla | Fila |
|---|---|
| `decision` | **D-42** `title="Same-campaign lead idempotency agreement with CRM team"`, `type='agreement'`, `status='decided'`, `decided_at=2025-12-15` |
| `decision_event` | seq 1 `decided`, `occurred_at=2025-12-15` |
| `decision_participant` | `user_id=adonay, role='decider'` · **`user_id=NULL, display_name='CRM integration team', organization='CRM vendor', role='decider'`** ← participante externo |
| `evidence` | `kind='meeting'`, `title="Acuerdo verbal idempotencia"`, `occurred_at=2025-12` |
| `decision_relation` | `conflicts_with (D-41, D-42)`, `note="el drop del constraint rompía el acuerdo verbal"` ← el conflicto que nadie vio en marzo, ahora explícito |

**La consecuencia y la corrección:**

| Tabla | Fila |
|---|---|
| `decision_event` (D-41) | seq 2 **`consequence_observed`**, `occurred_at=2026-07-23`, `body="Premisa desmentida: 0/554 pares históricos con notificación de ingest; venían de flujos internos"` — con `evidence` pinneada al evento (`kind='document'`, análisis) vía FK compuesta `(event_id, decision_id)` |
| `decision_event` (D-41) | seq 3 `challenged` → `D-41.status='challenged'` |
| `decision` | **D-43** `title="Restore same-campaign lead ingest idempotency"`, `type='architectural'`, `status='decided'`, `decided_at=2026-07-23` |
| `decision_relation` | `supersedes (from=D-43, to=D-41)` → **trigger** appendea en D-41 seq 4 `superseded` (`actor_kind='system'`, `payload={"superseded_by": D-43}`) → `D-41.status='superseded'` |
| `decision_relation` | `depends_on (from=D-43, to=D-42)` |
| `decision_event` (D-42) | seq 2 `reaffirmed` — el acuerdo se revalida y queda por fin consultable |
| `decision_event` (D-43) | seq 2 `implemented` + `evidence` `kind='pull_request'`, `provider='github'`, `external_ref='470'` pinneada al evento |

**Payoff**: en la discusión con el CRM se pega el permalink `atlax/casara/D-41` y el hilo completo — premisa, desmentido, acuerdo en conflicto, sucesora, PR #470 — está en una pantalla.

### Caso 2 — Wave identity (fechas en el nombre como identidad)

Registro enteramente retroactivo el 24-07; la máquina de estados admite insertar la secuencia completa en una sesión porque los eventos entran en orden:

| Tabla | Fila |
|---|---|
| `decision` | **D-44** `title="Automation engine derives wave identity from dated campaign names"`, `type='architectural'`, `captured_via='cli'` |
| `decision_event` (D-44) | seq 1 `decided`, `occurred_at=<construcción del motor>`, `recorded_at=2026-07-24`, `body="decisión al vuelo, sin registro original"` |
| `decision_event` (D-44) | seq 2 `consequence_observed`, `occurred_at=2026-07-24`, `body="Produce campañas duplicadas: la fecha en el nombre no es identidad estable de la cohorte"` |
| `decision_event` (D-44) | seq 3 `challenged` |
| `decision` | **D-45** `title="One campaign per cohort; dates become attributes, not identity"`, `type='architectural'`, `decided_at=2026-07-24` |
| `decision_relation` | `supersedes (D-45 → D-44)` ⇒ auto-evento seq 4 `superseded` en D-44 |
| `decision_event` (D-45) | seq 2 `implemented` + `evidence` `kind='pull_request'`, `external_ref='480'` |

### Caso 3 — Workaround CAMPAIGN_DAY_ENDED → TASK_FINISHED

| Tabla | Fila |
|---|---|
| `decision` | **D-46** `title="Switch 6 pro automations from CAMPAIGN_DAY_ENDED to TASK_FINISHED"`, **`type='workaround'`**, **`review_by='2026-09-01'`**, `context="CAMPAIGN_DAY_ENDED jamás emitido: la completion per-task gana la carrera al barrido Phase 5b"`, `tradeoffs={"semántica per-task en vez de per-day en 6 automatizaciones de pro"}`, `decided_at=2026-07-22` |
| `decision_event` (D-46) | seq 1 `decided`, `occurred_at=2026-07-22`, `body="decisión en caliente en producción"` |
| `decision_participant` | `user_id=adonay, role='decider'` (+ PO `role='informed'`) |
| `evidence` | `kind='chat_excerpt'` (la conversación donde se decidió) · **`kind='document'`, `title="Real fix design: 2 vías + backfill (parked)"`** ← el fix real aparcado queda enlazado, no perdido |
| `decision_event` (D-46) | seq 2 `clarified`, `body="Flecos: PER_No answer con AND insatisfacible (debe ser OR); COL_Callback_NOtarget inactive; tasks del 21-07 no retroactivas"` |
| *(futuro, 2026-09-01)* `decision_event` (D-46) | seq 3 **`review_due`**, `actor_kind='system'` → `status='challenged'`: la deuda vencida se auto-cuestiona y el dashboard la lista en "decisiones cuestionadas / deuda vencida" |
| *(futuro, cuando aterrice el fix real)* | D-4x "Fix CAMPAIGN_DAY_ENDED emission + backfill" con `supersedes (D-4x → D-46)` cierra el ciclo |

### Qué forzaron los casos en el diseño (correcciones ya incorporadas)

1. **Backdating** (los tres casos se registran meses/días después) → separación `occurred_at`/`recorded_at` en eventos y `decided_at` en la decisión.
2. **Terceros sin cuenta** (equipo CRM) → `decision_participant.user_id` nullable + `display_name`/`organization`.
3. **El acuerdo perdido era una decisión hermana, no un atributo** → `type='agreement'` como decisión de primera clase + `conflicts_with` para expresar que el drop la violaba.
4. **`supersedes` tenía que dejar rastro en el timeline de la vieja** → auto-evento de sistema desde el trigger de la relación; sin él, el timeline de D-41 mentiría.
5. **Evidencia sobre el evento concreto, no solo la decisión** (el análisis del desmentido pertenece al `consequence_observed`, la PR #470 al `implemented`) → `evidence.event_id` con FK compuesta que impide pinchar evidencia en eventos de otra decisión.
6. **El workaround necesita caducar solo** → `review_by` + evento `review_due` de sistema con transición `decided → challenged`.
7. **Un chat pegado puede documentar una decisión existente, no solo nuevas** → estado `merged` en candidatas con `merged_event_id`.