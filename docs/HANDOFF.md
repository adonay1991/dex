# Handoff — estado al publicar el repositorio (2026-08-07)

> Escrito en castellano y sin pareja en inglés, a diferencia del README y de OPERATOR:
> esto no es documentación de producto, es una nota de estado entre máquinas — como
> `docs/design/DESIGN.md`. Caduca cuando el CI esté en verde; entonces bórrala y deja lo
> que sobreviva en OPERATOR.

Para la sesión que abra este repositorio en la otra máquina. Explica qué cambió el
2026-08-07, por qué el CI está en rojo y qué hace falta para levantar el proyecto desde
cero.

## 1. Lo que cambió

El repositorio **ya tiene remoto**: `adonay1991/dex`, **privado**, rama `main`.

Privado no es opcional: `scripts/backfill-casara-july.ts` contiene 19 decisiones internas
de casara (Atlax) con commits, ficheros y razonamiento. No lo hagas público.

Nada más ha cambiado. El último commit de producto sigue siendo `b0d164e` (27-07-2026, el
volcado de las 19 decisiones de julio). El estado funcional es el de `DESIGN.md` §11: F0 a
F3 cerradas, tres pasadas adversariales aplicadas, producto bilingüe, 178 pruebas y 4
suites SQL en verde **en local**.

La cuenta de GitHub para este repositorio es la personal, `adonay1991`. La cuenta activa
del sistema suele ser la de trabajo (`aguilarte2023`): cambia solo para operaciones de red
y restaura siempre después.

## 2. El CI está en rojo, y no es culpa del producto

El primer push disparó `.github/workflows/ci.yml` por primera vez en la vida del proyecto —
hasta ahora no había remoto, así que nunca se había ejecutado. Falló en los dos jobs
([run 31160448068](https://github.com/adonay1991/dex/actions/runs/31160448068)).

**Los dos fallos son del workflow, no del código.** Dicho de otro modo: dos guardas están
haciendo exactamente lo que se escribió que hicieran, y lo que no cumple su parte del trato
es el fichero de CI.

### 2.1 Job `db` — exit code 3

`rls_tenancy_test.sql` **PASS** y `domain_behavior_test.sql` **PASS**. Aborta el tercero:

```
psql:supabase/tests/embeds_test.sql:82: ERROR:
  the seed must contain consequence_observed events for this guard to mean anything
```

La guarda está en `supabase/tests/embeds_test.sql:67` (psql atribuye el error a la línea
82, donde cierra el bloque `do $$`). El test exige una base **sembrada** — eventos
`consequence_observed`, una relación `conflicts_with` — porque un embed que se comprueba
contra cero filas no comprueba nada. El job solo ejecuta `supabase db start`, que aplica
las migraciones y para. Nadie siembra. El test prefiere abortar antes que pasar en verde
sobre una base vacía, que es justo el fallo silencioso que existe para atrapar.

### 2.2 Job `checks` — exit code 1

`bun test` incluye `apps/web/src/lib/embeds.test.ts`, que necesita PostgREST vivo. Cuando
no lo encuentra y `CI=true`, **falla a propósito** (`expect(inCi).toBe(false)`, línea 62).
El comentario del propio fichero lo explica:

> una guarda que deja de correr en silencio es peor que no tener guarda, porque la suite
> se sigue leyendo verde.

El job `checks` no levanta ningún stack. De nuevo: el test cumple, el workflow no.

## 3. El arreglo, que está sin hacer y por qué

No es un parche de una línea, y por eso se dejó pendiente de decisión en vez de improvisarlo:

- El job con base de datos usa `supabase db start`, que arranca **solo Postgres**. Las
  suites SQL se conforman con eso, pero `embeds.test.ts` habla por HTTP con **PostgREST**,
  que solo levanta `supabase start` (stack completo, y más lento).
- Ninguno de los dos jobs siembra. El sembrador que existe, `scripts/dev-seed.sh`, **no es
  reutilizable en CI tal cual**: depende de `docker exec supabase_db_dex` y de leer
  `apps/web/.env.local`. Haría falta un camino de seed que derive las claves de
  `supabase status`.

La forma que encaja con el diseño: **un solo job con base de datos** que levante el stack
completo, siembre, y ejecute ahí tanto las suites SQL como las pruebas que necesitan la
base; y que `checks` se quede con las unitarias, que son la mayoría y corren en segundos.

Mientras tanto, **el gate real sigue siendo `bun run ci:local`**, igual que antes de haber
remoto. Un CI rojo en GitHub no bloquea nada: no hay despliegue conectado ni protección de
rama.

## 4. Arrancar en una máquina nueva

```bash
git clone https://github.com/adonay1991/dex.git
cd dex
bun install
bun run db:start          # Supabase local en Docker + migraciones
bun run dev:env           # escribe apps/web/.env.local desde `supabase status`
bun run db:seed           # usuario de desarrollo + workspace "atlax" + los 3 casos de casara
bun run --filter '@dex/web' dev    # http://localhost:3100
# acceso: adonay@dex.local / dex-local-dev-1
```

Requisitos: **Bun** (nunca npm ni yarn), **Docker** y la **CLI de Supabase** (verificado con
la 2.109.1). `scripts/dev-seed.sh` además usa `python3` y `curl`.

El nombre del contenedor (`supabase_db_dex`) lo deriva la CLI del `project_id` de
`supabase/config.toml`, así que todos los `docker exec` de los scripts y de OPERATOR
funcionan igual en la máquina nueva.

Después, el gate completo: `bun run ci:local`.

## 5. Los datos no viajan en el repositorio

Esto es lo que más fácil se olvida. El repositorio lleva el **esquema** y los **scripts**;
las decisiones viven en el Postgres local de cada máquina. Un clon nuevo arranca con una
base vacía.

Lo reconstruible con scripts:

```bash
bun run db:seed                          # DEC-1..DEC-6, los 3 casos de casara
bun scripts/backfill-casara-july.ts      # DEC-7..DEC-25, las 19 decisiones de julio
```

Lo que **no** se reconstruye: cualquier decisión capturada a mano en la otra máquina. Para
eso hay que llevarse un volcado — el procedimiento entero está en OPERATOR §4, y el resumen
es:

```bash
docker exec supabase_db_dex pg_dump -U postgres -d postgres -Fc > ~/dex-backups/dex-$(date +%F).dump
```

A 2026-08-07 la máquina de origen (el Mac) tenía **25 decisiones, 94+ eventos y 14
relaciones**, todas provenientes de esos dos scripts. Si eso sigue siendo cierto, no hace
falta ningún volcado: los scripts bastan.

## 6. Trabajar en dos máquinas

- **Un escritor por checkout.** Si las dos máquinas van a tocar el repositorio a la vez,
  ramas separadas; nunca cambiar de rama en un checkout que otro está usando.
- **Las bases de datos no se sincronizan.** Son dos Postgres locales independientes. Hasta
  que exista el proyecto de Supabase en la nube (OPERATOR §3), cada máquina tiene su propio
  historial de decisiones y solo coinciden en lo que generan los scripts de seed.
- El stack de Supabase del Mac quedó **parado** el 2026-08-07 (los contenedores ya no
  existen; los volúmenes `supabase_db_dex`, `supabase_edge_runtime_dex` y
  `supabase_storage_dex` siguen intactos y `bun run db:start` los recupera).

## 7. Lo que sigue abierto

1. **Arreglar el CI** — §3 de este documento. Decisión pendiente.
2. **Proyecto de Supabase en la nube** — lo va a montar el operador desde la máquina Linux.
   Es la vía para que las dos máquinas compartan datos de verdad. Ver OPERATOR §3.
3. **Los 6 hallazgos de seguridad de casara aplazados el 09-07** siguen sin revisar; su
   condición de revisión venció y por eso Salud abre con 3 deudas vencidas. Es contenido,
   no código.
4. **Si se importan los 18 ADRs de casara**: ninguno lleva fecha y el importador cae en
   `mtime`, así que los 18 aterrizarían el mismo día. Habría que derivar la fecha del primer
   commit de git de cada fichero antes de importarlos.

El resto del estado, con el detalle de qué se entregó en cada fase y qué encontró cada
pasada adversarial, está en `docs/design/DESIGN.md` §11.
