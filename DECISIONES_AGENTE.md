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
