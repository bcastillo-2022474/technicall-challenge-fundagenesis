# Bitacora de aprendizaje

**1. Conceptos que no dominaba y tuve que aprender.**
Que "darle un LLM a un problema" y "darle tool use a un LLM" no son lo
mismo que "el LLM deberia decidir todo". Empece dandole al agente 5-6
herramientas y dejando que el modelo decidiera cuando llamar cada una,
incluidas cosas deterministas (umbrales de score, antiguedad, razones
financieras). Funcionaba, pero era fragil: en una corrida el modelo
"olvido" llamar la herramienta que revisaba consistencia financiera y
aprobo una solicitud con datos inconsistentes. Tuve que aprender la
diferencia entre datos que el agente *elige* consultar (dependen de lo que
encuentra, como buscar una politica) y datos que *siempre* necesita sin
excepcion (los indicadores, los veredictos de umbral) — estos ultimos no
deberian ser una tool que el modelo puede decidir invocar o no, deben
inyectarse en el contexto como un hecho ya resuelto. Tambien tuve que
aprender, de forma practica y no teorica, la diferencia entre indices de
busqueda aproximada (HNSW/IVFFlat) y por que a un corpus de 28 politicas
ninguno de los dos aporta nada frente a comparar por fuerza bruta.

**2. Que consulte y como lo verifique.**
No confie en ningun numero de rate limit o pricing citado de memoria ni de
busquedas web genericas: los verifique contra la API real. Cuando una
busqueda web dijo que cierto modelo tenia tal limite de tasa, lo confirme
mandando rafagas de solicitudes reales a la API y leyendo el `quotaId`
exacto del error 429 que Google devuelve para esta cuenta especifica — el
resultado fue distinto al que decian varios articulos de blog. Igual con
costos: en vez de asumir que quitar 3 tool calls "ahorra dinero", corri un
analisis real antes y despues, lei los tokens/costo reales que quedaron en
la tabla de observabilidad, y en el proceso encontre un bug propio (estaba
cobrando tokens/costo a pasos que ya no hacian ninguna llamada al
proveedor, solo por el tamaño del JSON que devolvian).

**3. Una decision que cambie a mitad de camino.**
La mas grande: exponer `evaluar_reglas_deterministas` como una sexta
herramienta que el modelo podia llamar. Funcionaba (8-9/10 en evaluacion),
pero al reflexionar sobre por que un LLM tendria que "decidir" pedir un
dato que el 100% de los casos necesita, releí el enunciado y encontre que
el punto 5.3.1 ya decia explicitamente que los indicadores deterministas
debian "inyectarse directamente en el contexto como un bloque estable" en
vez de descubrirse "llamando herramientas en cada turno". Cambie la
arquitectura para que esos 3 datos (solicitud, indicadores, veredictos de
umbral) se calculen en codigo una sola vez y se inyecten en el primer
mensaje, dejando solo `buscar_politica` y `emitir_dictamen` como tools
reales. El resultado subio a 10/10 y elimino la clase de fallo de "el
modelo olvido llamar una herramienta obligatoria" — la evidencia que me
hizo cambiar no fue una intuicion sino la regresion real de 9/10 a 8/10 que
vi en una corrida cuando el modelo dejo de revisar la consistencia
financiera por su cuenta.

**4. Que haria distinto con una semana mas.**
Mediria de forma sistematica (no solo un caso a mano) cuanto ahorra en
costo y latencia la inyeccion de contexto frente al enfoque de tool-calling
puro, corriendo el mismo lote de 50-100 solicitudes con ambas arquitecturas
y comparando. Tambien implementaria una tabla de amortizacion real (en vez
de la aproximacion lineal de la cuota anual), y probaria la version lexica
de `buscar_politica` (que quedo en el codigo, sin usarse) contra la
semantica con una metrica real de precision de citas en vez de solo
observar cuál pasaba mas casos del set de evaluacion.
