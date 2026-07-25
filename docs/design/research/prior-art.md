# Prior art — registro de decisiones (investigación, 2026-07-25)

## 1. ADRs y su ecosistema

### 1.1 Nygard (2011) — el formato seminal
Plantilla original de "Documenting Architecture Decisions": **Title · Status · Context · Decision · Consequences**. Convenciones clave: Context describe "las fuerzas en juego, incluidas las tecnológicas, políticas, sociales y locales del proyecto… probablemente en tensión"; Decision en voz activa ("We will…"), 1-2 párrafos; Consequences incluye TODAS (positivas, negativas y neutras). Regla de inmutabilidad: un ADR aceptado no se edita — si la conclusión cambia, se escribe un ADR nuevo que lo sustituye y solo se actualiza el campo Status del viejo. Es con diferencia el formato más usado (723 repos vs 129 de MADR en un estudio). **Crítica documentada**: no tiene hueco explícito para el *rationale* ni exige listar las alternativas rechazadas — exactamente lo que faltó en el caso idempotencia (la premisa "96,5%" jamás quedó escrita como supuesto auditable).

- Estados Nygard: `proposed → accepted | rejected`, luego `deprecated | superseded`.

### 1.2 MADR (v4.0.0, 2024) — el template de campos más completo
Verificado contra el template oficial ([adr/madr](https://github.com/adr/madr), [MADR](https://adr.github.io/madr/)):

- **Front matter YAML (todo opcional)**: `status`, `date`, `decision-makers`, `consulted`, `informed` — nótese que adopta los roles Consulted/Informed de RACI como metadatos de primera clase.
- **Secciones obligatorias**: Title · "Context and Problem Statement" · "Considered Options" · "Decision Outcome".
- **Opcionales**: "Decision Drivers" (criterios/fuerzas) · "Consequences" (buenas y malas fusionadas desde v3) · "Confirmation" (cómo se validará que la decisión se cumple/funciona — un campo de *fitness*, casi nadie más lo tiene) · "Pros and Cons of the Options" · "More Information".
- Decisiones de diseño de MADR sobre sí mismo: outcome antes que los pros/cons detallados; enlaces entre ADRs; en v4 el status ya no enlaza, solo referencia el identificador.
- Cuatro variantes de plantilla (full/minimal × con/sin explicaciones) — reconocimiento explícito de que **la fricción de la plantilla es una variable de diseño**.

### 1.3 Y-statements (Zimmermann)
Formato de una sola frase: "In the context of *use case*, facing *concern*, we decided for *option* and neglected *alternatives*, to achieve *quality*, accepting *downside*." Útil como **formato de captura mínima** — cabe en un mensaje de chat o un comando de CLI y aun así fuerza alternativas + trade-off. Referencias: [primer de Zimmermann](https://ozimmer.ch/practices/2022/11/22/MADRTemplatePrimer.html), [adr.github.io/adr-templates](https://adr.github.io/adr-templates/).

### 1.4 Tooling
- **adr-tools**: scripts bash sobre formato Nygard; numeración secuencial, `supersede` que actualiza el status del viejo. Mínimo viable, sin UI ni búsqueda. Catálogo de herramientas: [adr.github.io/adr-tooling](https://adr.github.io/adr-tooling/).
- **[log4brains](https://github.com/thomvaill/log4brains)**: docs-as-code + sitio estático publicado. Aportaciones a copiar: **timeline cronológico como navegación principal** ("puedes familiarizarte con la historia del proyecto leyendo el decision log cronológicamente"), metadatos inferidos automáticamente de git (autor, fecha) en vez de pedidos al usuario, `adr new` interactivo desde CLI, preview con hot-reload, búsqueda. Proceso colaborativo vía PRs. Debilidad: sigue siendo un documento estático por decisión; el "timeline" es entre-decisiones, no intra-decisión.
- **[Backstage ADR plugin](https://github.com/backstage/community-plugins/tree/main/workspaces/adr/plugins/adr)**: no almacena nada — indexa ADRs (MADR v2/v3) desde los repos vía anotación `backstage.io/adr-location`, los muestra por entidad del catálogo y los mete en la búsqueda global cross-proyecto. Lección: **el descubrimiento cross-proyecto es una feature separada de la autoría**, y el parseo tolerante de formatos (con `filePathFilterFn` custom) importa.

## 2. Procesos RFC / design docs

### 2.1 Rust RFCs ([Rust RFC Book](https://rust-lang.github.io/rfcs/))
Máquina de estados más rica del ecosistema OSS:
- PR abierto (discusión) → **motion for FCP** con disposición propuesta (*merge / close / postpone*) + sign-off del equipo → **Final Comment Period** (10 días naturales, anunciado ampliamente) → si surgen argumentos nuevos, FCP se **cancela** y vuelve a desarrollo → merged = **active** (no "hecho": autoriza implementación) → tracking issue → estabilización con un segundo FCP.
- **Postponed** es un estado explícito de primera clase: "no ahora, quizá después" sin connotación de rechazo — resuelve el problema de decisiones aparcadas (nuestro caso workaround: el fix real está exactamente en ese estado y hoy no vive en ningún sitio).
- Lección estructural: separar **decidir** de **implementar** de **estabilizar**; cada transición deja rastro público enlazable.

### 2.2 Google design docs ([Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/))
Informales a propósito ("Rule #1: escríbelo en la forma que tenga sentido para el proyecto"), pero con estructura emergente: **Context and scope · Goals and non-goals · Design (con grado de constraint) · Alternatives considered · Cross-cutting concerns** (security, privacy, observability como checklist organizacional). "Alternatives considered" se señala como una de las secciones más importantes: el foco es el trade-off de cada alternativa, no su descripción. Función declarada: "memoria organizacional alrededor de las decisiones de diseño". Lección: **goals/non-goals explícitos** evitan re-litigar alcance meses después.

### 2.3 Amazon 6-pager / PRFAQ ([workingbackwards.com](https://workingbackwards.com/concepts/working-backwards-pr-faq-process/), [Commoncog](https://commoncog.com/working-backwards/))
- 6-pager: prosa densa sin bullets; secciones típicas Introduction · Goals · Tenets · State of the Business · Lessons Learned · Strategic Priorities + apéndice. Sin nombre de autor (foco en las ideas). Mecánica de reunión: 20 min de lectura silenciosa — la decisión se toma **contra el documento**, no contra la memoria de la reunión.
- PRFAQ: press release (1-1,5 págs) + FAQ dividida en **pública** (cliente) e **interna** (stakeholders) — la FAQ interna es donde viven los trade-offs incómodos.
- Lección aplicable: los **Tenets** (principios que arbitran empates) son un tipo de "decisión" duradera que condiciona muchas otras — encaja como decisión con relación `depends-on` inversa.

## 3. Frameworks de roles: DACI / RAPID
([Atlassian/LearningLoop/TimeTrex/Routine](https://routine.co/blog/posts/raci-daci-rapid-decision-framework))
- **DACI**: Driver (encuadra, recopila, empuja el calendario — no decide) · **Approver (exactamente UNO)** · Contributors · Informed. Origen Intuit.
- **RAPID** (Bain): Recommend · Agree (veto legal/compliance) · Perform (quién ejecutará — puente decisión→implementación que DACI omite) · Input · **Decide**.
- Patologías documentadas: Driver que actúa de decisor; Approver que se desengancha y revierte tarde; múltiples Approvers = parálisis. Best practice citada: "publish decision records: log context, considered options, assigned roles, and decisions in a central repository".
- Para nuestro diseño: no hace falta el framework entero — bastan **`decided_by` (uno), `driver`, `consulted[]`, `informed[]`** (MADR ya converge a esto), y en acuerdos con terceros los "consulted" externos (equipo CRM) son la evidencia de quién comprometió qué.

## 4. Productos SaaS de decision log
- **[Cloverpop](https://www.cloverpop.com/decision-intelligence-platform)** — el jugador serio ("Decision Intelligence Platform", representative vendor en el Gartner Market Guide 2024). Conceptos: "**system of record for decisions**" / "Decision Bank"; captura del "who, what, why"; **outcome tracking** (conectar decisiones con resultados — nuestro evento `consequence-observed`); tagging; playbooks/flows/templates; integraciones Slack/Teams/email; routing de aprobaciones. Enterprise, orientado a negocio, no a ingeniería; sin noción de commit/PR/evidencia de código.
- **[Loqbooq](https://loqbooq.app/)** — decision log puro con Slack de primera clase ("record decisions where they are made — directly in your project's Slack channel"), aprobación de stakeholders con un clic, recordatorios de decisiones pendientes, registro "permanent, indisputable", export PDF/CSV. **Descontinuado en septiembre de 2024** — dato relevante: el decision-log standalone como SaaS horizontal no sostuvo negocio; la captura en el flujo (Slack) no bastó sin conexión con los artefactos de trabajo.
- Otros: **Decision Desk** (Slack-nativo, aprobaciones para revenue teams), **Decisions** (embebido en MS Teams, sincroniza decision log desde reuniones), **Fellow/Otter** (decisiones como subproducto de actas de reunión — buena fuente de captura, mal registro), **Confluence** (DACI template + Decisions Blueprint con índice auto-creado), plantillas Notion/monday. Framing recurrente en la literatura comparativa: los PM tools capturan estado pero pierden "el porqué y las alternativas rechazadas"; los wikis no fuerzan campos.
- **Decision journal de Farnam Street** (personal, no SaaS): campos que nadie más tiene y valen oro — **expected outcome + confidence (1-10)** en el momento de decidir, y **review posterior**: actual outcome, varianza, aprendizajes. Diseñado contra el "resulting" (juzgar el proceso por el resultado). El caso idempotencia es literalmente esto: la premisa 96,5% era un "expected" con confianza implícita del 100% que nadie revisó.

## 5. Sistemas event-sourced / knowledge graphs con timeline
**Zep/Graphiti** ([arXiv:2501.13956](https://arxiv.org/pdf/2501.13956), [docs](https://help.getzep.com/graphiti/getting-started/overview)) es el patrón más transferible:
- **Modelo bitemporal**: cada hecho lleva `valid_at/invalid_at` (cuándo es verdad en el mundo) y `created_at/expired_at` (cuándo lo supo el sistema). Permite "¿qué sabíamos el día X?" — exactamente la pregunta forense del caso idempotencia ("¿qué se creía en marzo cuando se quitó el constraint?").
- **Fact invalidation, no deleción**: un hecho nuevo contradictorio pone `invalid_at` al viejo; la historia nunca se pierde. Es el análogo exacto de nuestro `superseded-by`/`revertida` como eventos append-only.
- **Episodios como ledger no-lossy**: todo hecho derivado mantiene índice bidireccional a su episodio fuente (cita/procedencia) — el análogo de nuestra evidencia tipada: cada evento del timeline debe poder citar su fuente cruda (fragmento de chat, PR).
- Confirmación del patrón general: estado actual = **proyección derivada** de un log de eventos inmutable; nunca almacenar el estado como verdad primaria.

## 6. Por qué se abandonan los ADRs (literatura de fracaso)
Fuentes: [Java Code Geeks 2026](https://www.javacodegeeks.com/2026/05/the-reason-most-architecture-decision-records-get-written-and-never-read-is-architectural-not-cultural.html), [Roydon/Medium](https://medium.com/@roystharayil/why-are-architecture-decision-records-not-used-effectively-b30af8f5ccfc), [hidekazu-konishi](https://hidekazu-konishi.com/entry/architecture_decision_records_templates_and_operations.html), [HelixGate](https://helixgate.io/blog/complete-guide-architecture-decision-records).
1. **Ciclo vicioso esfuerzo/valor**: coste inmediato de escribir > beneficio distante y abstracto → adopción inconsistente → registro incompleto → registro no fiable → nadie lo consulta → se justifica no escribir. (Estudio citado: 83% dice que los ADRs se documentan solo rara u ocasionalmente.)
2. **La decisión ocurre en otro sitio**: se decide en una reunión o hilo de Slack caliente; "habría que escribir el ADR" y nadie lo hace, o alguien lo hace semanas después de memoria, perdiendo el disenso — que era lo más valioso. (Nuestros 3 casos son instancias exactas de esto.)
3. **Decadencia estructural**: documentos estáticos fingiendo ser artefactos vivos; "superseded" depende de que alguien recuerde editar un campo, y en la práctica nadie lo hace. El coste de mantenimiento recae en quien menos contexto tiene.
4. **Sin vista de cartera ni gobernanza**: ADRs dispersos por repos → nadie ve patrones ni conflictos entre decisiones.
5. **Arco típico documentado**: entusiasmo → mes 3: 40 páginas sin estructura ni búsqueda → mes 6: nadie escribe porque nadie lee. Lo que sí funciona según esta literatura: **retrieval sobre volumen** — pocas entradas durables atadas a lo que cambió la forma del sistema, captura integrada en el flujo existente, y acoplar la decisión a mecanismos que "se rompen" cuando divergen (fitness functions) en vez de prosa que envejece en silencio.

---

## Recomendaciones concretas para nuestro diseño

### Campos mínimos (crear una decisión no puede exigir más que esto)
- `title`
- `decision` (una frase "We will…" estilo Nygard; el CLI puede aceptar solo esto)
- `project_id` (→ workspace)
- `decided_at` (defaultea a now; editable — las decisiones se registran a menudo a posteriori)
- `decided_by` (uno; defaultea al usuario que registra)
- `kind` enum: `architecture | product | agreement | workaround | process` — los casos CRM (agreement) y CAMPAIGN_DAY_ENDED (workaround) exigen que esto sea núcleo, no tag.
- Autogenerados: `id` (slug corto tipo `DEC-042` para permalink pegable en chat), `created_at`, `created_by`, `source` (`cli | extraction | manual`).

### Campos opcionales (curaduría progresiva, nunca bloqueantes)
- `context` (fuerzas en tensión, estado del mundo — donde más fallan los ADRs si se omite)
- `options_considered[]` con trade-offs (lo más valioso según Google/MADR; lo que faltó en wave identity)
- `assumptions[]` **con marca de verificado/no-verificado** — la lección directa del caso idempotencia: la premisa 96,5% habría sido un assumption falsable y auditable
- `consequences` (positivas y negativas)
- `confirmation` (cómo sabremos que se cumple/funciona — de MADR; puente a fitness functions)
- `expected_outcome` + `confidence` (del decision journal de Farnam Street; habilita la review anti-resulting)
- Roles: `driver`, `consulted[]` (incluyendo terceros externos — equipo CRM), `informed[]` (de MADR/DACI)
- Para `workaround`: `review_by` (fecha) obligatorio-si-workaround + referencia a la decisión/fix "real" aparcado (estado `postponed` a lo Rust)
- `tags[]`, `non_goals` (de Google, para no re-litigar alcance)

### Taxonomía de estados sugerida (derivada del timeline, nunca almacenada como verdad primaria)
Síntesis Nygard + MADR + Rust, con estado = proyección del último evento relevante del log append-only:
`draft → proposed → decided → (superseded | reverted | deprecated)`, ortogonales: `postponed` (aparcada sin rechazo, de Rust — imprescindible para el fix real del caso workaround) y `rejected` (alternativa descartada con registro, valiosa per se). Para `workaround` añadir el sub-estado derivado `overdue` cuando `review_by` vence sin evento de revalidación. Eventos del timeline que producen estas proyecciones: `proposed, decided, clarified, questioned, consequence_observed, revalidated, superseded_by, reverted, postponed, review_due`. Inmutabilidad estilo Nygard garantizada por construcción: nunca se edita, siempre se añade evento. Modelo bitemporal ligero a lo Graphiti: cada evento con `occurred_at` (cuándo pasó en el mundo) y `recorded_at` (cuándo se registró) — baratos de añadir ahora, imposibles de retrofitear.

### Las 5 trampas de adopción más citadas y su antídoto en nuestro diseño
1. **Fricción de captura > valor percibido** (el ciclo vicioso) → captura mínima = título + frase de decisión desde CLI/Slack-paste en <30 s; todo lo demás es curaduría posterior en el dashboard. Un Y-statement es el techo de lo exigible en caliente, no el suelo.
2. **La decisión ocurre en el chat y nunca llega al registro** → la vía (b) de extracción IA sobre fragmentos pegados es el antídoto directo; además el CLI para agentes captura en el momento del propio flujo de trabajo (patrón log4brains: metadatos inferidos, no preguntados). Preservar el disenso: el fragmento crudo se guarda como evidencia, no solo el resumen.
3. **Registro estático que decae ("superseded" que nadie actualiza)** → el timeline event-sourced hace del cambio de estado un acto de registro natural (añadir evento `superseded_by`), no un mantenimiento de documento; `review_by` genera recordatorios activos (patrón Loqbooq) en vez de confiar en memoria.
4. **Nadie lee: sin retrieval ni vista transversal** → permalinks pegables en discusiones (el caso de uso estrella), búsqueda cross-proyecto (lección Backstage), navegación cronológica (lección log4brains), y la vista "hilo completo decisión→consecuencia" que convierte el registro en munición para la conversación de hoy — el momento de valor que retroalimenta la escritura.
5. **Ambigüedad de quién decidió / múltiples approvers** → `decided_by` singular obligatorio (DACI), roles consulted/informed opcionales; en `agreement` con terceros, la contraparte y la evidencia del compromiso (fragmento de chat, acta) son el campo estrella — el acuerdo verbal CRM jamás registrado es el caso de prueba.

Advertencia de mercado: el decision-log horizontal standalone tiene historial débil (Loqbooq murió en 2024; Cloverpop pivotó a "decision intelligence" enterprise). Nuestra ventaja diferencial frente a ese prior art es justo lo que ellos no tenían: evidencia tipada de ingeniería (commit/PR/work item), timeline event-sourced por decisión, y captura por agentes IA en el flujo real de trabajo.

**Fuentes principales**: [MADR](https://adr.github.io/madr/) · [adr/madr template](https://github.com/adr/madr) · [MADR primer (Zimmermann)](https://ozimmer.ch/practices/2022/11/22/MADRTemplatePrimer.html) · [ADR templates index](https://adr.github.io/adr-templates/) · [adr-tooling](https://adr.github.io/adr-tooling/) · [log4brains](https://github.com/thomvaill/log4brains) · [Backstage ADR plugin](https://github.com/backstage/community-plugins/tree/main/workspaces/adr/plugins/adr) · [Rust RFC Book](https://rust-lang.github.io/rfcs/) · [rust-lang/rfcs](https://github.com/rust-lang/rfcs) · [Design Docs at Google](https://www.industrialempathy.com/posts/design-docs-at-google/) · [Working Backwards PR/FAQ](https://workingbackwards.com/concepts/working-backwards-pr-faq-process/) · [Commoncog Working Backwards](https://commoncog.com/working-backwards/) · [RACI vs DACI vs RAPID](https://routine.co/blog/posts/raci-daci-rapid-decision-framework) · [TimeTrex frameworks](https://www.timetrex.com/blog/rapid-vs-daci-vs-raci-frameworks) · [Cloverpop](https://www.cloverpop.com/decision-intelligence-platform) · [Cloverpop system of record](https://www.cloverpop.com/blog/product-update-system-of-record-for-decisions) · [Loqbooq](https://loqbooq.app/) · [Zep paper arXiv:2501.13956](https://arxiv.org/pdf/2501.13956) · [Graphiti docs](https://help.getzep.com/graphiti/getting-started/overview) · [Neo4j on Graphiti](https://neo4j.com/blog/developer/graphiti-knowledge-graph-memory/) · [Java Code Geeks — ADR failure](https://www.javacodegeeks.com/2026/05/the-reason-most-architecture-decision-records-get-written-and-never-read-is-architectural-not-cultural.html) · [Roydon — why ADRs fail](https://medium.com/@roystharayil/why-are-architecture-decision-records-not-used-effectively-b30af8f5ccfc) · [hidekazu-konishi — ADR operations](https://hidekazu-konishi.com/entry/architecture_decision_records_templates_and_operations.html) · [HelixGate ADR guide](https://helixgate.io/blog/complete-guide-architecture-decision-records) · [Farnam Street decision journal (vía Læra)](https://laera.org/blog/fsblog-decision-journal) · [monday.com decision log](https://monday.com/blog/project-management/decision-log/) · [Stoa decision log templates](https://withstoa.com/blog/decision-log-template)