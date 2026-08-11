# Evolución de la arquitectura: de "el agente decide todo" a "el LLM y el analista siempre están en el loop"

Este documento narra cómo cambió nuestro entendimiento del producto — no del código — a
lo largo de varias conversaciones posteriores a terminar el MVP técnico. Complementa a
`DECISIONES_AGENTE.md` (que cuenta la evolución técnica del agente dentro del código) y a
`FAST_PATH_EXPLORACION.md` (la implementación concreta de la idea que este documento
termina cuestionando). Si `DECISIONES_AGENTE.md` es la bitácora de "cómo construimos el
agente", este es la bitácora de "qué deberíamos haber construido".

## Punto de partida: el MVP literal

La primera versión respondía al enunciado de la forma más directa posible: un agente con
tool-use que analiza una solicitud, consulta el corpus de políticas, y produce un
dictamen. El frontend es un chat: seleccionas una solicitud, el agente "piensa" en
streaming, aparece un dictamen. Funciona, pasa los 10 casos de evaluación, cumple los
guardarraíles G1-G5 tal como están escritos.

## Primera grieta: ¿por qué el LLM decide un `if`?

Al construir `evaluar_reglas_deterministas` nos dimos cuenta de que la mayoría del corpus
son comparaciones numéricas contra un umbral fijo — score mínimo, antigüedad mínima,
topes de razón financiera. Nada de eso necesita un LLM. Lo movimos a código, inyectado
como bloque de contexto (ver `DECISIONES_AGENTE.md`, Fase 3.5). El resultado fue mejor en
todos los ejes medibles: 10/10 en evaluación, menos llamadas, menor costo, y desapareció
una clase de fallo real (el modelo "olvidando" invocar una verificación obligatoria).

Esto llevó a una pregunta más incómoda: si el código ya puede resolver la mayoría de los
casos con certeza total, **¿por qué seguirían llegando esos casos a un analista o a un
LLM en primer lugar?**

## Segunda grieta: el producto es una cola de triage, no un chat

Le dimos vuelta a esa pregunta hasta un rediseño completo: un modelo de colas donde toda
solicitud se preanaliza de inmediato, y se divide en dos:

- **No ambiguas**: el motor determinista resuelve con certeza total (aprobado o
  rechazado). Nunca llega a un analista ni a un LLM. Las aprobadas van a una cola de
  desembolso; las rechazadas van a una cola de notificación (alguien o algo le avisa al
  solicitante después — el rechazo queda documentado igual, solo que sin la ceremonia
  completa de revisión).
- **Ambiguas**: lo que el código no puede resolver (texto libre no clasificable,
  excepciones en competencia, datos inconsistentes). Solo estas activan el flujo
  completo con LLM y llegan al analista.

Esto se sentía como una lectura más fiel del enunciado, no una desviación de él. Releímos
los guardarraíles con cuidado y encontramos que casi todos están condicionados, no son
universales:

- **G4** (autorización humana) se dispara solo si monto > Q250,000 o riesgo ALTO — no
  todo dictamen necesita el clic de confirmación.
- **G5** (destino_fondos no confiable) es una restricción sobre el comportamiento
  *cuando ese campo se consulta*, no un mandato de que siempre debe pasar por el LLM.
- **5.1** ("el sistema no sustituye al analista... para que decida más rápido") habla de
  *autoridad* y *velocidad*, no de que cada caso deba pasar físicamente frente a un
  humano.
- El tip de UX ("comunicar... las decisiones que requieren intervención humana")
  presupone que hay decisiones que no la requieren — si no, la frase no tendría sentido.

Con esa lectura, un sistema que resuelve en silencio el 70% obviamente correcto y solo
enruta el 30% real a un analista cumple "el sistema no sustituye al analista" de forma
más estricta que un sistema donde el analista revisa todo — el analista sigue siendo la
autoridad final sobre todo lo que no es cierto, que es exactamente lo que significa "no
sustituir".

Llegamos a implementarlo (rama `fast-path-deterministico`): un clasificador para
`destino_fondos`, veredictos deterministas con `cumple: boolean | null` (null = requiere
juicio), una ruta `/resolver` que nunca toca al LLM cuando el código tiene certeza total,
y una vista de comparación cuando el analista pide una segunda opinión del agente sobre
un caso ya resuelto. Funcionó: 67-88% de las solicitudes sintéticas se resolvían sin
ninguna llamada al proveedor, según qué tan estricto fuera el clasificador de texto
libre.

## Tercera grieta: no controlamos el corpus

La duda que terminó revirtiendo la decisión fue esta: **`evaluar_reglas_deterministas`
traduce a mano, en TypeScript, lo que el corpus de políticas dice en prosa.** Esa
traducción es una apuesta silenciosa: que el código sigue reflejando fielmente el texto
después de que alguien (no nosotros) edite `politicas.json`.

La primera respuesta que consideramos fue exigir que las políticas de tipo umbral se
autoraran como datos estructurados (una especie de DSL: `<campo> <operador> <umbral>`)
en vez de prosa libre, interpretados genéricamente por una sola función en vez de
código nuevo por política. Eso resuelve el problema de "no reescribir código por cada
política nueva", pero introduce uno distinto: ¿se puede confiar en que una persona no
técnica llene correctamente un formulario estructurado de validaciones numéricas? La
prosa es indulgente y auto-explicativa cuando la lee un humano; un DSL mal llenado falla
en silencio, sin que nadie lo note, porque el punto de automatizarlo era justamente
sacar a un humano de la verificación.

Exploramos usar un LLM-as-judge (el punto opcional 5.4, reinterpretado: no "juzgar la
calidad de la justificación" sino "juzgar si la regla estructurada sigue siendo fiel al
texto de origen") como mitigación — compara la prosa original contra la entrada DSL en
cada cambio del corpus, señala discrepancias antes de que lleguen a producción.

Pero la pregunta que realmente cambió la conclusión fue otra, más básica: **¿nosotros
como equipo controlamos cómo se autoran las políticas, o solo las recibimos?** Si la
empresa entrega `politicas.json` como un insumo externo — texto, id, categoría,
severidad — y no un formulario que nosotros diseñamos, entonces exigir que venga en un
DSL estructurado no es una opción real: no tenemos ese control. Y si el corpus puede
variar por tenant y cambiar en un cronograma que no manejamos, cualquier traducción a
código que hagamos (con o sin juez de fidelidad) es una apuesta contra un objetivo en
movimiento que no podemos fijar.

## Conclusión final: LLM y analista siempre en el loop

Una vez nombrada esa restricción, la arquitectura de triage con auto-resolución dejó de
sostenerse — no porque estuviera mal razonada en abstracto, sino porque dependía de un
control sobre el proceso de autoría de políticas que probablemente no tenemos. La
respuesta que queda es la más simple de todas: **cada solicitud pasa por el LLM y por
el analista, siempre.** No hay bucket de auto-resolución. El LLM lee la prosa vigente
del corpus —tal cual está, sin importar qué tan reciente sea el cambio ni de qué tenant
venga— y evalúa la solicitud contra ella en cada ejecución, sin ninguna capa de
traducción a código que se pueda desincronizar.

Lo que **no** cambió con esta conclusión: los indicadores financieros (razón de
endeudamiento, margen neto, cobertura de servicio de deuda, relación monto/ventas,
antigüedad) siguen siendo 100% deterministas, precalculados en código, e inyectados
como bloque estable de contexto — tal como exige 5.3.1. Eso nunca dependió del control
sobre el corpus de políticas: depende únicamente de los datos propios de la solicitud,
que sí generamos y controlamos. El trabajo real del LLM se vuelve más angosto y más
honesto: no recalcula lo que el código ya sabe con certeza, y concentra su juicio
exclusivamente en lo único que es genuinamente inestable — el texto de las políticas.

## Qué se lleva esta conclusión, en una frase

La arquitectura correcta depende de una pregunta de negocio antes que de una técnica:
**¿quién controla el corpus de políticas?** Si el equipo que construye el sistema
también controla (o puede exigir estructura en) cómo se autoran las políticas, un motor
determinista con triage es defendible y más barato. Si el corpus llega como un insumo
externo, en prosa, potencialmente distinto por cliente y cambiante fuera de nuestro
control, la única arquitectura que no se desincroniza en silencio es la que nunca
traduce las políticas a código: LLM y analista, en cada solicitud, leyendo el texto tal
como está hoy.

## Cuarta grieta: "LLM siempre" no significa "sin estructura en el corpus"

Después de la conclusión anterior quedó una tensión sin resolver: si el LLM ya lee la
prosa del corpus en cada ejecución, ¿para qué seguir manteniendo
`evaluar_reglas_deterministas` como una función de TypeScript escrita a mano, una rama
`if` por política? Esa función seguía siendo exactamente la traducción manual que la
Tercera grieta identificó como el problema — nada más que ahora corría en paralelo al
LLM (como bloque de contexto) en vez de en vez del LLM (como fast-path).

Rehicimos la pregunta que cerró la Tercera grieta, pero aplicada aquí: **para ESTA
entrega (el examen), ¿quién autora `politicas.json`?** No un tenant externo, no un
formulario que llena una persona no técnica en producción — nosotros, directamente, como
parte de construir el MVP. La objeción original ("no se puede confiar en que un DSL mal
llenado por alguien no técnico falle en silencio") no aplica a un corpus que el propio
equipo de desarrollo escribe y audita a mano, línea por línea, contra el texto de origen.

Con esa distinción, extendimos el esquema del corpus (`politicas.json`) para separar dos
conceptos que antes se mezclaban en prosa suelta:

- **`reglas[]`**: restricciones autocontenidas. Cada una con `tipo: "deterministica"` (una
  o más `condiciones` con comparación exacta contra un campo, combinadas con AND/OR) o
  `tipo: "semantica"` (sigue resolviéndose por interpretación libre del LLM — texto de
  destino de fondos, ambigüedad genuina, nada que una comparación numérica capture). Un
  campo `aplica_si` opcional distingue "esta regla no le corresponde a esta solicitud" de
  "esta regla le corresponde pero no la cumple" — la ausencia de ese campo fue un bug real
  (POL-3.1 rechazaba en falso solicitudes con garantía, cuando en realidad esa política
  simplemente no les aplicaba).
- **`excepciones[]`**: modificadores explícitos, cada uno con `modifica: <id de una
  regla>` y un `nuevo_valor` que sobreescribe un campo de esa regla (su tope numérico, o
  si sigue siendo aplicable en absoluto) cuando se cumplen sus propias condiciones. Nunca
  deciden nada por sí solas; solo cambian cómo se evalúa otra regla.

`motor_reglas.ts` reemplazó a la función escrita a mano: interpreta genéricamente
`reglas[]` y `excepciones[]` contra los datos de la solicitud, y devuelve un veredicto por
política (`{id_politica, seccion, texto_literal, cumple, aplicable, detalle}`) más un
objeto de `hechos` resueltos (incluido `monto_recomendado`, ya con todos los topes y
excepciones de monto aplicados). Ese resultado se sigue inyectando como bloque de
contexto — nunca decide el dictamen, el LLM y el analista lo siguen haciendo siempre, tal
como concluyó la Tercera grieta. Lo único que cambió es que ahora el corpus JSON es la
única fuente de verdad de esas comparaciones numéricas: no hay una segunda copia de esa
lógica escondida en TypeScript que se pueda desincronizar del texto.

Dicho de otro modo: la Tercera grieta preguntaba "¿podemos confiar en una traducción a
código del corpus?" y la respuesta seguía siendo "depende de quién controla el corpus".
Para este examen, la respuesta es que sí lo controlamos — así que la traducción es segura
siempre que viva **en el corpus mismo** (como un campo `regla` estructurado, versionado
junto al texto que describe) y no en una copia paralela en TypeScript.

## Qué sigue sin decidirse

Este documento no resuelve si vale la pena reescribir el MVP del examen para reflejar
esta conclusión, o si la conclusión aplica solo a la reconstrucción real
post-examen (arquitectura CQRS-lite, monorepo con OpenAPI, Vercel AI SDK, OpenRouter,
UI que abandona la metáfora de chat). Las ramas `mvp`, `fast-path-deterministico` y
`motor-generico-corpus` quedan como lo que son: un registro honesto del camino recorrido,
incluyendo los dos giros que este documento describe.
