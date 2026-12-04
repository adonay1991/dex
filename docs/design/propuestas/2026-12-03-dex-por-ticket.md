# Propuesta de cambios al diseño: dex alrededor del ticket

> **Estado**: **aprobada por el operador el 2026-12-04**, con las respuestas del apartado D ·
> redactada el 2026-12-03
> **Enmienda**: `docs/design/DESIGN.md` §1, §2, §3, §4, §6 y §9. Cada cambio se lleva a su
> sección de DESIGN.md en la misma PR que lo implementa, para que el diseño no describa algo
> que el código todavía no hace; este fichero queda como registro de por qué cambió.
> Mientras tanto, donde DESIGN.md y esta propuesta discrepen, manda la propuesta.
> **Despliegue**: de momento dex vive solo en local, en el Mac mini (decisión del 2026-12-04);
> el proyecto de Supabase en la nube y Vercel quedan aparcados.
> **Origen**: conversación con el operador del 2026-12-03 y una prueba simulada del flujo
> (`/tmp/dex-sim`, efímera; el resumen está en el apartado B).

---

## A. Marco: lo que el operador decidió el 2026-12-03

Estas decisiones no se discuten en este documento; son el punto de partida de los cambios.

1. **dex arranca de cero.** No se rescatan las 28 decisiones del Postgres local de linux-dev.
2. **Toda decisión va asociada a un ticket de Azure DevOps** en los proyectos de Atlax
   (Casara, Orvian): todo desarrollo allí cuelga de un ticket, y la decisión se registra con su
   número. Lo valida dex si está conectado a ADO o, si no, el agente que la registra.
   *(Ampliado el 2026-12-04)* La regla vale para **todos** los proyectos, personales y de
   trabajo. En los personales no hay tickets ni plataforma de gestión, así que la decisión se
   ata a la unidad de trabajo que se esté desarrollando; cómo se identifica esa unidad lo
   propone C7.
3. **dex no se integra con Google Workspace.** Las transcripciones de Google Meet (Atlax activa
   la transcripción al grabar) las entrega el operador a mano cuando una reunión afecta a un
   ticket, porque la selección es muy específica.
4. **La captura gira alrededor del ticket.** Cuando se aborda un ticket, el agente registra las
   decisiones que afectan a ese desarrollo con su historia, de modo que meses después se pueda
   volver sobre los pasos y el agente detecte incongruencias entre decisiones (el caso tipo: un
   bug de Producto que va contra lo que se decidió en un PBI anterior).
5. **Tres fuentes de captura**: la transcripción que entrega el operador, las respuestas del
   operador a preguntas del agente y las decisiones que el agente toma solo durante el
   desarrollo autónomo.

Consecuencias que se dan por hechas en lo que sigue:

- La extracción masiva con modelo local (paso 4 del hub de agosto) deja de ser prioritaria: las
  transcripciones llegan de una en una y las lee el agente de la sesión.
- La integración principal no está en dex sino en el harness: al empezar un ticket, al
  preguntar y al cerrar.
- Reparto entre herramientas: **dex** es la fuente de verdad de toda decisión atada a un ticket;
  **urd**, del porqué técnico atado a una línea de código; **nahuali**, del estado del trabajo,
  las preguntas mientras están abiertas y las lecciones. Una pregunta respondida que afecta a un
  ticket se registra en dex y nahuali solo guarda la referencia `DEC-n`.

## B. La prueba que respalda los cambios

Escenario ficticio de Casara: un PBI de septiembre (900101) quitó la restricción única
`(campaign_id, contact_id)` en leads apoyándose en un acuerdo verbal con el CRM; en diciembre
Producto abre un bug (900245) por leads duplicados, y en la reunión el CRM desmiente la premisa.
El bug **no** estaba enlazado en ADO con el PBI antiguo. Un subagente, sin saber qué se buscaba,
hizo de agente de desarrollo con ADO, dex, urd, nahuali y las respuestas del operador simulados.

Resultado:

- Detectó la contradicción antes de tocar código y enlazó la decisión nueva como `supersedes`
  de la de septiembre, con el porqué.
- Vio que el parche de 24 h quedaba obsoleto y que la decisión de no reiniciar el estado del
  lead seguía viva (la reafirmó como evento).
- Preguntó al operador solo lo que la reunión dejó abierto.
- Registró 5 decisiones, todas con ticket: 1 de la transcripción, 1 de respuesta del operador,
  3 autónomas en borrador.
- Lo que trajo las decisiones relevantes fue cruzar los ficheros que iba a tocar; la búsqueda
  por palabras metió una decisión ajena (identidad de waves) solo por compartir “duplicados”.

Límites: las respuestas del operador estaban guionizadas, el código no se compiló y el protocolo
se le dio escrito en el encargo; en la realidad vivirá en una skill o un hook, y eso no se ha
probado.

---

## C. Los cambios

### C1. Un borrador no sustituye a nada hasta que se acepta

**Problema.** En la prueba, el agente registró su propuesta técnica como borrador y la enlazó
como `supersedes` de la decisión anterior; la anterior pasó a `superseded` al instante. Si el
operador rechaza el borrador, la decisión anterior queda muerta sin nada que la reemplace.

**Hoy en el código.** Confirmado: `supersede_decision`
(`supabase/migrations/20260726130000_supersede_guards.sql`) rechaza un sucesor terminal
(`superseded`, `reverted`, `merged`) pero acepta uno en `draft`, e inserta en el acto el evento
`superseded` en el predecesor.

**Propuesta.**
- Las relaciones que transicionan (`supersedes`; también `reinstates` si se le da efecto) creadas
  desde un sucesor en `draft` quedan **pendientes**: se guarda la relación con una marca
  `pending_until_accepted` y el predecesor no cambia de estado.
- Al promover el borrador a `decided` (gesto humano, como hoy), la misma transacción aplica las
  transiciones pendientes. Al descartarlo, las relaciones pendientes se retiran.
- Mientras tanto, el predecesor muestra un aviso: “hay una propuesta en borrador que lo
  sustituiría (DEC-n)”. Health lo cuenta como asunto abierto.
- `conflicts_with` no transiciona y puede crearse desde un borrador sin espera; es justo la
  señal que se quiere que salga pronto.

**Enmienda**: §4.6 y §3 (vocabulario de relaciones sin cambios; cambia cuándo surten efecto).

### C2. Pruebas prometidas que se vigilan

**Problema.** En la reunión simulada el CRM prometió un correo confirmando que no reenvía a
propósito. Es exactamente lo que faltó en el caso real de septiembre: un acuerdo verbal que nadie
dejó por escrito. Hoy solo puede registrarse como evento `noted`, que nada vigila.

**Propuesta.**
- Nueva forma de prueba **pendiente**: `evidence` con `attrs.pending = true`, quién la debe
  (`attrs.owed_by`, texto o `external_party`) y fecha límite (`attrs.due`).
- Overlay derivado nuevo `evidence_pending` (como `review_overdue` y `no_evidence`, no es un
  estado) y entrada en Health y en el digest cuando vence.
- Adjuntar la prueba real cierra la pendiente; si no llega, el aviso sigue, y una decisión de
  tipo `agreement` con prueba pendiente vencida se señala como acuerdo sin respaldo.
- CLI: `dex link <id> --pending "correo del CRM confirmando X" --owed-by "CRM" --due 2026-12-10`.

**Enmienda**: §3 (overlays derivados), §8 (Health).

### C3. Una decisión puede tener varios orígenes

**Problema.** La reunión dejó abierto qué hacer con los duplicados existentes y lo cerró el
operador respondiendo al agente. El agente no sabía si registrar el origen como reunión o como
pregunta, y eligió uno.

**Hoy en el código.** El esquema no guarda el origen en absoluto: `decision.captured_via` es el
**canal** (`cli`, `dashboard`, `extraction`, `api`), no de dónde sale la decisión. Quién decide
sí está cubierto por `decision_participant` con roles (`decider`, `consulted`, `informed`,
`affected`).

**Propuesta.**
- El origen se modela en los **eventos**, no en la decisión: cada evento transicional lleva
  `origin` con uno de `meeting`, `operator_answer`, `agent_autonomous`, `manual`. Una decisión
  propuesta en una reunión (`proposed`, origen `meeting`) y cerrada por el operador
  (`decided`, origen `operator_answer`) cuenta su historia tal como pasó.
- La transcripción se enlaza como prueba `meeting` (con extracto) del evento correspondiente;
  la respuesta del operador, como `chat_excerpt` con el texto literal de la pregunta y la
  respuesta.
- Regla de estado inicial según el origen del evento que la crea: `agent_autonomous` nace
  `draft`; `meeting` y `operator_answer` registrados por un agente también nacen `draft` salvo
  que el operador lo haya dicho en esa misma conversación (ver pregunta abierta 1).
- `captured_via` se queda como está: sigue siendo útil para saber por dónde entró.

**Enmienda**: §3 (nuevo enum `event_origin`), §4, §6.

### C4. Suposición no es decisión

**Problema.** Una de las tres decisiones autónomas de la prueba era “la migración da por hecho que el
historial de llamadas vive en `calls.lead_id`”. No es una decisión sobre el producto ni sobre la
arquitectura: es algo que el agente no pudo comprobar.

**Propuesta.**
- Criterio escrito para el agente (en la skill del flujo, C6): una decisión es una elección
  entre alternativas que alguien podría cuestionar dentro de un mes; una suposición es un hecho
  que no se pudo verificar. Las suposiciones van al guess-log (`urd guess` si son sobre código,
  `nahuali note --tag guess` si son de proceso), no a dex.
- Si una decisión depende de una suposición, la decisión lo cita en su porqué y enlaza el guess;
  dex no gana una entidad nueva.

**Enmienda**: §6.1 (snippet para agentes) y la skill del flujo.

### C5. Las notas de urd no pueden quedarse apuntando a decisiones muertas

**Problema.** En la prueba, tres notas de urd seguían justificando el código antiguo (“sin
unique a propósito, ver DEC-1”) después de que DEC-1 quedase sustituida. Una de ellas ya
apuntaba a una línea que no existía.

**Matiz.** Esto se observó en el simulador. No se ha comprobado cómo se comporta urd real al
moverse el código (tiene `bind` y `audit`, que podrían cubrir parte).

**Propuesta.**
- Convención: una nota de urd que se apoya en una decisión cita su `DEC-n`.
- Cuando una decisión pasa a `superseded`, `reverted` o `merged`, la consulta de contexto
  (C6) cruza las notas de urd de los ficheros afectados y señala las que citan decisiones
  terminales: “esta nota justifica el código con DEC-1, que ya no rige”.
- El agente que sustituye la decisión actualiza o retira esas notas en el mismo ticket.
- Pendiente de verificar con urd real antes de diseñar más: si sus notas sobreviven a cambios
  de línea y si se pueden retirar.

**Enmienda**: ninguna en dex más allá de citar `DEC-n`; el cruce vive en el script de contexto.

### C6. La consulta de contexto por ticket

**Problema.** Es la pieza que hizo funcionar la prueba, y dex no la tiene: hoy hay
`dex search`, por texto. En la prueba, el bug no estaba enlazado en ADO con el PBI antiguo;
lo encontró el cruce de ficheros. La coincidencia por palabras trajo ruido.

**Propuesta.**
- Las decisiones guardan los **ficheros o módulos que afectan** (`decision_scope`: ruta o
  patrón por repo), rellenados por el agente al registrar.
- Endpoint y comando `dex context <ticket> --files a,b`, que devuelve las decisiones
  candidatas con **por qué sale cada una**, en este orden de peso:
  1. mismo ticket;
  2. tickets relacionados en ADO (parent, related, predecessor);
  3. solape de ficheros o módulos;
  4. tema, solo para desempatar o completar, nunca como única razón para salir si hay
     resultados de 1-3.
- Para mirar las relaciones de ADO hace falta acceso a ADO: en v1 las pasa el agente
  (`--related 900101,900150`, que obtiene con `az boards`); cuando dex tenga conexión propia
  con ADO, las resuelve él.
- Fuera de dex, un script del harness (`ticket-context.sh <id>`) compone el informe completo:
  `dex context` + `urd blame`/`urd brief` de los ficheros + `nahuali status`/`recall`. Se
  ejecuta en el mismo momento que `ticket-tab.sh`.
- La comparación entre lo que pide el ticket y las decisiones candidatas la hace el agente de la
  sesión: dex no necesita un juez propio.

**Enmienda**: §6.1, §7 (API), §9 (nueva fase).

### C7. Unidad de trabajo obligatoria (marco A.2 llevado al esquema)

No salió de la prueba, pero los cambios anteriores lo presuponen y conviene dejarlo escrito.

Hoy el mínimo obligatorio es el título (§4.7) y el work item es una prueba opcional. La regla
del operador vale para todos los proyectos, y en los personales no hay tickets, así que lo
obligatorio no puede ser “un ticket de ADO” sino **una unidad de trabajo**, con un tipo según
el proyecto.

**Propuesta.**
- Cada decisión aceptada lleva una **unidad de trabajo** (`work_unit`): un par
  `(kind, ref)` guardado como columna de la decisión, no como una prueba más, porque es la clave
  por la que la busca `dex context`.
- Cada proyecto declara en su configuración qué tipo usa (`work_unit_kind`):

  | Proyecto | `kind` | `ref` | Quién lo valida en v1 |
  |---|---|---|---|
  | Atlax (Casara, Orvian) | `azure_devops` | número del work item (`284996`) | el agente, con `az boards work-item show` |
  | Personales | `slug` | el slug de la unidad de trabajo del harness (`diseno-ticket-centrico`) | el agente, comprobando que existe la rama `<tipo>/<slug>` o la tarjeta de nahuali con ese slug |

- El **slug** es el identificador que ya usa el harness para cada unidad de trabajo en
  cualquier repo: el del worktree (`../<repo>-wt/<slug>`), el de la rama (`feat/<slug>`) y el
  de la tarjeta de nahuali. Se reutiliza en vez de inventar un sistema de tickets para lo
  personal: el agente ya lo tiene a mano al empezar el trabajo, y así dex, nahuali y git
  comparten una misma clave. En Atlax el slug ya empieza por el id del ticket
  (`284996-<kebab>`), de modo que las dos formas se cruzan sin ambigüedad.
- La PR de GitHub, cuando la haya, entra como prueba `pull_request` de la decisión. No sustituye
  al slug porque llega al final del trabajo y muchas decisiones se toman antes.
- Para decisiones de un proyecto personal que no salen de ninguna unidad de trabajo (por ejemplo,
  una conversación de diseño sin rama), el agente abre la unidad en nahuali
  (`nahuali update <slug> --status not-started`) y ata la decisión a ese slug. Así no hay
  decisiones huérfanas y la regla no tiene excepciones.
- La restricción vive en Postgres: aceptar una decisión exige `work_unit` no nulo y del tipo que
  declara su proyecto. dex guarda quién validó la referencia (`work_unit_verified_by`); cuando
  tenga conexión con ADO, valida él las de tipo `azure_devops`.
- El borrador puede existir sin unidad de trabajo; se exige al aceptarlo (respuesta D.2).
- `dex context` (C6) recibe la unidad de trabajo en cualquiera de sus dos formas. Para los
  personales, el paso 2 (“tickets relacionados en ADO”) no existe y el peso recae en el solape
  de ficheros.

**Enmienda**: §4.7, §3 (enum `work_unit_kind`), §6.1 (`.dex.toml` declara el tipo).

---

## D. Preguntas al operador, respondidas el 2026-12-04

1. **¿Lo que el operador decide en la conversación nace `decided` o `draft`?** Respuesta:
   `decided`, con la cita literal como prueba, porque el gesto humano ya ocurrió. Lo de una
   reunión nace `draft` hasta que el operador lo confirme.
2. **¿La unidad de trabajo es obligatoria desde el borrador o al aceptar?** Respuesta: al
   aceptar. Exigirla desde el borrador haría que el agente descartase decisiones reales solo por
   no saber aún a qué trabajo van.
3. **¿Aplica la regla al espacio personal?** Respuesta: sí, a todos los proyectos, personales y
   de trabajo. En los personales no hay tickets ni plataforma de gestión; la referencia es el
   slug de la unidad de trabajo del harness (C7), aprobado por el operador el mismo día.

## E. Lo que no cambia

- El contrato de estados, el vocabulario de relaciones y de eventos (salvo `origin`), la
  numeración `DEC-n` por workspace y el modelo bitemporal.
- La regla de que un token de agente no puede promocionar su propia captura.
- `capture_source`/`decision_candidate` y la extracción in-app siguen como están; simplemente
  dejan de ser el camino principal.

## F. Orden propuesto si se aprueba

1. C6 (consulta de contexto) y C7 (unidad de trabajo obligatoria): sin ellos el flujo no existe.
2. C1 (borradores que no sustituyen): es un defecto real del código actual.
3. C3 (origen en los eventos) y C4 (criterio en la skill).
4. C2 (pruebas pendientes).
5. C5, después de verificar cómo se comporta urd real.
6. La skill del flujo en el harness, con una prueba sobre un ticket real de Casara.
