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

- `reglas_deterministas.ts`: se agregó `clasificarDestinoFondos()`
  (clasificador léxico conservador de texto libre contra las categorías de
  POL-4.4) y un veredicto `plazo_segun_destino` cuyo `cumple` puede ser
  `null` — esa es la única señal que fuerza la ruta al LLM.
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

## Resultado medido

Sobre las 210 solicitudes sintéticas del dataset (`npm run seed`), con
frases de `destino_fondos` deliberadamente ambiguas agregadas al generador
para que el split sea representativo (no todas las frases sintéticas
originales eran clasificables, lo cual habría dado un 100% falso):

**185/210 (88%) resueltos por código, 0 llamadas al LLM. 25/210 (12%)
requieren el agente real**, exactamente los casos donde `destino_fondos`
no encaja en ninguna categoría reconocible Y el plazo excede el tope más
bajo posible (36 meses) — el caso genuinamente ambiguo, no una
aproximación.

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
una resolución completa de la tensión — sigue siendo cierto que el agente
real, con tool use genuino y razonamiento visible, solo aparece en ~12% de
los casos con este dataset. Si el dataset real tuviera una proporción
distinta de casos ambiguos, ese balance cambiaría, y vale la pena medirlo
antes de adoptar esto como arquitectura definitiva.
