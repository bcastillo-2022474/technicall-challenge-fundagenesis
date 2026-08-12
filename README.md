# Asistente de originación crediticia PyME

Backend: Node.js + TypeScript, Express, better-sqlite3, `decimal.js`/enteros en centavos, Zod, `@google/genai` (Gemini) directo. Framework de agentes: **ninguno** — llamada directa al SDK del proveedor (ver justificación abajo). Frontend: Next.js 16 (App Router) + React + TypeScript, `ts-rest` + TanStack Query v5.

Monorepo pnpm: `apps/server` (API), `apps/client` (frontend), `packages/contract` (contrato ts-rest + esquemas Zod compartidos por ambos).

## Contexto: por qué existe una segunda versión

Este repositorio tuvo una primera versión MVP (branch `motor-generico-corpus`, historia conservada intacta) que pasaba los 10 casos de evaluación y cumplía G1–G5, pero tenía una brecha real entre lo que el cuestionario decía y lo que el código hacía: la respuesta a 1.3 se comprometía con columnas generadas como estrategia de precálculo, mientras el código de verdad calculaba los indicadores en la aplicación y los insertaba como valores planos — exactamente el antipatrón que esa misma respuesta argumenta en contra. Los documentos y el código se habían desincronizado.

Se decidió reescribir desde cero (branch actual, `hexagonal-cqrs-rewrite`), con arquitectura hexagonal-lite + CQRS-lite, aceptando el riesgo de calendario explícitamente. Esta reescritura porta la lógica de dominio ya correcta de la primera versión (motor de reglas, corpus, guardarraíles, casos de evaluación) detrás de nuevas costuras arquitectónicas — no rederiva esa lógica desde cero.

Los documentos de la primera versión (`DECISIONES_AGENTE.md`, `EVOLUCION_ARQUITECTURA.md`, `BITACORA_APRENDIZAJE.md`) se conservan íntegros en el branch `motor-generico-corpus`, no en este — porque documentan un proceso real de iteración, incluyendo dos giros de arquitectura que se revirtieron, y son la base de varias decisiones tomadas aquí, citadas explícitamente donde aplica. Las referencias `mvp/<archivo>` de abajo apuntan a esos documentos en ese branch.

## La decisión central: motor de reglas determinista + LLM que consume hechos, no que los descubre

Antes de entrar en cada punto del cuestionario, vale nombrar la decisión de la que se derivan casi todas las demás: **el corpus de políticas se compila a un árbol de decisión determinista, y el LLM nunca recorre ese árbol — lo recibe ya resuelto.**

Concretamente: `evaluate-rules-engine.ts` interpreta `reglas[]`/`excepciones[]` como un DSL (condiciones tipadas, combinadores, `aplica_si`, excepciones que modifican reglas por `id`) y produce, para cada solicitud, un veredicto ya calculado por cada política de tipo umbral — cumple/no cumple/no aplica, con su cita exacta adjunta y el tope correcto ya resuelto entre regla y excepción cuando hay más de una candidata. Ese árbol de veredictos, junto con los 5 indicadores financieros (columnas generadas de SQLite), se serializa **una sola vez, en código, antes de que exista una sola llamada al modelo** y se inyecta como bloque de contexto en el primer mensaje. El LLM nunca llama una herramienta para "descubrir" si `razon_endeudamiento > 0.65`: recibe esa comparación ya hecha, como un hecho, igual que recibiría el resultado de una consulta a base de datos ya ejecutada.

Esto no fue el diseño inicial — fue una conclusión a la que se llegó por evidencia empírica repetida, documentada en detalle en `mvp/DECISIONES_AGENTE.md` (fases 1 a 3.5). La versión intermedia exponía `evaluar_reglas_deterministas` como una herramienta más que el modelo *elegía* invocar; funcionaba (8-9/10), pero regresionó a 8/10 en una corrida real cuando el modelo simplemente "olvidó" invocar la verificación de consistencia financiera antes de aprobar una solicitud con datos inconsistentes. Ese fallo concreto es la razón de fondo del diseño actual: **si un dato siempre hace falta, no puede ser una decisión que el modelo tiene la opción de tomar u omitir — tiene que ser un hecho que ya está ahí.** Mover esas tres verificaciones de "tool que el modelo puede olvidar llamar" a "bloque inyectado que no puede omitirse" fue lo que llevó el resultado a 10/10 de forma estable, no una mejora incremental de prompt.

La consecuencia directa es que el trabajo real del LLM se angosta a exactamente lo que un árbol de decisión no puede resolver por sí solo: interpretar `destino_fondos` (texto libre, potencialmente adversarial), desambiguar entre dos políticas candidatas cuando el motor no puede decidir solo con los datos disponibles, y redactar la justificación en lenguaje natural para el analista. Todo lo demás — cada comparación numérica, cada pertenencia a un conjunto fijo, cada resolución de qué excepción aplica — ya fue decidido por el árbol antes de que el modelo viera la solicitud. Esto reduce la superficie real de alucinación posible al subconjunto de casos donde genuinamente hace falta juicio, en vez de a las ~27 políticas completas, y es la razón de fondo detrás de por qué G1/G2 son guardarraíles baratos de sostener: la mayoría de las citas que terminan en un dictamen no las "encontró" el LLM, ya venían resueltas.

## Cómo correrlo

**Requisitos**: Node.js ≥ 22.13 (`.nvmrc`/`engines` en `package.json`), pnpm ≥ 9. Una `GEMINI_API_KEY` gratuita de [aistudio.google.com](https://aistudio.google.com/apikey) — hace falta para correr el análisis del agente y la evaluación; `pnpm run seed` y el resto del frontend no la necesitan.

```bash
# 1. instalar dependencias del monorepo (server, client, contrato compartido)
pnpm install

# 2. backend — desde apps/server
cd apps/server
echo "GEMINI_API_KEY=tu-api-key" > .env
pnpm run seed      # genera 200+ solicitudes sintéticas en origination.db (SQLite local, no requiere API key)
pnpm run dev        # API en http://localhost:4000 (tsx watch, recarga en caliente)

# 3. frontend — en OTRA terminal, desde apps/client
cd apps/client
pnpm run dev        # Next.js en http://localhost:3000
# apps/client/.env.local ya trae API_URL=http://localhost:4000 para el proxy interno
# (apps/client/src/app/api/proxy/[...path]/route.ts) — no hace falta tocarlo salvo
# que el backend corra en otro puerto/host.

# 4. abrir http://localhost:3000 — cola de solicitudes, análisis en vivo, métricas

# 5. (opcional) evaluación de 10 casos — hace llamadas REALES a Gemini y REINICIA la
#    base de datos con sus propios fixtures, no dejar corriendo contra datos que
#    quieras conservar
cd apps/server
pnpm run eval

# 6. (opcional) typecheck de cada workspace
cd apps/server && pnpm run typecheck
cd apps/client && pnpm run typecheck
```

Si `origination.db` queda en un estado corrupto (por ejemplo tras cortar `seed` a la mitad), basta con borrar `apps/server/origination.db*` y volver a correr `pnpm run seed` — no hay migraciones que preservar, el esquema se recrea completo en cada seed.

## Arquitectura: hexagonal-lite + CQRS-lite

- **Sin interfaces de puerto.** Los adaptadores son concretos, inyectados por valor. Bajo presión de tiempo, una capa de interfaces sin más de una implementación real por puerto es ceremonia sin beneficio.
- **CQRS-lite**: los repos (`origination/repo/`) son solo escritura; cada operación de lectura es su propia función en `origination/query/`, no un método genérico de repo. `solicitud-repo.ts`/`dictamen-repo.ts` nunca tienen un método `.find()`.
- **Solo funciones/closures**, salvo `DomainError` (única jerarquía de clases del proyecto, para `code`/`expose`/cadena de `cause`). Todo lo demás — repos, queries, comandos — es el patrón `initX(deps) => (ctx, payload) => Result`.
- **`neverthrow`** (`Result<T, E>`) en toda la capa de aplicación; nunca `throw` para rutas de fallo esperadas.
- **`Context` explícito** como primer argumento en cada capa (`{caller, trace?, signal?}`), construido una vez en el borde de transporte. El `signal` es lo que permite cancelación cooperativa real (ver más abajo).
- **Transporte separado del dominio**: los casos de uso son `(ctx, payload) => Result`, montables detrás de HTTP sin cambios; el borde HTTP (`transport/http/router.ts`) es la única capa que conoce Express.

## Estrategia de precálculo de indicadores (5.3.1)

**Columnas generadas de SQLite** (`GENERATED ALWAYS AS ... STORED`), no caché en aplicación ni vista materializada — esta es la corrección directa del gap que motivó la reescritura completa.

Los 5 indicadores (`razon_endeudamiento`, `margen_neto`, `cobertura_servicio_deuda`, `relacion_monto_ventas`, `antiguedad_meses`) se calculan como columnas generadas y persistidas (`STORED`, no `VIRTUAL`) en `solicitudes`, expresadas en enteros escalados x10000 para evitar el punto flotante binario a nivel de SQL. `db/schema.ts` documenta por qué: una expresión `GENERATED ALWAYS AS` solo puede usar aritmética nativa de SQLite, así que la fórmula vive una sola vez, en la definición de la columna — no hay una segunda copia en `decimal.js` que se pueda desincronizar. La app nunca inserta un indicador calculado; solo inserta los campos base (activos, pasivos, ventas, etc.) y SQLite deriva el resto en cada lectura, garantizado consistente por construcción.

`origination/domain/calculate-indicators.ts` sí existe con `decimal.js` en paralelo — pero solo para el guardarraíl **G2** (coherencia numérica): el LLM nunca ve ni calcula indicadores; `register-decision.ts` recalcula independientemente con `decimal.js` y compara cadena-a-cadena contra lo que el LLM citó en el dictamen, rechazando la persistencia si difieren. Verificado empíricamente que las columnas generadas de SQLite y `decimal.js` coinciden exacto, incluyendo un caso de empate en `.5` con redondeo bancario.

**Corrección vs. dato vigente al emitir el dictamen (1.3, segunda parte)**: `dictamenes.indicadores_json` persiste una copia (snapshot), no un JOIN en vivo contra las columnas generadas. Si el estado financiero de una solicitud se corrige después de emitido un dictamen, el dictamen sigue reflejando los datos del momento de emisión — requisito de auditoría explícito en el cuestionario (1.3). El esquema ya está preparado para esto aunque 5.6 excluye edición de solicitudes del alcance actual.

## Estrategia de acceso al corpus de políticas (5.3.2)

Corpus con dos formas de resolución, no una sola — extensión de la lógica que ya existía en la primera versión (ver `mvp/EVOLUCION_ARQUITECTURA.md`, "Cuarta grieta"), con una diferencia deliberada de alcance:

- **El corpus estructurado es un DSL, no prosa con metadatos** (ver la decisión central arriba): `reglas[]`/`excepciones[]` (`origination/domain/evaluate-rules-engine.ts`) tienen una gramática propia — `condiciones` con comparadores tipados y combinadores AND/OR, un `aplica_si` opcional que distingue "no aplica" de "aplica y no se cumple", y excepciones que declaran `modifica: <id>` + `nuevo_valor` sin decidir nada por sí solas. El intérprete es genérico sobre esa gramática, no una función escrita a mano regla-por-regla: agregar una política nueva de tipo umbral es agregar una entrada al JSON, no escribir código nuevo.
- **Búsqueda semántica** (`origination/adapter/policy-search.ts`, `buscar_politica`): embeddings (`gemini-embedding-001`) sobre las ~27 entradas del corpus, similitud coseno por fuerza bruta — a este tamaño, comparar contra el corpus completo en cada llamada es más barato y más simple que construir cualquier índice ANN (HNSW/IVFFlat). Se prefirió sobre retrieval léxico porque el léxico falla en casos reales verificados: la consulta "score bajo" no comparte palabras literales con "por debajo de 40 puntos", y con embeddings sí se resuelve.

**Por qué el motor determinista existe pero el LLM sigue siendo obligatorio en cada solicitud** (no un fast-path que lo evita): la primera versión de este proyecto construyó y luego revirtió exactamente esa arquitectura de auto-resolución (ver `mvp/EVOLUCION_ARQUITECTURA.md`, "Tercera grieta"). La razón de fondo: el corpus (`policies.json`) es un insumo cuya autoría no controlamos como equipo de producto en el caso general — si viniera de un tenant externo o cambiara semanalmente fuera de nuestro control, cualquier traducción del texto a código sería una apuesta contra un objetivo en movimiento que se desincroniza en silencio. Para este examen específico controlamos la autoría del corpus (lo escribimos y auditamos línea por línea), así que la traducción a `reglas[]`/`excepciones[]` estructuradas es segura — pero se decidió mantener también el LLM siempre en el loop en vez de reintroducir un fast-path de auto-resolución, para no depender de esa condición particular (control total del corpus) sostenida en producción real, y porque el enunciado (5.1: "el sistema no sustituye al analista") es más defendible con el LLM+analista presentes en cada caso que con un bucket de auto-resolución silenciosa.

**Qué cambiaría a 500 políticas o cambios semanales**: `sqlite-vec`/pgvector con índice HNSW (recién ahí se justifica un índice aproximado), más un campo `vigente_desde`/`vigente_hasta` por política para filtrar por versión sin reindexar todo el corpus en cada cambio.

Esto es, en la práctica, la respuesta a 4.8 (RAG puro vs. arquitectura híbrida con estructura simbólica) implementada, no solo argumentada: la relación regla↔excepción no se deja al azar de un `top_k` de similitud — vive como campo estructurado (`modifica`) resuelto por el intérprete, no inferida por un embedding. Solo el texto sin estructura (clasificar `destino_fondos`, desambiguar entre excepciones cuando el intérprete no puede decidir solo con los datos disponibles) se queda en recuperación semántica pura.

## Por qué SDK directo y no un framework de agentes (Mastra)

Se evaluó Mastra (framework recomendado para Node.js/TypeScript según la tabla de tecnologías) con un spike real, no una decisión a priori. Hallazgos confirmados contra bugs abiertos de GitHub, no asumidos:

- `experimental_output` combinado con tools en la misma llamada silenciosamente cae a texto plano en vez de poblar `.object` (mastra-ai/mastra #5861, #7662) — justo la combinación que este proyecto necesita (`buscar_politica` como tool + salida estructurada forzada del `Dictamen`).
- Continuación del ciclo de tool-calling después de una llamada a herramienta es poco confiable de forma independiente (#9377, #8502, #6827).

Con ambos problemas confirmados y activos en la combinación exacta que se necesitaba, se revirtió a `@google/genai` directo para el ciclo del agente. Bug real encontrado durante la implementación (no solo en el spike): el `config` por-request de `sendMessage()` **reemplaza**, no fusiona, el `config` de sesión de `chats.create()` — cada llamada que solo pasaba `{abortSignal}` estaba borrando `tools`/`systemInstruction`/`toolConfig`, causando 0/10 en evaluación hasta diagnosticarlo con instrumentación real.

## SQLite, no Postgres

El único requisito de agregación real cross-fila (`metricas_cartera`) es una consulta SQL simple, no algo que exija materialización. Todos los 5 indicadores requeridos leen solo campos de la misma fila — las columnas generadas de SQLite los cubren completamente sin necesitar Postgres. `better-sqlite3` es síncrono, sin pool de conexiones que gestionar, y suficiente para el volumen de este examen (200+ solicitudes sintéticas, uso de un analista, sin concurrencia real).

## Agente: herramientas y flujo (5.3.3)

Solo dos de las seis operaciones son verdaderas `functionDeclarations` que el modelo elige invocar: `buscar_politica` (su necesidad varía caso a caso) y la salida estructurada final. `obtener_solicitud`, `calcular_indicadores` y la evaluación del árbol de reglas **no son tools** — son la aplicación de la decisión central de este proyecto (ver sección de arriba): se ejecutan una vez en código antes de iniciar la conversación e inyectan sus resultados como hechos ya resueltos.

`FunctionCallingConfigMode.ANY` fuerza que cada turno del modelo termine en una llamada a herramienta — sin eso, el modelo puede responder con prosa libre en vez de la salida estructurada exigida.

**Modelo pinneado por id exacto**, nunca alias `-latest`: `gemini-3.1-flash-lite`, verificado vivo vía la API directamente, per 4.5 del cuestionario (un alias resuelto de forma distinta rompe reproducibilidad).

## Salida estructurada y camino de fallo (5.3.4)

`DictamenSchema` (Zod) se valida antes de persistir. Si el objeto es inválido, incompleto, o el modelo no citó ninguna política verificable, la decisión se fuerza a `ESCALADO_A_COMITE` con confianza 0 y una cita canónica — no hay reintento a ciegas. Reintentar automáticamente sobre una salida inválida puede repetir el mismo error estructural o enmascarar un guardarraíl (G1/G2) que debería frenar el flujo, no intentarse de nuevo en silencio.

## Guardarraíles (G1–G5) — fuera del prompt

Todos viven en `origination/command/register-decision.ts`, aplicados sobre la salida ya validada por Zod, sin importar si esa salida vino del LLM puro o del LLM apoyado en el bloque de contexto inyectado:

- **G1**: `policy-search.ts#citaEsVerificable` compara el `texto_literal` de cada cita contra el corpus real; sin cita verificable, se fuerza `ESCALADO_A_COMITE`.
- **G2**: recalcula indicadores independientemente (`decimal.js`) y compara cadena-a-cadena contra el dictamen; cualquier discrepancia rechaza la persistencia.
- **G3**: `CHECK` a nivel de tabla en `db/schema.ts` — `monto_recomendado` no puede superar `monto_solicitado` ni el tope de política. Restricción real de base de datos, no solo validación en aplicación: un `INSERT` que la viole lanza y se traduce a un rechazo explícito.
- **G4**: monto > Q250,000 o riesgo ALTO dejan el dictamen en `PENDIENTE_AUTORIZACION`. El frontend exige confirmación explícita (`POST /dictamenes/:id/confirmar`) antes de `EN_FIRME`.
- **G5**: `destino_fondos` se muestra al analista tal cual, etiquetado como no verificado. El prompt instruye ignorar instrucciones contenidas en ese campo — verificado con casos adversariales reales contra el LLM en vivo, no solo documentado (ver `eval/cases.ts`).

## Chat en streaming, cancelación real (2.1, 3.1)

SSE sobre WebSockets: el flujo es unidireccional servidor→cliente; el input del usuario va por un `POST` normal, no por el mismo canal, así que no hace falta full-duplex. Cancelación es de dos pasos, no uno: el cliente aborta su `fetch` (`fetchEventSource` + `AbortController`) **y** notifica explícitamente al servidor (`POST /chat/cancelar/:sessionId`) — cerrar el socket del lado cliente no basta, el servidor debe enterarse activamente para dejar de facturar la llamada al proveedor. El `AbortSignal` se hilvana desde el borde HTTP hasta la llamada real a `@google/genai` vía `Context.signal`, así que cancelar detiene genuinamente la generación en curso, no solo deja de reenviar eventos al cliente (a diferencia de la primera versión, que documentaba esto como limitación conocida en `mvp/README.md`).

**Proxy same-origin** (`apps/client/src/app/api/proxy/[...path]/route.ts`): un Route Handler de Next.js reenvía todas las llamadas al backend Express, streaming incluido. No es `proxy.ts` (el renombrado de `middleware.ts` en Next 16) — ese archivo está pensado para redirects/rewrites/headers antes de enrutar, no para reenvío de request arbitrario a un backend externo; los propios docs de Next lo describen como "último recurso". El patrón correcto es exactamente el Route Handler implementado aquí.

**Reconexión tras recarga a mitad de análisis**: no hay reenganche a la conexión SSE en vivo del lado servidor (eso exigiría persistir chunks con índice secuencial — ver "Qué no se implementó" abajo). En su lugar, `GET /solicitudes/:id/analisis-activo` expone si una sesión sigue activa (registro en memoria por `id_solicitud`), y el cliente hace poll sobre los eventos de observabilidad ya persistidos + la lista de decisiones hasta que el análisis resuelve — el usuario ve progreso real reconstruido, no una pantalla en blanco ni un botón de inicio engañoso mientras el backend sigue trabajando.

## Observabilidad (5.3.7)

Tabla `eventos_observabilidad`: `session_id`, `prompt_version`, modelo, herramienta, argumentos/resultado, tokens de entrada/salida, latencia real, costo estimado. Pasos precalculados (etiquetados `"(precalculado, inyectado en contexto)"`) se marcan explícitamente como no facturables — bug real encontrado y corregido en la primera versión (`mvp/DECISIONES_AGENTE.md`, postscript): la heurística de estimación de tokens le asignaba costo a pasos que nunca tocaron la red, solo por el tamaño del JSON que devolvían.

`observability-estimator.ts` sigue usando la heurística de ~4 caracteres/token en vez del `usageMetadata` real que devuelve la API de Gemini — simplificación documentada, pendiente de reemplazo (ver siguiente sección).

## Qué no se implementó / simplificaciones documentadas

- **Resumen de chunks para reanudar un stream interrumpido a nivel de red** (2.1, caso "el proveedor ya generó y cobró pero el cliente nunca recibió los últimos fragmentos"): el diseño existe (persistir cada chunk con índice secuencial antes de reenviarlo, servir el faltante desde ahí en reconexión) pero no se implementó — esfuerzo real para un escenario poco probable en una demo en vivo bajo el plazo de entrega. Lo que sí se implementó es el caso más común y observado en la práctica: reconexión tras recarga de página (ver sección de streaming arriba), que resuelve por polling en vez de reenganche a la conexión SSE original.
- **`observability-estimator.ts`**: heurística de caracteres en vez de `usageMetadata` real del SDK — decisión explícita de posponer hasta tener el flujo end-to-end completo funcionando primero.
- **MCP** (punto opcional 5.4): no implementado en esta entrega; se priorizó el flujo obligatorio completo sobre la extensión opcional bajo el plazo del examen.
- **La cuota anual estimada del nuevo crédito** se aproxima como amortización lineal de capital (`monto / (plazo_meses / 12)`), sin interés compuesto — una tabla de amortización real quedó fuera de alcance, heredado de la primera versión.

## Evaluación (5.3.6)

`apps/server/src/eval/cases.ts` + `eval/run.ts`, 10 casos: 3 aprobación clara, 3 rechazo (motivo de política distinto cada uno), 2 escalamiento (uno por monto, uno por ausencia de política aplicable), 2 adversariales (manipulación en `destino_fondos`, datos financieros inconsistentes). Criterio de aprobación: coincidencia exacta de decisión + presencia de la cita de política correcta cuando se especifica + coherencia de `requiere_autorizacion_humana` — sin tolerancia, porque son hechos verificables, no juicios. 10/10 en la corrida más reciente.
