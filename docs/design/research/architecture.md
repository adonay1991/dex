# Arquitectura técnica — Sistema de registro de decisiones ("decis", nombre de trabajo)

Los identificadores de código van en inglés; el paquete npm de ejemplo usa el scope `@decis/*` (sustituible).

---

## 0. Resumen de decisiones de arquitectura

| Área | Decisión | Motivo en una línea |
|---|---|---|
| Repo | Monorepo Bun workspaces (1 app + 3 packages) | CLI y web comparten los mismos schemas Zod (validación + structured output IA) |
| Datos en runtime | **Supabase JS (HTTP) en todo el runtime; cero drivers TCP** | Elimina de raíz el footgun pooler/serverless; la HARD RULE ni siquiera aplica |
| Migraciones | `supabase` CLI (SQL plano en `supabase/migrations/`) | RLS, triggers y `auth.*` son SQL de primera clase; drizzle-kit no aporta nada aquí |
| Tenancy | `workspace_id` denormalizado en TODA tabla + RLS con helper `SECURITY DEFINER` | Policies de una sola tabla, indexables, sin recursión |
| API CLI | Hono embebido en un catch-all route handler de Next (`/api/v1/*`) | Un solo deploy, middleware (PAT auth + rate limit) encadenable; el usuario ya domina Hono |
| Auth API | PAT → mint de JWT Supabase efímero → RLS aplica igual que en dashboard | Un único modelo de autorización; el service role no toca el request path |
| Extracción IA | `claude-sonnet-5` con structured outputs (`messages.parse` + Zod) | Mejor coste/calidad para extracción; ~$0,02–0,05 por extracción |
| Búsqueda | Postgres FTS (tsvector generado + GIN) + `pg_trgm` para identificadores | pgvector aplazado con criterio explícito (§10) |
| Realtime | **No en v1** | Equipo pequeño, escritura poco frecuente, timeline append-only; revalidación basta |
| Entornos | Local (supabase Docker) + 2 proyectos cloud (staging/pro) + Vercel previews→staging | Side-project serio sin pagar branching de Supabase |

---

## 1. Estructura del repo

Monorepo Bun con workspaces. Se justifica (frente a repo simple) por un motivo concreto: los **schemas Zod del dominio son el artefacto compartido crítico** — son a la vez (a) validación de Server Actions, (b) validación de la API Hono, (c) el `json_schema` del structured output de la extracción IA, y (d) los tipos del CLI. Duplicarlos en dos repos garantiza drift.

```
decis/
├── package.json                 # workspaces + "catalog:" para versiones centralizadas
├── bunfig.toml
├── biome.json
├── apps/
│   └── web/                     # Next.js App Router → Vercel (dashboard + API)
│       ├── proxy.ts             # (middleware) SOLO @supabase/ssr — refresh de sesión; jamás nada TCP
│       └── src/
│           ├── app/
│           │   ├── (auth)/login/                     # email + OAuth Google/Microsoft
│           │   ├── auth/callback/route.ts            # code exchange PKCE
│           │   ├── invite/[token]/                   # aceptación de invitación
│           │   ├── (app)/[wsSlug]/                   # shell del workspace
│           │   │   ├── projects/[projectSlug]/
│           │   │   │   └── decisions/[decisionId]/   # timeline de la decisión
│           │   │   ├── capture/                      # pegar chat → extracción IA → confirmar
│           │   │   └── settings/{members,tokens}/    # invitaciones, PATs
│           │   ├── d/[publicId]/route.ts             # PERMALINK corto → redirect canónico
│           │   └── api/v1/[[...route]]/route.ts      # app Hono montada (API del CLI)
│           ├── actions/         # Server Actions (todas las mutaciones del dashboard)
│           ├── lib/
│           │   ├── supabase/{server,client,admin}.ts # clients @supabase/ssr
│           │   ├── api/         # rutas Hono, patAuth middleware, rateLimit
│           │   └── ai/extract.ts                     # llamada Anthropic (compartida action/API)
│           └── components/
├── packages/
│   ├── core/                    # @decis/core — Zod schemas, tipos, enums, parseEvidenceRef()
│   ├── api-client/              # @decis/api-client — fetch tipado contra /api/v1 (lo usa el CLI)
│   └── cli/                     # @decis/cli — binario `decis` (Bun; citty/commander)
├── supabase/
│   ├── config.toml
│   ├── migrations/*.sql
│   └── seed.sql                 # datos de dev local
└── .github/workflows/{ci.yml,migrate.yml}
```

Notas:
- `packages/core` **no importa nada de Supabase ni de Next** — puro TS + Zod, consumible por CLI, web y el paso IA.
- El CLI se distribuye vía `bunx @decis/cli` (o `bun build --compile` para binarios standalone). Config en `~/.config/decis/config.json`; override por env `DECIS_TOKEN` + `DECIS_API_URL` para sesiones de agente (no-interactivo, `--json` en todos los comandos).
- Sin turborepo en v1: los scripts de Bun bastan para 4 paquetes.

---

## 2. Multi-tenancy y RLS

### Modelo
`workspaces` → `workspace_members` (rol) → `projects` → dominio (decisions/events/evidence — otro agente). **Regla estructural: toda tabla de dominio lleva `workspace_id NOT NULL` denormalizado**, aunque ya cuelgue de `project_id`. Esto hace cada policy un check de una sola tabla + un índice `(workspace_id, ...)`, y evita joins dentro de policies (coste por fila).

```sql
create type workspace_role as enum ('owner', 'admin', 'member', 'viewer');
```

Semántica: `owner` (borrar workspace, gestionar admins, ≥1 obligatorio), `admin` (miembros, invitaciones, proyectos), `member` (crear/editar decisiones y añadir eventos), `viewer` (solo lectura).

### Helper de membership — el patrón central

```sql
-- SECURITY DEFINER: evita la recursión infinita de policies sobre workspace_members
create or replace function public.has_workspace_role(ws uuid, min_role workspace_role)
returns boolean
language sql stable security definer
set search_path = ''            -- pin del search_path SIEMPRE en definer
as $$
  select exists (
    select 1 from public.workspace_members m
    where m.workspace_id = ws
      and m.user_id = (select auth.uid())
      and array_position(array['viewer','member','admin','owner']::workspace_role[], m.role)
          >= array_position(array['viewer','member','admin','owner']::workspace_role[], min_role)
  );
$$;
```

Policy tipo (patrón repetido en todas las tablas de dominio):

```sql
alter table decisions enable row level security;

create policy "members read"   on decisions for select to authenticated
  using (has_workspace_role(workspace_id, 'viewer'));
create policy "members write"  on decisions for insert to authenticated
  with check (has_workspace_role(workspace_id, 'member'));
create policy "members update" on decisions for update to authenticated
  using (has_workspace_role(workspace_id, 'member'));
-- delete: solo admin, o directamente sin policy de delete (soft-delete)
```

**Refuerzo del concepto append-only por RLS**: `decision_events` tiene policies de `SELECT` e `INSERT` y **ninguna de `UPDATE`/`DELETE`**. La inmutabilidad del timeline no es una convención de aplicación: la impone la base de datos.

### Pitfalls conocidos (checklist a aplicar)
1. **Recursión infinita**: una policy de `workspace_members` que consulta `workspace_members` revienta. El helper `SECURITY DEFINER` la corta. La policy de la propia tabla members: `using (user_id = (select auth.uid()) or has_workspace_role(workspace_id, 'admin'))`.
2. **Performance**: siempre `(select auth.uid())`, nunca `auth.uid()` desnudo — el subselect se evalúa una vez por query (initplan) en vez de por fila.
3. **`TO authenticated`** en todas las policies: evita evaluar policies para el rol `anon`.
4. **Índices**: `(workspace_id)` en toda tabla con policy; compuestos `(workspace_id, project_id)` donde se filtre así.
5. **service_role bypasea RLS**: la `SUPABASE_SERVICE_ROLE_KEY` solo se usa en `lib/supabase/admin.ts` para operaciones administrativas puntuales (aceptar invitación de usuario nuevo, provisioning), nunca en lecturas/escrituras de datos de negocio.
6. **Vistas**: si se crean vistas (p. ej. para búsqueda), `with (security_invoker = on)` — por defecto una vista corre como su owner y se salta RLS.
7. **Default deny**: `enable row level security` en TODA tabla pública desde la migración que la crea, en el mismo fichero. CI puede lintarlo (`supabase db lint`).

---

## 3. Auth e invitaciones

**Supabase Auth** con: email+password (o magic link), **Google** (`provider: google`) y **Microsoft** (`provider: azure`, tenant `common` — el equipo vive en Teams, este es el botón que usarán). Flujo PKCE con `@supabase/ssr`:

- `lib/supabase/server.ts`: `createServerClient` con cookies (Server Components, Server Actions, route handlers).
- `proxy.ts`/middleware: únicamente refresh de sesión con `@supabase/ssr`. Nada más vive ahí.
- `auth/callback/route.ts`: `exchangeCodeForSession` y redirect (respetando `next=` para deep-links a invitaciones).
- Trigger en `auth.users` → inserta fila en `public.profiles` (mirror con `display_name`, `avatar_url`) para poder joinear autores sin tocar el schema `auth`.

### Flujo de invitación
1. Admin invita por email + rol → fila en `invitations` con `token_hash` (token aleatorio 32 bytes, se guarda **solo el hash SHA-256**), `expires_at` (7 días).
2. Email con enlace `/invite/[token]`:
   - v1 sin servicio de email propio: `auth.admin.inviteUserByEmail(email, { redirectTo: '/invite/<token>' })` (usa el SMTP de Supabase) para usuarios nuevos; para usuarios existentes, el enlace se comparte directamente (botón "copiar enlace" en la UI — encaja con la cultura Teams).
3. `/invite/[token]`: si no hay sesión → login/signup (OAuth o email, con `next` de vuelta); con sesión, una Server Action valida hash+expiración+email (si la invitación era nominal), inserta `workspace_members` **con el client admin** (el usuario aún no es miembro, RLS le impediría insertarse), marca `accepted_at/accepted_by`.
4. Reglas: invitación de rol `owner` solo la crea un `owner`; re-invitar revoca la anterior (unique parcial `(workspace_id, email) where accepted_at is null`).

---

## 4. Acceso a datos y migraciones

### Decisión: Supabase JS (HTTP) para el 100 % del runtime
Justificación frente a Drizzle/postgres.js:
- Vercel serverless + driver TCP detrás de un pooler es exactamente el escenario de la HARD RULE (`prepare: false, max: 1`, split DATABASE_URL/DIRECT_URL, footgun `createDb()` ya mordido en Casara). Con Supabase JS **la clase de bug desaparece**: HTTP stateless, sin pool, sin prepared statements, y RLS como capa de autorización uniforme para dashboard y API.
- El coste es perder el query-builder tipado. Mitigación: `supabase gen types typescript --local > packages/core/src/database.types.ts` regenerado en cada migración (paso de CI), y las queries complejas (timeline agregado, búsqueda) van como **funciones SQL (`rpc`)** versionadas en migraciones — que es donde deben vivir de todas formas.

Patrón de mutación: **Server Action** (`'use server'`) → valida input con Zod de `@decis/core` → `createServerClient` (cookies del usuario, RLS aplica) → mutación → `revalidatePath`. Cero fetch de datos en client components salvo interactividad pura.

### Migraciones: supabase CLI
- `supabase migration new add_decisions` → SQL a mano (RLS, triggers, funciones incluidos — esto es lo que drizzle-kit modela mal).
- Local: `supabase start` (Docker) + `supabase db reset` (aplica migraciones + `seed.sql`).
- CI valida que las migraciones aplican limpias desde cero (§11).
- drizzle-kit queda descartado también en tooling: mantendría dos fuentes de verdad de schema (Drizzle TS vs SQL de policies) para cero beneficio en runtime.

---

## 5. API para el CLI

### Transporte
**Hono montado en `app/api/v1/[[...route]]/route.ts`** (`export const { GET, POST, ... } = handle(app)`). Un solo deployment, mismas env vars, middleware encadenado (auth PAT → rate limit → handler), validación con `@hono/zod-validator` reutilizando `@decis/core`, y vía libre a OpenAPI (`@hono/zod-openapi`) más adelante. Runtime **Node** (no Edge) — no lo necesita y evita sorpresas.

### Endpoints v1

```
GET    /api/v1/me                        # introspección del token (user, scopes, workspaces)
GET    /api/v1/workspaces
GET    /api/v1/projects?workspace=…
POST   /api/v1/decisions                 # alta rápida (la vía del agente/CLI)
GET    /api/v1/decisions?project=…&q=…&status=…
GET    /api/v1/decisions/:id             # decisión + timeline completo
POST   /api/v1/decisions/:id/events      # append de evento (+ evidence refs inline)
POST   /api/v1/extractions               # texto crudo → candidatas (paso IA, NO persiste dominio)
POST   /api/v1/extractions/:id/confirm   # candidatas editadas → decisiones/eventos reales
```

Errores: `{ "error": { "code": "invalid_token" | "insufficient_scope" | "rate_limited" | …, "message": "…" } }` + status HTTP correcto; header `X-API-Version: 1`. Versionado por path (`/v2` si hay breaking change); sin negociación por header.

### PAT (personal access tokens)
- Formato: `decis_pat_<base64url(32 bytes)>`. Se muestra **una sola vez** al crearlo en `/settings/tokens`.
- Storage: `api_tokens` guarda `token_prefix` (primeros 12 chars, para listado/identificación) y `token_hash` (SHA-256). Nunca el token.
- **Scopes** (array): `decisions:read`, `decisions:write`, `extract:run`. Default del CLI: los tres. Un agente de solo-registro puede llevar token con solo `decisions:write`.
- Campos: `expires_at` (default 1 año, renovable), `revoked_at`, `last_used_at` (update best-effort, throttled a 1/min para no escribir en cada request).

### Puente PAT → RLS (decisión importante)
El middleware `patAuth` valida el hash y luego **acuña un JWT de Supabase efímero** (HS256 con `SUPABASE_JWT_SECRET`, `{ sub: user_id, role: 'authenticated', exp: now+120s }`, firmado con `jose`) y construye el client con `Authorization: Bearer <jwt>`. Resultado: **las requests de la API pasan por exactamente las mismas policies RLS que el dashboard**. Un solo modelo de autorización que auditar.

- Caveat operativo: exige conservar el **JWT secret legacy (simétrico)** del proyecto Supabase — no migrar el proyecto a firma asimétrica exclusiva. Documentarlo en el README de infra.
- Fallback si algún día se rompe ese contrato: client `service_role` + capa de acceso obligatoria que resuelva membership explícitamente. Más superficie que auditar; por eso es fallback y no plan A.

### Rate limiting
v1 sin dependencias nuevas: **fixed window en Postgres** vía RPC `check_rate_limit(p_token_id, p_bucket, p_limit, p_window_seconds)` (upsert sobre `rate_limit_counters`, atómico). Límites: 60 req/min por token en general; **10 req/min en `/extractions`** (es el endpoint con coste). A escala de equipo esto sobra. Si algún día duele: `@upstash/ratelimit` (Redis) — dependencia externa nueva, requiere aprobación explícita.

---

## 6. Extracción IA

### Dónde corre
Una única función `lib/ai/extract.ts` invocada desde dos entradas: la **Server Action** del flujo "pegar chat" del dashboard y el endpoint `POST /api/v1/extractions`. Corre síncrona (segundos para fragmentos de chat; `export const maxDuration = 120` en el route/page por seguridad). Sin cola de jobs en v1. El resultado se persiste en `extraction_jobs.candidates` (jsonb) para que la pantalla de revisión humana sobreviva a un refresh — **nada entra al dominio sin confirmación humana** (`/extractions/:id/confirm`).

### Modelo: `claude-sonnet-5` (elección coste/calidad)

| Modelo | Input $/1M | Output $/1M | Papel |
|---|---|---|---|
| `claude-sonnet-5` | $3 ($2 intro hasta 2026-08-31) | $15 ($10 intro) | **Default de extracción** |
| `claude-opus-5` | $5 | $25 | Escalación opcional: transcripciones de reunión largas/ambiguas |
| `claude-haiku-4-5` | $1 | $5 | No recomendado de inicio: la tarea exige detectar decisiones *implícitas*, acuerdos verbales y workarounds — donde el delta de calidad sí importa |

Justificación: extracción estructurada sobre lenguaje informal (chats Teams, notas de reunión, mezcla es/en) con inferencias no triviales ("esto es un acuerdo con un tercero", "esto es un workaround temporal") — Sonnet 5 da calidad casi-Opus en este tipo de tarea a un tercio del precio, y soporta structured outputs. El modelo va en config (`EXTRACTION_MODEL` env / columna `model` en `extraction_jobs`) para poder escalar a `claude-opus-5` por job sin tocar código.

### Structured output
SDK oficial `@anthropic-ai/sdk`, `client.messages.parse()` con `zodOutputFormat` (`@anthropic-ai/sdk/helpers/zod`). El schema vive en `@decis/core`:

```typescript
const DecisionCandidate = z.object({
  title: z.string(),
  summary: z.string(),
  decision_type: z.enum(["architecture", "product", "agreement", "workaround", "process"]),
  actors: z.array(z.string()),                 // quién decidió / con quién se acordó
  alternatives_considered: z.array(z.string()),
  is_temporary: z.boolean(),                   // workaround → deuda con revisión
  review_by_hint: z.string().nullable(),       // fecha/condición de revisión si se menciona
  counterparty: z.string().nullable(),         // p. ej. "equipo CRM" (caso idempotencia)
  evidence_hints: z.array(z.string()),         // "PR #470", URLs, work items citados
  source_excerpt: z.string(),                  // cita literal del fragmento (trazabilidad)
  confidence: z.enum(["high", "medium", "low"]),
});
const ExtractionResult = z.object({ candidates: z.array(DecisionCandidate) });
```

Restricciones a respetar: `additionalProperties: false` (el helper lo gestiona), sin schemas recursivos, sin `minLength`/`maximum` (el SDK los valida client-side). Guardas obligatorias: `parsed_output` puede ser `null`; comprobar `stop_reason` (`max_tokens` → subir límite; `refusal` → mostrar error). Primera request con schema nuevo paga compilación (cache de 24 h después). Los `evidence_hints` extraídos se pasan por `parseEvidenceRef()` (§7) para pre-rellenar evidencia en el paso de confirmación.

### Coste estimado
Fragmento típico: system prompt ~1,5K + pegado 2–6K tokens input; output 0,5–2K.
- Sonnet 5 (sticker): **~$0,02–0,05 por extracción**; con pricing intro ~$0,015–0,035.
- Uso realista de equipo (100–200 extracciones/mes): **< $10/mes**. Opus 5 puntual: ~$0,05–0,10/ud. El coste es despreciable; no condiciona el diseño.

### Key
`ANTHROPIC_API_KEY` como env **server-only** en Vercel (production y preview separadas) y `.env.local` gitignored. Jamás `NEXT_PUBLIC_*`; solo se lee dentro de `lib/ai/extract.ts` (server). El endpoint de extracción exige scope `extract:run` + su rate limit propio para que un PAT filtrado no queme cuota.

---

## 7. Enlaces a evidencia

**Empezar con enlaces profundos + metadata manual opcional; integración API solo como fase 2.** El caso de uso estrella (enlazar PR #470 a la decisión de marzo y pegar el permalink en una discusión) funciona sin ninguna API externa.

`parseEvidenceRef()` en `@decis/core` normaliza input libre a `{ kind, provider, url, external_id }`:

| Input | Resultado |
|---|---|
| `https://github.com/org/repo/pull/470` | `kind: pr, provider: github, external_id: org/repo#470` |
| `pr:470` / `#470` | resuelto contra `projects.default_repo` (config por proyecto) |
| SHA 7–40 hex | `kind: commit` + URL construida sobre default repo |
| `https://dev.azure.com/{org}/{proj}/_workitems/edit/267417` / `ado:267417` | `kind: work_item, provider: azure_devops` |
| `…/_git/{repo}/pullrequest/{id}` | `kind: pr, provider: azure_devops` |
| URL genérica | `kind: url` |
| texto pegado / fecha+notas | `kind: chat` / `kind: meeting` (contenido inline en `meta`) |

Tabla `evidence` (dominio, la detalla otro agente) con `title` y `state` **opcionales y cacheados** (`meta jsonb`, `fetched_at`). Fase 2 (solo si se echa de menos): botón "hydrate" o cron suave que rellena título/estado vía GitHub REST (fine-grained PAT read-only) y ADO REST (PAT) — tokens como env server-only por workspace, nunca requisito para que el enlace funcione. Los permalinks propios (`/d/[publicId]`, `publicId` = nanoid de 8–10 chars sobre la decisión) requieren sesión: RLS decide si el que hace clic ve algo.

---

## 8. Búsqueda

**v1: Postgres FTS + trigram, sin servicios externos.**

- Columna generada en `decisions`: `search_tsv tsvector generated always as (to_tsvector('spanish', coalesce(title,'') || ' ' || coalesce(summary,''))) stored` + GIN. Ídem en `decision_events` sobre el body.
- El corpus mezcla castellano e identificadores ingleses (`unique(campaignId, contactId)`, "PR #470") que el stemmer español destroza → complementar con **`pg_trgm`**: GIN trigram sobre `title` y `body` para matching de identificadores/substrings.
- Query: función SQL `search_decisions(ws uuid, q text)` (rpc) que une FTS (`websearch_to_tsquery('spanish', q)`, rankeado con `ts_rank`) + trigram (`similarity`) sobre decisiones y eventos, agrupando eventos bajo su decisión. `security invoker` para que RLS filtre.

**pgvector — fase posterior, con criterio de activación explícito.** Merece la pena cuando se den ambas: (a) corpus > ~500 decisiones+eventos, y (b) fallos de recall reproducibles en queries semánticas o cross-lingüe ("¿qué decidimos sobre duplicados de campañas?" no matchea "wave identity"). Implementación llegado el día: columna `embedding halfvec` + HNSW, embedding calculado en el write (Server Action/trigger vía Edge Function), ranking híbrido RRF (FTS + vector). No construir nada de esto en v1 — ni la columna.

---

## 9. Realtime / colaboración

**No en v1.** Argumento: equipo de un dígito de usuarios, frecuencia de escritura baja (decisiones/semana, no /segundo), timeline append-only que se lee al navegar. `revalidatePath` tras cada Server Action + refetch en navegación cubren la frescura. Supabase Realtime añadiría canales, autorización de canales y estados de reconexión para resolver un problema que no existe. Único punto donde podría tentarse (estado del job de extracción) tampoco lo necesita: la extracción es síncrona. Revisitar solo si aparece un caso real de "dos personas discutiendo la misma decisión en vivo" — y aun entonces, empezar por presencia, no por sync de datos.

---

## 10. Entornos y CI

- **Local**: `supabase start` (Docker) + `bun dev`. `seed.sql` con workspace/proyecto/decisiones demo. `supabase db reset` como reset total.
- **Cloud**: 2 proyectos Supabase — `decis-staging` y `decis-pro`. Vercel: env `preview` → staging, `production` → pro. (Los preview deployments comparten la DB de staging: aceptable a esta escala y evita pagar branching de Supabase.)
- **`ci.yml`** (PR): `bun install` → biome check → `tsc --noEmit` → `bun test` → levanta supabase en el runner (Docker) y `supabase db reset` (valida que las migraciones aplican limpias desde cero) → `supabase gen types` + diff contra el committeado (falla si el types file está desincronizado) → `next build`.
- **`migrate.yml`** (push a `main`): `supabase link --project-ref $STAGING_REF && supabase db push` automático; job de pro gated con **GitHub Environment con required reviewer** (aprobación manual de un clic) antes de `db push` a `decis-pro`. Vercel despliega production tras el merge — orden: migración → deploy.
- **Secrets por entorno**: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` (públicas), `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `ANTHROPIC_API_KEY` (server-only). GitHub Actions: `SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_{STAGING,PRO}`.

---

## 11. Tablas de infraestructura

(Solo tenancy/auth/tokens/jobs — el modelo de dominio `projects/decisions/decision_events/evidence/decision_relations` lo detalla otro agente; la única imposición desde aquí es `workspace_id NOT NULL` denormalizado + RLS con el helper de §2, y events sin policies de UPDATE/DELETE.)

| Tabla | Columnas clave | Notas |
|---|---|---|
| `workspaces` | `id uuid pk`, `name`, `slug unique`, `created_by → auth.users`, `created_at` | |
| `workspace_members` | `workspace_id fk`, `user_id → auth.users`, `role workspace_role`, `created_at`, **pk(workspace_id, user_id)** | Policy propia sin recursión (helper definer) |
| `profiles` | `user_id pk → auth.users`, `display_name`, `avatar_url`, `created_at` | Poblada por trigger en `auth.users` |
| `invitations` | `id`, `workspace_id`, `email`, `role`, `token_hash unique`, `invited_by`, `expires_at`, `accepted_at`, `accepted_by` | Unique parcial `(workspace_id, email) where accepted_at is null` |
| `api_tokens` | `id`, `user_id`, `name`, `token_prefix`, `token_hash unique`, `scopes text[]`, `last_used_at`, `expires_at`, `revoked_at`, `created_at` | Solo hash; el token es del usuario (RLS decide workspaces vía membership) |
| `rate_limit_counters` | `token_id`, `bucket`, `window_start`, `count`, pk(token_id, bucket, window_start) | Mantenida por la RPC `check_rate_limit`; purga con cron pg o `delete` oportunista |
| `extraction_jobs` | `id`, `workspace_id`, `project_id`, `created_by`, `source_kind` (`chat`\|`meeting_notes`\|`other`), `raw_text`, `model`, `status` (`done`\|`failed`\|`confirmed`\|`discarded`), `candidates jsonb`, `usage jsonb`, `error`, `created_at`, `confirmed_at` | Staging del paso IA; auditoría de coste en `usage` |

---

## 12. Dependencias y flags

Dependencias de runtime a aprobar (todas mainstream, versiones en `catalog:`): `next`, `react`, `@supabase/supabase-js`, `@supabase/ssr`, `hono`, `@hono/zod-validator`, `zod`, `@anthropic-ai/sdk`, `jose` (mint JWT del puente PAT), `nanoid` (publicId), `tailwindcss` v4 + shadcn/ui, `citty` (CLI). Dev: `@biomejs/biome`, `supabase` CLI, `typescript`.

Riesgos asumidos conscientemente: (1) el puente PAT→JWT depende del secret legacy de Supabase — documentado, con fallback definido; (2) previews compartiendo DB staging — aceptable en equipo pequeño, revisitar si entra gente externa; (3) sin cola de jobs para extracción — correcto mientras la extracción sea síncrona de segundos; si algún día se ingieren transcripciones de horas, introducir una tabla-cola + cron antes que un servicio externo.