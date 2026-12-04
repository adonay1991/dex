# Dex

> [English](README.md) · **Español** — son dos ficheros que se mantienen a mano y en
> paralelo. Cambiar solo uno es dejar el cambio a medias: edita los dos, en el mismo
> commit.

Registro de decisiones con una línea de tiempo viva: se captura la decisión donde se toma
(CLI, agentes, chats pegados, panel), se le engancha la evidencia (commits, PRs, work
items, extractos de conversación) y, cuando meses después el trade-off pasa factura, se
vuelve al hilo entero y se discute con recibos.

**Diseño (canónico):** [docs/design/DESIGN.md](docs/design/DESIGN.md) — contrato congelado
(§3), modelo de dominio, flujos de captura, arquitectura, fasificación. Está escrito en
castellano; el material de investigación vive en
[docs/design/research/](docs/design/research/), también en castellano.
**Operación:** [docs/OPERATOR.md](docs/OPERATOR.md) — stack local, el gate, copias de
seguridad y todo lo que exige credenciales. Versión en castellano:
[docs/OPERATOR.es.md](docs/OPERATOR.es.md).

## Estructura

```
apps/web            → panel Next.js + la /api/v1 con la que habla el CLI
packages/core       → @dex/core — el contrato hecho código: enums, máquina de estados, ids,
                      tokens, parseo de evidencia, schemas Zod (fuente única de verdad)
packages/cli        → CLI dex — registrar, listar, buscar, enlazar, reemplazar, atar a una
                      unidad de trabajo, ver el estado (health) y exportar (`dex --help`)
packages/api-client → cliente tipado de /api/v1
supabase/           → configuración, migraciones SQL, suites de RLS y de dominio
scripts/            → utilidades del stack local (entorno, semilla, suites SQL) e importadores
```

## Desarrollo

```bash
bun install
bun run db:start                    # Supabase local (Docker) + migraciones
bun run dev:env                     # escribe apps/web/.env.local a partir de `supabase status`
bun run db:seed                     # usuario de desarrollo + workspace "atlax" + los 3 casos de casara
bun run --filter '@dex/web' dev     # http://localhost:3100
```

El gate es `bun run ci:local`: `lint`, `typecheck`, `bun test`, `test:db` y `build`, en ese
orden, y se detiene en el primer fallo. `test:db` ejecuta las suites SQL de
`supabase/tests/` y necesita el stack levantado — aquí `psql` no está en el PATH, así que
entra por `docker exec` en el contenedor `supabase_db_dex`. Desde el 07-08-2026 el
repositorio tiene remoto (`adonay1991/dex`, privado), así que `.github/workflows/ci.yml` se
ejecuta en cada push y en cada pull request, en dos jobs: `checks` se lleva el lint, el
typecheck, las suites que no necesitan base de datos y el build; `db` levanta el stack
completo de Supabase, **lo siembra**, y ejecuta las dos guardas que afirman contra filas
reales. La primera ejecución, antes de ese reparto, salió roja en los dos jobs por falta de
ese seed. Para qué sirve cada paso, cómo levantar el proyecto en una segunda máquina, las
copias de seguridad y lo que exige credenciales:
[docs/OPERATOR.es.md](docs/OPERATOR.es.md).

Convenciones: Bun siempre (nunca npm ni yarn; el binario `dex` es un punto de entrada `.ts`
y requiere Bun — la distribución compilada llegará cuando el CLI salga del monorepo) ·
versiones centralizadas en el `catalog:` de la raíz ·
Supabase JS (HTTP) para **todo** el acceso a datos en runtime — ningún driver TCP en
ninguna parte · el código, las claves de diccionario y los identificadores van en inglés;
la interfaz se lee en castellano y en inglés, con el idioma en la URL (`/es/…`, `/en/…`) y
los textos en `apps/web/src/i18n/dictionaries/{en,es}/` · TypeScript fijado en 6.x por
ahora (adoptar el compilador nativo de 7.x es una decisión aparte y deliberada).
