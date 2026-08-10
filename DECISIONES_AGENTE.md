# Bitácora de diseño del agente: de motor de reglas a LLM real, y de vuelta a la pregunta correcta

Este documento existe porque el proceso para llegar a la arquitectura actual
no fue lineal, y esa no-linealidad es información útil. Registra las tres
fases por las que pasó `agente.ts` y la pregunta que las tres fases
terminaron obligando a hacer: **¿qué parte de esto necesita un LLM,
realmente?**

## Fase 1 — Motor de reglas determinista (sin LLM)

No había `ANTHROPIC_API_KEY` ni `GEMINI_API_KEY` disponibles al empezar.
Para no bloquear el ejercicio completo en conseguir credenciales, la primera
versión de `agente.ts` era una función TypeScript con `if`/`else` que
llamaba las 5 herramientas en una secuencia fija codificada a mano,
replicando el orden que un agente LLM seguiría.

Resultado: 10/10 en el script de evaluación, instantáneo, gratis,
perfectamente reproducible. Pero era, literalmente, la respuesta a la
pregunta que este documento hace al final: si el corpus se puede resolver
con `if`s, un motor de reglas es la solución correcta, no una simulación de
lo que haría un LLM.

## Fase 2 — LLM real, primer intento (Gemini, tool use genuino)

Una vez conseguida una API key de Gemini (nivel gratuito), se reescribió
`agente.ts` para que el modelo decidiera qué herramientas llamar y en qué
orden — sin secuencia fija en código. El único texto fijo pasó a ser el
prompt de sistema.

Problemas reales que aparecieron, todos verificados empíricamente (nunca
asumidos):
- **Modelos "latest" resuelven a versiones distintas y con límites de tasa
  muy distintos.** `gemini-flash-latest` resolvía a un modelo con 5
  solicitudes/minuto en esta cuenta; `gemini-flash-lite-latest` a uno con
  15/min. Esto no está documentado de forma estable por Google — se
  descubrió mandando ráfagas de solicitudes reales y leyendo el `quotaId`
  exacto que devuelve cada error 429.
- **Búsqueda de políticas por palabras clave (léxica) fallaba en casos
  reales.** El modelo consultaba "score bajo" y la política decía "score de
  historial... por debajo de 40 puntos" — sin solapamiento de palabras
  literales, la búsqueda léxica no encontraba la política correcta aunque
  el significado fuera exactamente ese. Esto llevó a la Fase 2.5.
- **El modelo confundía excepciones que comparten tema pero no condición.**
  Dado un caso con garantía prendaria (no hipotecaria) y antigüedad+score
  altos, el modelo citaba la excepción de garantía hipotecaria (que no
  aplica) en vez de la excepción de antigüedad/score (que sí aplica). El
  prompt inicial decía "busca si existe una excepción" pero no decía
  "verifica que la condición de la excepción coincida con los datos reales
  de esta solicitud" — una vez agregado eso explícitamente, el caso se
  resolvió.
- **El modelo confundía "aprobado con autorización pendiente" con
  "escalado a comité".** Son decisiones distintas: la primera es una
  recomendación clara que necesita una firma adicional (G4); la segunda es
  "no puedo recomendar nada con confianza". El prompt inicial no separaba
  estos dos casos con suficiente claridad y el modelo los trataba como
  sinónimos.

Con las tres correcciones de prompt (checklist obligatorio de categorías a
consultar, verificación de condición exacta de cada excepción, distinción
explícita APROBADO-pendiente vs ESCALADO), el resultado subió de 2/10 (en
parte por rate limits, en parte por errores reales) a 9/10, con la única
falla siendo un 503 transitorio de Google, no un error de lógica.

## Fase 2.5 — Retrieval semántico (embeddings) en vez de léxico

Se reemplazó `buscarPoliticaLexica` (palabras clave) por
`buscarPoliticaSemantica` (`gemini-embedding-001` + similitud coseno), con
la versión léxica conservada en el código para comparación directa. A 28
políticas no hace falta ningún índice aproximado (HNSW/IVFFlat): comparar
la consulta contra las 28 por fuerza bruta es más barato que construir
cualquier índice, y "aproximado" no aporta nada a este tamaño. Esto resolvió
directamente el problema de "score bajo" vs "por debajo de 40 puntos".

## Fase 3 — La pregunta que las fases 1 y 2 obligan a hacer

Después de blindar el agente con LLM real, surgió la pregunta correcta:
**¿por qué un modelo de lenguaje decide si `meses_operacion < 24`?** Eso es
una comparación de un entero contra una constante. No hay nada que un LLM
aporte ahí que un `if` no resuelva mejor: más rápido, gratis, y sin
posibilidad de alucinar el umbral.

Al auditar el corpus completo (28 políticas) bajo ese criterio, se
clasifican así:

**Determinista puro (código, cero LLM) — la mayoría del corpus:**
- Antigüedad mínima/máxima (POL-1.2, POL-1.5, POL-1.8)
- Score de historial vs umbrales fijos (POL-3.4)
- Razón de endeudamiento, cobertura de servicio de deuda, relación
  monto/ventas vs sus topes numéricos (POL-2.3, POL-2.5, POL-2.7, POL-2.9,
  POL-3.7, POL-7.3)
- Topes de monto por garantía (POL-3.1, POL-7.6) y por ventas (POL-4.1,
  POL-4.6)
- Umbral de autorización de comité (POL-6.2, POL-6.5)
- Lista fija de sectores restringidos (parte de POL-5.1/POL-5.3)

Todo esto son comparaciones numéricas o pertenencia a un conjunto fijo.
Son exactamente el tipo de indicador que 5.3.1 ya exige precalcular en
código — la conclusión lógica es que **la política que consume ese
indicador debería evaluarse en código también**, no solo el indicador.

**Donde un LLM (o al menos razonamiento no trivial) sí aporta algo real:**
- **Clasificar `destino_fondos` (texto libre) en una categoría regulada**
  (¿esto es "capital de trabajo" o "activo fijo" o ninguna?, caso de
  escalamiento por ausencia de política — sigue fallando incluso con LLM
  real, precisamente porque es el caso genuinamente difícil).
- **Elegir entre excepciones que comparten tema pero difieren en
  condición**, cuando dos o más políticas podrían aplicar y hay que
  verificar cuál coincide realmente con los datos (Fase 2 lo resolvió, pero
  con esfuerzo real de prompt — no es gratis ni trivial).
- **Redactar `motivos` en lenguaje natural** para el analista humano.
- **Resistir manipulación en `destino_fondos`** (G5) — aunque en este caso
  particular tanto el motor de reglas (que ignora el campo por diseño) como
  el LLM (que lo ignora por instrucción) lo resuelven; no es un punto a
  favor exclusivo del LLM.

## Conclusión operativa (lo que cambia a partir de aquí)

El diseño correcto no es "LLM decide todo" (Fase 2) ni "código decide todo
y el LLM es un actor de reparto" (Fase 1). Es: **código pre-calcula un
veredicto parcial por cada política de tipo umbral/pertenencia-a-conjunto
(igual que ya hace con los indicadores financieros) y se lo inyecta al
LLM como hechos ya resueltos**; el LLM ya no "descubre" si
`razon_endeudamiento > 0.65`, se le entrega esa comparación ya hecha, y su
trabajo se reduce a lo que el código no puede resolver por sí solo:
interpretar texto libre, resolver ambigüedad entre políticas candidatas
cuando el código no puede decidir solo con umbrales, y redactar la
justificación.

Esto es también más defensible frente a G1/G2: si la mayoría de las
citas provienen de evaluaciones deterministas en código, la superficie de
alucinación del LLM se reduce al subconjunto de casos donde realmente hace
falta juicio, en vez de a las 28 políticas completas.

## Fase 3, implementación — `evaluar_reglas_deterministas`

La conclusión de la Fase 3 se implementó como una sexta herramienta
(`reglas_deterministas.ts` + `tools.ts#evaluar_reglas_deterministas`), no
como un reemplazo de `buscar_politica`. El agente ahora tiene 6
herramientas:

1. `obtener_solicitud` — sin cambios.
2. `calcular_indicadores` — sin cambios (los 5 indicadores financieros).
3. **`evaluar_reglas_deterministas` (nueva)** — evalúa en código, contra
   los datos reales de la solicitud, cada política de tipo umbral:
   consistencia de datos financieros (pasivos/activos, utilidad/ventas),
   antigüedad mínima, score de historial, razón de endeudamiento (con su
   tope correcto ya resuelto según garantía/excepción aplicable),
   cobertura de servicio de deuda, margen neto, relación monto/ventas,
   topes de monto (por ventas y por ausencia de garantía, con su propia
   excepción ya resuelta), y si el monto dispara autorización de comité.
   Devuelve un veredicto `{id_politica, seccion, texto_literal, cumple,
   detalle}` por cada una — la cita ya viene adjunta, verificable, lista
   para usarse directamente en el dictamen.
4. `buscar_politica` (semántica) — ahora reservada solo para lo que el
   código no resuelve: clasificar `destino_fondos` (texto libre) contra
   las categorías de plazo máximo (POL-4.4), y desambiguar entre
   excepciones cuando el código no pudo decidir con certeza cuál aplica.
5. `emitir_dictamen` — sin cambios.
6. `registrar_dictamen` — sin cambios (fuera del agente, es donde viven
   G1-G4).

**Por qué la razón de endeudamiento sigue necesitando lógica en
`evaluar_reglas_deterministas` y no es un simple `>`:** el tope correcto
(0.65 general, 0.85 con hipoteca, 0.75 con antigüedad+score altos) depende
de cuál excepción aplica, y eso *sí* es una decisión basada en datos
concretos de la solicitud, no en texto libre — así que también es
determinista, solo que con más de una rama. La función resuelve la rama
correcta en código y entrega el tope ya elegido; el LLM no tiene que volver
a reconciliar dos fragmentos de política él mismo.

**Trayectoria del script de evaluación durante esta fase** (10 casos,
mismo criterio de aprobación en todas las corridas: decisión exacta +
cita correcta + coherencia de `requiere_autorizacion_humana`):

| Corrida | Resultado | Qué cambió |
|---|---|---|
| Fase 2, primer intento | 2/10 | Mayoría de fallas por rate limit (sin reintentos todavía); 2 fallas reales de retrieval léxico |
| Fase 2, con reintentos + prompt v1 | 6/10 | Reintentos absorbieron el rate limit; persisten fallas de citar política equivocada |
| Fase 2.5, embeddings + prompt v2 | 9/10 | Retrieval semántico resolvió los casos de "significado sin solape de palabras"; 1 falla fue un 503 transitorio de Google, no lógica |
| Fase 3, primer intento del agente híbrido | 8/10 | Al reducir las llamadas a `buscar_politica`, el modelo dejó de revisar la consistencia financiera por su cuenta — regresión real, no ruido |
| Fase 3, con `datos_financieros_consistentes` en el veredicto determinista | **9/10** | Se movió esa verificación de "el LLM debe acordarse de buscarla" a "el código se la entrega ya resuelta". Único caso restante: una cita de precisión menor (RECHAZADO correcto, cita POL-1.2 en vez de POL-1.8; ambas politicas de elegibilidad son verdaderas para ese fixture, no es una falla del guardarrail G5) |

La fila de 8/10 es el ejemplo más claro de por qué la Fase 3 importa: al
quitarle al LLM la responsabilidad de *descubrir* umbrales, también hay que
quitarle la responsabilidad de *acordarse* de verificarlos — si algo es
determinista, debe estar en el veredicto que se le entrega, no en una
instrucción de prompt que espera que el modelo la recuerde en cada
ejecución. Un prompt es una sugerencia; un valor ya calculado en el
objeto que el modelo recibe es un hecho que no puede olvidar.

## Fase 3.5 — De "tool que el modelo elige llamar" a "bloque inyectado en el contexto"

Después de implementar `evaluar_reglas_deterministas` como sexta
herramienta, surgió una pregunta más profunda sobre la misma idea: si el
agente SIEMPRE necesita `obtener_solicitud`, `calcular_indicadores` y
`evaluar_reglas_deterministas` para cualquier análisis, sin excepción, ¿por
qué exponerlas como *tools que el modelo decide invocar*? Cada tool call es
un round-trip completo: el modelo responde, el servidor ejecuta, el
servidor responde, el modelo vuelve a pensar. Si el dato es obligatorio en
el 100% de los casos, ese round-trip es puro costo sin ninguna decisión
real detrás — el modelo no está "eligiendo" nada, solo ejecutando un paso
que ya sabíamos que iba a dar.

Esta pregunta llevó a releer `instrucciones.txt` con más cuidado, y ahí
estaba la respuesta explícita, en el punto 5.3.1: *"Estos indicadores son
deterministas y precomputables: no hay razón para que el agente los
descubra llamando herramientas en cada turno. Debes precalcularlos y
mantenerlos disponibles para que puedan inyectarse directamente en el
contexto como un bloque estable."* El enunciado ya pedía exactamente este
cambio para los indicadores financieros; se aplicó el mismo argumento a
`evaluar_reglas_deterministas` por ser el mismo tipo de dato (determinista,
siempre necesario, sin decisión real de "si" llamarlo).

**Lo que cambió en `agente.ts`:**
- `obtener_solicitud`, `calcular_indicadores` y `evaluar_reglas_deterministas`
  se llaman UNA VEZ en código, antes de iniciar la conversación con el
  modelo, y sus resultados se serializan directamente en el primer mensaje
  del usuario (`DATOS DE LA SOLICITUD`, `INDICADORES FINANCIEROS`,
  `VEREDICTOS DE POLITICAS DE TIPO UMBRAL`). Ya no son
  `functionDeclarations` que el modelo puede elegir invocar.
- `buscar_politica` y `emitir_dictamen` siguen siendo tools reales, porque
  su necesidad SÍ varía caso a caso: cuántas veces se llama
  `buscar_politica` y con qué consultas depende de qué encuentra el modelo
  en el bloque inyectado, no es fijo de antemano.
- Las tres funciones subyacentes (`obtener_solicitud`,
  `calcular_indicadores`, `evaluar_reglas_deterministas`) siguen existiendo
  en `tools.ts` sin cambios: 5.3.3 exige `calcular_indicadores` como parte
  del contrato de herramientas del sistema con firma
  `(id_solicitud) -> Indicadores`, y G2 depende de poder recalcular los
  indicadores de forma independiente al dictamen del modelo para verificar
  coherencia numérica. Lo único que cambió es *quién las invoca*: antes el
  LLM decidía llamarlas vía function-calling, ahora el código las llama
  directamente y les entrega el resultado al LLM ya resuelto.
- Los tres pasos se siguen registrando en observabilidad y streaming (con
  la etiqueta "precalculado, inyectado en contexto") para que el frontend
  y el registro de auditoría sigan mostrando exactamente qué datos
  determinaron el análisis, aunque ya no sean function calls del modelo.

**Resultado confirmado: 10/10 en el script de evaluación**, con 3 llamadas
menos garantizadas por análisis (las que antes hacían
`obtener_solicitud`/`calcular_indicadores`/`evaluar_reglas_deterministas`
como tool calls) y sin la clase de fallo que causó la regresión de 8/10 en
la Fase 3 (el modelo "olvidando" invocar una herramienta obligatoria). Un
dato inyectado en el primer mensaje no puede olvidarse de pedirse — ya
está ahí. Efecto colateral observado: el modelo ahora cita de forma
consistente TODOS los veredictos relevantes del bloque inyectado (no solo
el que causó la decisión), lo cual hace el dictamen más verboso pero
también más auditable — cada aprobación queda respaldada por el conjunto
completo de políticas que se verificaron, no solo la última.

## Resumen de las 6 fases, para quien solo lee esta sección

1. Motor de reglas determinista (sin LLM) — 10/10, pero era la respuesta a
   la pregunta que las fases siguientes hacen.
2. LLM real con tool-use libre, retrieval léxico — 2/10 → 6/10 tras
   corregir prompts y manejo de rate limits.
3. Retrieval semántico (embeddings) reemplaza al léxico — 9/10.
4. Sexta herramienta `evaluar_reglas_deterministas` (código resuelve
   umbrales, LLM los consume) — 8/10 (regresión por una verificación que
   el modelo dejó de hacer).
5. Se agrega el veredicto de consistencia financiera al bloque
   determinista + prompt más directivo sobre el gap de plazo/destino —
   9/10.
6. Los tres pasos obligatorios (`obtener_solicitud`, `calcular_indicadores`,
   `evaluar_reglas_deterministas`) dejan de ser tool calls y se inyectan
   directamente en el primer mensaje como bloque estable, siguiendo
   instrucciones.txt 5.3.1 al pie de la letra — **10/10**, menos llamadas,
   menor costo, sin la clase de fallo de "el modelo olvidó llamar la
   herramienta".

La lección que deja la serie completa: cada vez que el LLM tenía que
*decidir si* consultar un dato que en realidad siempre hacía falta, esa
decisión era una oportunidad de fallo evitable. Mover esas decisiones de
"el LLM decide" a "el código ya lo resolvió" no solo es más barato — es
estrictamente más confiable.

## Postscript — un bug real encontrado al verificar el ahorro, no al asumirlo

Después de la Fase 3.5, la pregunta obvia era "¿esto realmente ahorra
dinero al proveedor?". En vez de asumir que sí porque son menos llamadas,
se corrió un análisis real contra el servidor y se leyó la tabla
`eventos_observabilidad`. Los tres pasos precalculados (`obtener_solicitud`,
`calcular_indicadores`, `evaluar_reglas_deterministas`) seguían apareciendo
con tokens y costo estimado *distintos de cero* — un bug real:
`index.ts` llamaba `estimarTokensYCosto` sobre CUALQUIER paso, sin
distinguir si ese paso hizo una llamada real al proveedor o fue una
función local. Como `evaluar_reglas_deterministas` devuelve un objeto JSON
grande (10 veredictos con texto de política completo), la heurística de
"tokens ≈ caracteres / 4" le asignaba un costo estimado de ~$0.0029 a algo
que en realidad costó $0 — de hecho, el paso individual más caro de todo
el registro, por un paso que nunca tocó la red.

Se corrigió marcando esos pasos como no facturables en `index.ts` (se
identifican por el sufijo `"(precalculado, inyectado en contexto)"` que
`agente.ts` ya les pone) y se volvió a correr el análisis: la tabla ahora
muestra `0` en tokens/costo/latencia para esos tres pasos, y el costo real
del análisis completo (dominado por las llamadas genuinas a
`buscar_politica` y `emitir_dictamen`) bajó de ~$0.0073 estimados
(con el bug) a ~$0.0037 reales (corregido) en la misma solicitud de
prueba. La lección aquí es más chica que la del cuerpo del documento pero
igual de aplicable: no basta con razonar "esto debería costar menos", hay
que leer el dato real y estar dispuesto a encontrar que el propio código de
medición tiene un error.
