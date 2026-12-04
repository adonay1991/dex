# Guía del operador — lo que solo puedes hacer tú

> [English](OPERATOR.md) · **Español** — son dos ficheros que se mantienen a mano y en
> paralelo. Cambiar solo uno es dejar el cambio a medias: edita los dos, en el mismo
> commit.

Todo lo de este repositorio funciona en local y sin cuentas externas. Lo que aparece más
abajo es lo que exige credenciales o una acción hacia fuera: está implementado, protegido
por variables de entorno y documentado — nunca se ejecuta solo.

## 1. Desarrollo local (sin credenciales)

```bash
bun install
bun run db:start      # Supabase local (Docker)
bun run dev:env       # escribe apps/web/.env.local a partir de `supabase status`
bun run db:seed       # usuario de desarrollo + workspace "atlax" + los 3 casos de casara
bun run --filter '@dex/web' dev     # http://localhost:3100
# acceso: adonay@dex.local / dex-local-dev-1
```

El idioma vive en la URL: una dirección sin idioma redirige a `/es/…` o `/en/…` —
castellano salvo que el navegador pida otra cosa y, a partir de ahí, el último que
estuvieras leyendo, que queda recordado en una cookie `dex-locale`. El conmutador del pie
de la barra lateral lleva a la misma página en el otro idioma. `/api`, `/auth` y los
enlaces permanentes `/d` no llevan idioma y no se redirigen nunca.

Gate completo: `bun run ci:local`. Ejecuta `lint`, `typecheck`, `bun test`, `test:db` y
`build`, en ese orden, y se detiene en el primer fallo. Son las mismas comprobaciones que
`.github/workflows/ci.yml`, repartidas allí en dos jobs: `checks` para todo lo que no
necesita base de datos, y `db` para el stack completo — levantado, sembrado, y solo
entonces medido. El workflow se ejecutó por primera vez el 07-08-2026, el día que el
repositorio tuvo remoto, y falló en los dos jobs: ninguno sembraba la base de datos que
exigen `embeds_test.sql` y `embeds.test.ts`, y las guardas prefieren abortar a pasar sobre
una base vacía. Arreglado ese mismo día: en verde en los dos jobs desde el PR #1, `checks`
en 51 s y `db` en 2 min 39 s.

Tres pasos merecen una nota:

- **`bun test`** lleva `DEX_REQUIRE_DB=1` dentro de `ci:local`. La guarda de embeds se
  salta a sí misma cuando no alcanza PostgREST, que es lo correcto en un portátil con
  Docker apagado y lo equivocado aquí: el gate ya necesita el stack levantado para
  `test:db`, así que un salto silencioso sería un agujero en él. Con la variable puesta, no
  alcanzar el stack es un fallo. El job `db` del CI la pone igual, a través de
  `bun run test:embeds` y de `bun run test:api-db` (los `*.db.test.ts`, que recorren la API
  contra la base sembrada); `bun run test:unit` es la imagen simétrica — todo menos esos
  ficheros, para el job que no tiene base de datos.
- **`test:db`** (`scripts/db-test.sh`) necesita el stack local levantado. `psql` no está en
  el PATH, así que llega a la base de datos por `docker exec` en el contenedor
  `supabase_db_dex`; con el stack parado se detiene con `start it with: bun run db:start` en
  lugar de con un error de conexión. Antes de nada se niega a correr si falta en la base de
  datos algún fichero de `supabase/migrations/` — CI arranca siempre desde una base vacía;
  un stack local que lleva semanas encendido, no — y después ejecuta todos los
  `supabase/tests/*_test.sql`. Cada suite va envuelta en begin/rollback, de modo que el
  paso no deja filas detrás y se puede repetir.
- **`build`** no es redundante con `typecheck`: un export `use server` que no sea una
  función asíncrona pasa el lint y el typecheck, y solo revienta cuando Next.js compila.
  Construye `@dex/web` con el entorno de `apps/web/.env.local`, así que `bun run dev:env`
  tiene que haberse ejecutado al menos una vez.

Lo que el gate no hace: no reconstruye nunca la base de datos desde las migraciones
(`supabase db reset` sí, y se lleva por delante la semilla — vuelve a lanzar
`bun run db:seed` después), y no hay capa de navegador ni de extremo a extremo.

## 2. El CLI contra tu stack local

Crea un token en la aplicación (ajustes del workspace, `…/settings/tokens`) y después:

```bash
bun link --cwd packages/cli          # o ejecútalo así: bun packages/cli/src/index.ts
dex login --token dexp_… --api-url http://localhost:3100
dex use atlax/casara
dex "Restore same-campaign idempotency" -t architecture -w "premise disproved" --link PR#470
```

Para sesiones de agentes usa un **token de agente** (`dexw_…`, alcance de captura, TTL
corto) — nunca tu PAT personal. Lo que capturan los tokens de agente nace forzosamente como
`draft` y aterriza en `/{es|en}/{workspace}/triage`, a la espera de un gesto humano.

## 3. Cosas que dependen de ti (aquí no hay nada automático)

| Qué | Por qué depende de ti | Cómo activarlo |
|---|---|---|
| **Repositorio en GitHub** — **hecho (07-08-2026)** | Era solo local; ahora está subido para poder trabajarlo desde una segunda máquina. | `adonay1991/dex`, **privado** — y privado tiene que seguir: `scripts/backfill-casara-july.ts` contiene 19 decisiones internas de casara. Creado con `gh repo create dex --private --source . --push`. La cuenta gh activa suele ser la de trabajo (`aguilarte2023`): cambia a `adonay1991` para las operaciones de red y restaura después. |
| **Proyecto de Supabase en la nube** | Base de datos de producción + copias de seguridad (plan Pro ≈ 25 $/mes — el plan gratuito no tiene copias y se suspende). | Crea el proyecto y después `supabase link --project-ref <ref>` y `supabase db push`. Configura las variables de entorno en Vercel. |
| **Despliegue en Vercel** | Alojamiento + el cron semanal (ya lo declara `apps/web/vercel.json`: lunes a las 07:00 UTC). | `vercel link` y define `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_JWT_SECRET`, `NEXT_PUBLIC_APP_URL`, `CRON_SECRET`. |
| **Entrada con proveedor (Google / Microsoft)** — **aplazado, sin implementar** | No es un interruptor: es código que no ha escrito nadie. Nada dentro de `apps/web/src` llama a `signInWithOAuth`, así que ningún flujo de proveedor puede arrancar. `/auth/callback` existe, pero solo termina un flujo que empezó otro, y encender los proveedores en el panel de Supabase no cambia nada por sí solo. | Aplazado — has dicho que aún no lo necesitas, y el correo con contraseña es la única puerta. Para retomarlo: añade un botón de proveedor en `/{es\|en}/login` (`apps/web/src/app/[locale]/login/page.tsx`) que llame a `supabase.auth.signInWithOAuth({ provider, options: { redirectTo: <origin>/auth/callback } })`, registra el id y el secreto de cliente en cada consola (Microsoft = `azure`, tenant `common`) y habilita el proveedor en Supabase. |
| **Resumen semanal en Teams** | Necesita una URL de webhook entrante de tu canal de Teams, más `CRON_SECRET` — sin este último, `GET /api/cron/digest` responde 401 a todo el mundo, cron incluido. | Define **las dos**: `TEAMS_WEBHOOK_URL` y `TEAMS_WEBHOOK_WORKSPACE=<slug>`. La URL global solo se usa para el workspace que nombra (`teamsWebhookFor`, `apps/web/src/lib/digest.ts`), de modo que poner solo la URL no envía nada mientras el endpoint sigue respondiendo `200` con `"pushedToTeams": false` — un no-op silencioso. `TEAMS_WEBHOOK_URL_<SLUG>` (slug en mayúsculas, guiones → guiones bajos) es por workspace y no necesita pareja. Sin webhook alguno, el endpoint sigue devolviendo el markdown para que lo pegues tú. |
| **Extracción con IA dentro de la app** — **sin conectar** | La clave se anuncia, pero no la lee nadie: `grep -rn ANTHROPIC_API_KEY apps/web/src packages` no devuelve ninguna coincidencia. Poner hoy `ANTHROPIC_API_KEY` no cambia ningún comportamiento — ni el endpoint de extracción ni su interfaz están construidos. | El camino que funciona hoy es la skill `dex-extract` (`.claude/skills/dex-extract/`): el mismo contrato de extracción, ejecutado con tu suscripción de Claude, con los borradores registrados por el CLI. Conectar la versión in-app es trabajo pendiente, no un interruptor. |
| **Comprobación del secreto JWT** | La API del CLI convierte el PAT en un JWT de Supabase con el secreto HS256 heredado. | En un proyecto nuevo en la nube, confirma que existe `SUPABASE_JWT_SECRET` (Settings → API). Si Supabase llega a retirarlo, la alternativa está documentada en `docs/design/DESIGN.md` §7. |
| **Extensión de mensajes de Teams** | Publicar un paquete de aplicación exige permisos de administrador del tenant. | Fuera de alcance por ahora: el mismo resultado se consigue pegando el texto en la app (bandeja de F2) o ejecutando `dex-extract`. |

## 4. Copias de seguridad — léelo antes de ejecutar `supabase db reset`

> **`supabase db reset` borra todas las decisiones que hayas registrado.** Tira la base de
> datos y vuelve a aplicar las migraciones; `bun run db:seed` después restaura únicamente el
> usuario de desarrollo, el workspace "atlax" y los 3 casos de casara — jamás tus propias
> capturas. Todo vive en el Postgres local de Docker (`supabase_db_dex`): no hay proyecto en
> la nube, y el remoto de git lleva código, no datos — un clon en otra máquina arranca
> vacío. No existe ninguna otra copia. Un reset sin volcado previo es irrecuperable. Haz
> antes el volcado de abajo.

`dex export` es el camino previsto a largo plazo, pero **hoy no sirve**: necesita un token
de API y `api_token` tiene 0 filas, y `dex` no está en el PATH (`bun link --cwd
packages/cli` no se ha ejecutado nunca). Hasta que emitas un token en los ajustes
(`…/settings/tokens`) y enlaces el CLI, la copia que funciona es un volcado sacado
directamente del contenedor.

### Copia de rescate — antes de cualquier reset

```bash
mkdir -p ~/dex-backups
docker exec supabase_db_dex pg_dump -U postgres -d postgres -Fc > ~/dex-backups/dex-$(date +%F).dump
```

Y además una copia legible sin Postgres de por medio:

```bash
docker exec supabase_db_dex psql -U postgres -d postgres -At -c "select jsonb_pretty(jsonb_agg(to_jsonb(d) - 'search_tsv' order by d.number)) from decision d" > ~/dex-backups/decisions-$(date +%F).json
```

### Volver a leer un volcado

Restaura en una base de datos desechable y consúltala ahí — nunca sobre el stack en marcha:

```bash
docker exec supabase_db_dex createdb -U postgres dex_rescue
docker exec -i supabase_db_dex pg_restore -U postgres -d dex_rescue < ~/dex-backups/dex-2026-07-26.dump
docker exec supabase_db_dex psql -U postgres -d dex_rescue -c 'select number, title, status from decision order by number'
docker exec supabase_db_dex dropdb -U postgres dex_rescue
```

`pg_restore` sale con código 1 e imprime unos 150 errores sobre `supabase_admin`,
`pgbouncer` y los esquemas `auth`/`storage` — objetos de roles que una restauración normal
no puede asumir. Ninguno toca `public`. Verificado el 26-07-2026 con una ida y vuelta
completa: la base de datos de usar y tirar volvió con las mismas 6 decisiones y 16 eventos,
y con un md5 idéntico sobre las filas de decisión.

No lo atajes con `pg_dump --data-only`: `decision` y `decision_event` llevan
autorreferencias no diferibles (`merged_into_id`, `retracts_event_id`), y el apaño de
`--disable-triggers` exige un superusuario, que el rol local `postgres` no es.

En cuanto exista un proyecto en la nube, esto pasa a ser tarea de su proveedor. Hasta
entonces, el volcado de arriba es la única copia que existe.

## 5. Una segunda máquina

Levantar el proyecto desde un clon:

```bash
git clone git@github.com:adonay1991/dex.git
cd dex
bun install
bun run db:start          # Supabase local en Docker + migraciones
bun run dev:env           # escribe apps/web/.env.local a partir de `supabase status`
bun run db:seed           # usuario de desarrollo + workspace "atlax" + los 3 casos de casara
bun run --filter '@dex/web' dev    # http://localhost:3100
bun run ci:local          # el gate completo, una vez
```

Requisitos: **Bun** (nunca npm ni yarn), **Docker** y la **CLI de Supabase** (verificado con
la 2.109-2.110). `scripts/dev-seed.sh` usa además `python3` y `curl`. El nombre del
contenedor (`supabase_db_dex`) lo deriva la CLI del `project_id` de `supabase/config.toml`,
así que todos los `docker exec` de los scripts y de esta guía funcionan igual en cualquier
máquina — incluido un runner de CI.

**Las decisiones no viajan en el repositorio.** Este lleva el esquema y los scripts; las
filas viven en el Postgres local de cada máquina, y un clon nuevo arranca vacío. Dos
scripts reconstruyen lo reproducible:

```bash
bun run db:seed                          # DEC-1..DEC-6, los 3 casos de casara
bun scripts/backfill-casara-july.ts      # DEC-7..DEC-25, las 19 decisiones de julio
```

Lo capturado a mano en la otra máquina **no** está entre ellos: para eso hace falta un
volcado (§4).

Dos reglas mientras no exista el proyecto en la nube:

- **Un escritor por checkout.** Si las dos máquinas van a tocar el repositorio a la vez,
  ramas separadas; nunca cambiar de rama en un checkout que otro esté usando.
- **Las bases de datos no se sincronizan.** Son dos Postgres locales independientes, así que
  cada máquina tiene su propio historial y solo coinciden en lo que generan los scripts de
  seed. El proyecto en la nube de §3 es la salida.
