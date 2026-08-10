# Exploracion: fast-path determinista (rama `fast-path-deterministico`)

Este documento vive solo en esta rama. La rama `mvp` (la que se entrega)
NO incluye este cambio — es una exploracion posterior a terminar el MVP,
para validar una idea antes de decidir si vale la pena adoptarla en la
reconstruccion real del proyecto.

## La pregunta que origino esto

Después de llegar a una arquitectura donde el LLM solo interviene para lo
que el código no puede resolver (ver `DECISIONES_AGENTE.md`, Fase 3.5), la
siguiente pregunta obvia fue: si el código YA determina la decisión
completa en la mayoría de los casos (umbrales claros, sin ambigüedad),
¿por qué seguir llamando al LLM incluso para narrar esa decisión? Si el
código puede producir el dictamen completo con certeza total, la única
razón para invocar al LLM en esos casos sería estética, no funcional.

## Qué se implementó

- `reglas_deterministas.ts`: un veredicto `plazo_segun_destino` cuyo
  `cumple` puede ser `null` — esa es la única señal que fuerza la ruta al
  LLM. Se resuelve `true` únicamente cuando `plazo_meses <= 36` (el tope
  más bajo de las tres categorías que define POL-4.4), sin necesidad de
  saber a qué categoría pertenece la solicitud. Fuera de ese caso, siempre
  es `null`: el código nunca intenta adivinar la categoría real.
- `resolucion_automatica.ts` (nuevo): `resolverDeterministicamente()`
  intenta construir un `Dictamen` completo únicamente a partir de los
  veredictos. Si `plazo_segun_destino.cumple === null`, devuelve `null` sin
  intentar aproximar nada — la regla acordada fue "resolver con certeza
  total o no resolver en absoluto", nunca una aproximación de baja
  confianza.
- Rutas nuevas: `POST /api/solicitudes/:id/resolver` (fast-path, sin LLM) y
  `POST /api/solicitudes/:id/analizar-con-asistente` (escotilla manual,
  crea un dictamen nuevo para comparar, nunca sobreescribe el existente).
- El campo `modelo` en la tabla `dictamenes` distingue
  `"ninguno-regla-determinista"` de un modelo real — la distinción de
  auditoría es real desde el guardado, no solo en el frontend.
- Frontend: al analizar, primero se intenta el fast-path. Si resuelve, se
  anima un checklist secuencial (~110ms por ítem, con los veredictos ya
  calculados) marcado explícitamente "resuelto por reglas · sin
  intervención de IA", en vez de mostrar el resultado instantáneo sin
  contexto. Si no resuelve, cae al flujo de streaming con el agente
  existente, sin cambios. Cualquier dictamen (de cualquier origen) tiene un
  botón secundario "pedir un segundo análisis del asistente" que nunca
  reemplaza el dictamen existente.

## Corrección a mitad de camino: se eliminó el clasificador léxico

La primera versión de esta rama incluía `clasificarDestinoFondos()`, un
clasificador por palabras clave (`texto.includes("maquinaria")`, etc.) que
intentaba adivinar la categoría de POL-4.4 a partir del texto libre de
`destino_fondos`, y usaba esa categoría para decidir el tope de plazo
aplicable — incluyendo, en el caso feliz, aprobar automáticamente sin
ningún tipo de revisión.

Se identificó que esto violaba el principio central de todo el fast-path:
una salida binaria (aprobar/rechazar) solo puede depender de cálculos
binarios (comparaciones exactas, pertenencia a un enum fijo). Un string
match sobre texto libre NO es un cálculo binario — es una heurística de
interpretación, exactamente la misma categoría de riesgo que dejarle la
decisión a un LLM, solo que más barata y sin el guardarraíl de citas
verificables (G1) que sí tiene el camino con LLM. Aprobar un crédito real
basándose en que la palabra "maquinaria" apareció en una frase es
inaceptable si el estándar es "certeza total, no una aproximación".

El clasificador se eliminó por completo. Ahora `plazo_segun_destino` solo
puede resolverse en código cuando el plazo solicitado ya está dentro del
tope MÁS BAJO de las tres categorías posibles (36 meses) — ahí no hace
falta saber la categoría real, porque es válido sin importar cuál sea.
Cualquier plazo mayor a 36 meses siempre requiere al LLM interpretar el
texto real, sin excepción.

## Resultado medido (tras la corrección)

Sobre las 210 solicitudes sintéticas del dataset (`npm run seed`):

**140/210 (67%) resueltos por código con certeza total, 0 llamadas al
LLM. 70/210 (33%) requieren el agente real** (todo plazo > 36 meses, sin
importar el destino declarado).

Esto es un split más conservador que el 88/12 de la primera versión —
y correcto: el número anterior incluía casos "resueltos" por una
adivinanza de texto, no por certeza. El 67% actual es el límite real de lo
que un corpus con reglas de plazo por categoría permite resolver sin
interpretar texto libre.

## Decisiones de diseño explícitas

- **"Resolver con certeza o no resolver" en vez de "resolver con alta
  confianza".** El criterio de corte no es una probabilidad, es binario:
  ¿puede el código garantizar la MISMA respuesta en cada corrida, sin
  excepción? Si sí, resuelve. Si no, se abstiene por completo — nunca
  arriesga una aproximación con LLM barato ni con heurísticas de baja
  confianza.
- **Nunca sobreescribir un dictamen con otro.** Un segundo análisis
  (pedido manualmente) siempre crea una fila nueva. El primer dictamen
  (resuelto por reglas o por el agente) permanece intacto, incluso si ya
  está `EN_FIRME`. Esto es una decisión de auditoría: nada desaparece ni
  se reemplaza silenciosamente.
- **La animación del checklist no es teatro.** Los veredictos ya están
  calculados antes de que empiece la animación; la revelación secuencial
  es puramente de presentación (para que el fast-path no se sienta como un
  dashboard estático), no una simulación de trabajo que no ocurrió.

## Tensión sin resolver, documentada a propósito

El punto de partida de esta exploración fue una preocupación real: si la
mayoría de los casos nunca tocan al LLM, la experiencia deja de sentirse
como "un agente inteligente trabajando activamente" (que es explícitamente
lo que pide 5.3.8 / el tip de UX de las instrucciones) y empieza a sentirse
más como un motor de reglas con IA decorativa para el resto. El checklist
animado es un intento de mitigar eso, pero es una mitigación de diseño, no
una resolución completa de la tensión.

Tras eliminar el clasificador léxico, el balance real quedó en 67%
código / 33% agente sobre este dataset — más equilibrado que el 88/12
original, precisamente porque ya no se le permite al código "resolver"
casos que en realidad requerían interpretar texto. Sigue siendo cierto que
la proporción exacta depende de qué tan comunes sean en la práctica los
plazos largos (>36 meses): un banco cuya cartera sea mayormente créditos
cortos vería el fast-path dominar; uno con más financiamiento de largo
plazo (activo fijo, expansión) vería al agente intervenir en una fracción
mucho mayor. Vale la pena medirlo contra datos reales antes de adoptar
esto como arquitectura definitiva — y, en cualquier caso, el principio que
se mantiene fijo es que esa proporción debe ser una CONSECUENCIA del
mérito real de cada caso, nunca un objetivo a optimizar bajando el
estándar de qué cuenta como "resuelto".
