# Asistente de originacion crediticia PyME — MVP

Esta es una version **MVP deliberadamente minima**: el objetivo fue entender el
flujo completo (herramientas -> guardarrailes -> salida estructurada ->
persistencia -> frontend con streaming), no producir un sistema de
produccion. Se reescribira desde cero mas adelante.

Backend: Node.js + TypeScript, Express, better-sqlite3, decimal.js, zod.
Frontend: React + TypeScript (Vite).
No se uso ningun framework de agentes (Mastra, Vercel AI SDK, etc.) porque
no hay LLM real conectado — ver seccion "Por que no hay LLM" abajo.

## Como correrlo

```bash
# servidor
cd server
npm install
npm run seed   # genera 210 solicitudes sinteticas + 120 dictamenes historicos
npm run dev    # http://localhost:4000

# frontend (otra terminal)
cd client
npm install
npm run dev    # http://localhost:5173

# evaluacion
cd server
npm run eval   # corre los 10 casos de server/src/eval/casos.ts
```

## Por que no hay LLM real (decision explicita)

No habia `ANTHROPIC_API_KEY` ni `OPENAI_API_KEY` disponibles en el entorno
de desarrollo de este MVP. En vez de bloquear el ejercicio en conseguir una
credencial, `server/src/agente.ts` implementa un **motor de reglas
determinista** que sigue exactamente la misma secuencia de llamadas a
herramientas que seguiria un agente LLM real: `obtener_solicitud ->
calcular_indicadores -> buscar_politica (varias veces) -> construir
Dictamen -> registrar_dictamen`. Cada paso se emite por SSE y se registra en
observabilidad igual que se registraria una tool call real.

Lo que **no** es un stub: los guardarrailes G1-G5, el esquema de salida
(zod), el calculo de indicadores en decimal exacto, la persistencia
transaccional/idempotente y las restricciones de base de datos. Sustituir
`analizarYRegistrarSolicitud` por una llamada real a un LLM con tool use es
un cambio localizado a un archivo (`agente.ts`); el resto del sistema
(herramientas, guardarrailes, DB, frontend, SSE) no cambia. Esa separacion
es intencional y es el punto principal que este MVP demuestra: **el
harness de guardarrailes vive fuera del prompt/modelo**, no dentro de el.

## Estrategia de precalculo de indicadores (5.3.1)

**Cache en aplicacion**: los 5 indicadores se calculan una vez, en codigo
(`decimal.js`, nunca `Number`), en `indicadores.ts#calcularIndicadores`, y
se guardan como columnas `ind_*` en la tabla `solicitudes` al momento de
sembrar los datos (`seed.ts`). El agente los lee, no los recalcula.

Se eligio esto sobre una vista materializada o un trigger porque:
- SQLite no soporta `MATERIALIZED VIEW` con refresco automatico; para
  lograrlo igual habria que escribir un trigger `AFTER UPDATE`, que termina
  siendo el mismo trabajo que un cache en aplicacion pero con logica en SQL
  en vez de TypeScript (peor para legibilidad, que es la prioridad de este
  MVP).
- El punto 5.6 saca explicitamente del alcance el mantenimiento de
  solicitudes ("los datos se generan una sola vez"), asi que no hay flujo
  de "editar solicitud" que ejercite la invalidacion. Si existiera, la
  invalidacion es: volver a llamar `calcularIndicadores` y hacer
  `UPDATE solicitudes SET ind_* = ...` — la misma funcion que usa el seed.

## Estrategia de acceso al corpus de politicas (5.3.2)

Corpus completo en memoria (28 politicas, JSON) + busqueda lexica por
palabras clave (sin vector store). Justificacion:
- A este tamaño el corpus completo cabe en ~2-3k tokens; un vector store
  agrega infraestructura (embeddings, indice, dependencias) sin beneficio
  medible.
- `buscar_politica(consulta, top_k)` existe igual, con la firma exacta
  pedida, para que el patron de acceso sea el mismo que tendria una version
  con busqueda vectorial: cambiar la implementacion interna de
  `politicas.ts#buscarPolitica` no requiere tocar el agente ni las rutas.

**Resolucion de ambiguedad regla/excepcion**: se detecto durante el
desarrollo que top_k bajo (3) hacia que las excepciones (POL-7.3, POL-3.7)
quedaran fuera del top-k porque su solape de palabras clave con la consulta
es menor que el de la regla general vecina (POL-2.9). La solucion aplicada
fue subir `top_k` a 8 especificamente en la consulta de capacidad de pago y
enriquecer la consulta con terminos como "excepcion", "garantia",
"antiguedad" — es decir, el agente necesita ver la regla general Y sus
excepciones en la misma llamada para poder elegir el tope correcto en
codigo (`agente.ts`, Regla 5). Este es exactamente el tipo de caso que
5.2.2 pide ejercitar deliberadamente.

**Que haria distinto a 500 politicas o con cambios semanales**: pasaria a
un indice invertido con BM25 real (p.ej. SQLite FTS5) o embeddings +
`sqlite-vec`/pgvector, y agregaria un campo `vigente_desde`/`vigente_hasta`
por politica para poder filtrar por version sin tener que re-indexar todo
el corpus en cada cambio.

## Guardarrailes (G1-G5) — donde viven en el codigo

Todos estan implementados en `tools.ts#registrar_dictamen`, fuera de
cualquier prompt, y se ejecutan sobre la salida ya validada por zod:

- **G1** (cita verificable): `politicas.ts#citaEsVerificable` compara el
  `texto_literal` de cada cita contra el corpus real. Si ninguna cita
  sobrevive, `agente.ts` fuerza `ESCALADO_A_COMITE` antes de persistir.
- **G2** (coherencia numerica): `registrar_dictamen` recalcula los
  indicadores con `calcular_indicadores` y compara string-a-string contra
  los del dictamen; cualquier discrepancia rechaza la persistencia.
- **G3** (topes de monto en DB): `db.ts` tiene un `CHECK` a nivel de tabla
  que impide que `monto_recomendado` supere `monto_solicitado` o el tope de
  politica guardado en la misma fila. No es solo validacion en aplicacion:
  si el `INSERT` viola el CHECK, better-sqlite3 lanza y se traduce a un
  rechazo explicito.
- **G4** (autorizacion humana): monto > Q250,000 o riesgo ALTO dejan el
  dictamen en estado `PENDIENTE_AUTORIZACION` en vez de `EN_FIRME`. El
  frontend exige un click explicito (`POST /api/dictamenes/:id/confirmar`)
  para pasar a `EN_FIRME`.
- **G5** (entrada no confiable): `destino_fondos` se lee y se muestra al
  analista tal cual, pero el motor de reglas nunca lo interpreta como
  instruccion — no hay ningun parser de "comandos" sobre ese campo. Se
  verifica con el caso adversarial de manipulacion en `eval/casos.ts`.

## Camino de fallo cuando el objeto es invalido

`DictamenSchema` (zod) se valida en `registrar_dictamen` antes de tocar la
base de datos. Si falla, se devuelve `{ ok: false, motivo_rechazo }` sin
persistir nada — no hay reintento automatico. La razon: en un sistema real,
reintentar a ciegas sobre una salida invalida puede repetir el mismo error
(si la causa es estructural, p.ej. el modelo confundio el esquema) o
enmascarar un problema de guardarrail (G1/G2) que *deberia* frenar el flujo
en vez de intentarse de nuevo silenciosamente. Un dictamen que no pasa
schema o guardarrail queda simplemente sin registrar, visible en
observabilidad como una llamada fallida a `registrar_dictamen`, y el
analista ve el error explicito en vez de una aprobacion emitida a ciegas.

## Chat en streaming, SSE y cancelacion

Se eligio SSE sobre WebSockets: el flujo es unidireccional
servidor->cliente, y `fetch` + `AbortController` ya da cancelacion sin
necesitar un protocolo full-duplex. `POST /api/chat/analizar` devuelve
`text/event-stream`; el cliente lee el `body` como stream y parsea eventos
`sesion`, `paso_herramienta`, `dictamen_final`, `fin`. Cancelar aborta el
`fetch` en el cliente y notifica a `POST /api/chat/cancelar/:session_id`
para que el servidor deje de emitir eventos restantes (el registro en DB
que ya se hizo no se deshace — con un LLM real, este mismo flag se
consultaria entre chunks del streaming del proveedor para cortar la
generacion real a mitad de camino).

## Observabilidad (5.3.7)

Tabla `eventos_observabilidad`: session_id, prompt_version, modelo,
herramienta, argumentos/resultado (JSON), tokens de entrada/salida
estimados, latencia y costo estimado. Como no hay LLM real, tokens/costo se
estiman por longitud de texto serializado (`observabilidad.ts`); con un
proveedor real vendrian del uso reportado por su API.

## Simplificaciones documentadas

- La "cuota anual estimada del nuevo credito" se aproxima como
  `monto / (plazo_meses / 12)` (amortizacion lineal de capital, sin interes
  compuesto). Una tabla de amortizacion real quedo fuera de alcance.
- El `CHECK` de G3 en SQLite compara `CAST(... AS REAL)`, que no es
  decimal exacto a nivel de motor — la aritmetica exacta ocurre en
  `decimal.js` antes de que el valor llegue a la DB; el CHECK es solo el
  ultimo cerrojo de seguridad, no el lugar donde se calculan los numeros.

## Puntos extra

No se implemento ninguno de los 5.4 (reranking, MCP, multimodal, memoria
persistente, LLM-as-judge): se prioriza tener el flujo obligatorio completo
y correcto sobre agregar una extension opcional a un MVP que se va a
descartar.
