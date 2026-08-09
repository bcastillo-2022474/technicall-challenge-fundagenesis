# Bitacora de aprendizaje

**1. Conceptos que no dominaba y tuve que aprender.**
El problema de resolucion regla-vs-excepcion en recuperacion lexica: no
tenia intuicion previa de que un top_k bajo puede sacar una excepcion
valida del contexto simplemente porque su solape de palabras clave con la
consulta es menor que el de una regla general vecina. Tambien tuve que
pensar en serio por primera vez la diferencia entre "validar en aplicacion"
y "restriccion a nivel de base de datos" para el mismo invariante (G3): no
es lo mismo un `if` en TypeScript que un `CHECK` que el motor de la base de
datos hace cumplir aunque el `INSERT` venga de otro lado.

**2. Que consulte y como lo verifique.**
Use el propio JSON de politicas entregado como fuente de verdad para
disenar el corpus extendido (no inventé reglas fuera de ese estilo). Para
decisiones tecnicas (SSE vs WebSockets, CHECK constraints en SQLite,
decimal.js vs Number) confirme comportamiento corriendo el codigo
directamente contra datos reales en vez de confiar en memoria: por ejemplo,
verifique con `curl` en modo streaming que los eventos SSE realmente llegan
incrementalmente, y corri `buscarPolitica` de forma aislada contra el
corpus para confirmar el ranking real antes de decidir el fix de top_k.

**3. Una decision que cambie a mitad de camino.**
Al escribir el motor de reglas, el primer intento usaba `top_k=3` en todas
las consultas al corpus (igual que el ejemplo de la firma de la
herramienta). Al correr los 10 casos de evaluacion, 2 de los 3 casos de
aprobacion con excepcion fallaban: el sistema rechazaba solicitudes que
deberian aprobarse bajo POL-7.3/POL-3.7 porque esas politicas ni siquiera
aparecian en los resultados de busqueda. La evidencia (la salida exacta del
script de evaluacion mostrando que politica se cito) me hizo subir el top_k
y enriquecer la consulta con terminos de la excepcion para esa regla
especifica, en vez de asumir que un top_k fijo bastaba para todo el corpus.

**4. Que haria distinto con una semana mas.**
Conectaria un LLM real (con tool use autentico) en vez del motor de reglas
determinista, y compararia sus decisiones contra las de este motor sobre
las mismas 200+ solicitudes para medir divergencia. Tambien implementaria
una tabla de amortizacion real (en vez de la aproximacion lineal de la
cuota anual) y agregaria un indice de texto completo (FTS5) para probar la
estrategia de recuperacion a un corpus de politicas mas grande, en vez de
la busqueda lexica artesanal que use aqui.
