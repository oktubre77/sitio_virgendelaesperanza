# sitio_virgendelaesperanza

## Flujo recomendado para Avisos (WhatsApp -> Web)

### Objetivo
Recibir la información del folleto por WhatsApp y publicarla en la sección **Avisos** sin editar código cada vez.

### Paso 1: Crear Google Form conectado a una hoja
Crear un formulario con estos campos:
- `titulo`
- `fecha`
- `resumen`
- `detalle`
- `imagen` (URL de imagen pública)
- `estado` (usar valores: `borrador` o `publicado`)

Configurar el formulario para que guarde respuestas en Google Sheets.

### Paso 2: Publicar la hoja como CSV
En Google Sheets:
1. Archivo -> Compartir -> Publicar en la web
2. Elegir la pestaña de avisos
3. Formato: `CSV`
4. Copiar la URL publicada

### Paso 3: Conectar el sitio
En `index.html`, dentro del script principal, buscar:

`const AVISOS_CSV_URL = '';`

Pegar allí la URL CSV publicada.

### Paso 4: Publicación
- Cada aviso nuevo llega por WhatsApp.
- Se carga en el Google Form.
- Solo los avisos con `estado = publicado` se muestran en la web.

### Encabezados esperados en CSV
La lectura automática usa estos nombres de columnas (sin importar mayúsculas):
- `titulo`
- `fecha`
- `resumen`
- `detalle`
- `imagen`
- `estado`

Si no hay URL configurada o falla la carga remota, el sitio usa los avisos locales de respaldo.

## Cadena de favores (`/cadena-de-favores/`)

Cada enlace de la cadena tiene un código propio (`c`) y el del eslabón anterior (`p`).
La primera vez que alguien abre un enlace, la función `api/cadena.js` lo guarda con
número = anterior + 1. Así el número no se puede trucar y la página muestra los totales:
veces que se pasó, eslabón más lejano y cadenas empezadas.

### Conectar la base de datos (una sola vez)
1. En Vercel, abrir el proyecto → pestaña **Storage** → **Create Database** → **Upstash for Redis** (plan gratuito).
2. Conectarla a este proyecto. Vercel crea solas las variables `KV_REST_API_URL` y `KV_REST_API_TOKEN`.
3. Volver a desplegar (Deployments → Redeploy).

Mientras la base no esté conectada, la página igual funciona: muestra el número que viene
en el enlace (`e`) y no muestra los totales.

### Qué se guarda
- `cf:l:<código>`: número de eslabón, código anterior y fecha.
- `cf:total`, `cf:max`, `cf:cadenas`: los totales.
- `cf:rl:<hash>`: límite de 30 eslabones nuevos por hora por conexión (la IP se guarda solo como hash y se borra a la hora).

### Comentarios de la cadena
En `/cadena-de-favores/` la gente puede contar cómo pasó la cadena. **Nada se publica
sin aprobación**: los comentarios quedan en espera hasta que la persona que modera los aprueba en
`/cadena-de-favores/moderar.html`.

Para habilitar la moderación (una sola vez):
1. En Vercel → **Settings** → **Environment Variables**, crear `CADENA_CLAVE` con una clave larga (Production y Preview).
2. **Redeploy**.

Límites: 5 comentarios por hora por conexión, 500 caracteres, hasta 300 en espera.
Claves en la base: `cf:com:<id>` (texto, nombre, eslabón, fecha), `cf:com:pend` y `cf:com:ok`.

## Bolsa de trabajo (`/bolsa-de-trabajo/`)

Peregrinos de la Esperanza solo publica los perfiles: **en la página nunca se publican teléfonos, DNI ni direcciones**.
Quien quiere contratar toca «Contactar por mail» y le escribe directo a la persona; si los dos quieren, después se pasan los teléfonos.
El mail no está escrito en el HTML (se arma al tocar el botón), pero sí figura en el CSV público:
por eso el formulario tiene que avisar que ese mail lo van a ver los empleadores.

### Planillas (dos, separadas a propósito)
1. **Planilla privada**: la que recibe las respuestas del Google Form (con teléfono y todo). No se publica nunca.
2. **Planilla pública**: otra planilla aparte, con una sola pestaña y estas columnas:
   `codigo`, `mail`, `nombre` (nombre de pila e inicial), `oficio`, `zona`, `disponibilidad`, `experiencia`,
   `referencia` (si/vacío), `comunidad` (si/vacío), `estado` (`publicado` u otro), `hasta` (AAAA-MM-DD, inclusiva).
   Se puede llenar a mano o con `IMPORTRANGE` + `QUERY` trayendo solo esas columnas de la privada.
   Archivo → Compartir → Publicar en la web → esa pestaña → CSV.

No publicar una pestaña de la planilla privada: tiene que ser otro archivo, así el CSV no puede exponer los teléfonos.

### Conectar
En `bolsa-de-trabajo/index.html`, dentro del script:
- `FORMULARIO_URL`: enlace del Google Form. Vacío = «Quiero anotarme» abre WhatsApp.
- `PERFILES_CSV_URL`: URL del CSV de la planilla pública. Vacío = se muestra «Todavía no hay perfiles».

Solo se muestran filas con `estado = publicado`, un `mail` válido y `hasta` vacía o no vencida.
Para ver el diseño con perfiles de ejemplo: `/bolsa-de-trabajo/?ejemplo=1` (llevan el cartel «EJEMPLO»).
