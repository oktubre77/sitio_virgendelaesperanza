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
El mail no está escrito en el HTML: se arma al tocar el botón.

### Cómo funciona
1. La persona completa el formulario de la página (todos los campos obligatorios, salvo la referencia). Se valida en la página y otra vez en `api/bolsa.js`.
2. La inscripción queda **en espera** en la misma base Upstash Redis de la cadena de favores.
3. Quien modera entra a `/bolsa-de-trabajo/moderar.html` con la **misma clave** que los comentarios (`CADENA_CLAVE`), y aprueba o rechaza. Ahí también marca las insignias, renueva o quita perfiles.
4. Al aprobar, el perfil recibe un código (`BT-001`…) y aparece en la página.

Se publica: nombre de pila + inicial del apellido, oficio, zona, disponibilidad, experiencia, mail e insignias.
El apellido completo y la referencia solo los ve quien modera.

### Cuánto duran los datos (se borran solos)
- Inscripción sin revisar: 30 días.
- Perfil publicado: 3 meses desde que se aprueba o se renueva.
- Rechazar o «Quitar y borrar»: se borra en el momento (sirve para las bajas que se piden por WhatsApp).

Claves en la base: `bt:p:<id>` (datos), `bt:pend`, `bt:ok`, `bt:n` (contador de códigos), `bt:rl:<hash>` (3 envíos por hora por conexión).
Para ver el diseño con perfiles de ejemplo: `/bolsa-de-trabajo/?ejemplo=1`.

## Cartelera de ofertas de trabajo (`/bolsa-de-trabajo/ofertas/`)

Junta en una página ofertas de trabajo de Hurlingham, Villa Tesei y William C. Morris. Tiene dos fuentes:

- **Comercios y vecinos:** cargan su oferta con el formulario de la página. Nada se publica sin aprobación en `/bolsa-de-trabajo/moderar-ofertas.html` (misma clave `CADENA_CLAVE`). Sin revisar se borra a los 15 días; publicada, a los 30 (se puede renovar).
- **Portales de empleo, vía Jooble:** `api/ofertas-actualizar.js` corre una vez por día con Vercel Cron (10:00 UTC, 7:00 de Argentina; ver `crons` en `vercel.json`) y usa la API oficial de Jooble. Cada día se reemplaza la lista entera, se descartan avisos de más de 30 días y, si la actualización deja de andar, la lista se borra sola a los 4 días.

Computrabajo, Bumeran, ZonaJobs e Indeed no permiten copiar sus avisos: la página solo enlaza a sus búsquedas ya filtradas por Hurlingham.

### Para activar las ofertas de portales

1. Pedir la clave gratis en https://ar.jooble.org/api/about (el plan gratis permite 100 búsquedas por día; la cartelera usa 3).
2. En Vercel → Settings → Environment Variables, cargar `JOOBLE_API_KEY` con esa clave. Opcional: `CRON_SECRET` con cualquier texto largo, para que solo Vercel pueda disparar la actualización.
3. Volver a desplegar. Para no esperar al día siguiente, correrla a mano:
   `curl -X POST -H "Authorization: Bearer <CADENA_CLAVE>" https://www.peregrinosdelaesperanza.org/api/ofertas-actualizar`

Ejemplos de diseño: `/bolsa-de-trabajo/ofertas/?ejemplo=1`.

## Evangelio del día con voz natural (`/api/evangelio-voz`)

La sección Lectio del inicio ofrece el audio del Evangelio en este orden:
1. La grabación propia del día, si está en `audio/evangelio/` (ver `audio/evangelio/LEEME.md`).
2. Una voz sintética natural en español de Argentina (Azure AI Speech), que lee el
   Evangelio y la palabra del día del feed de Vatican News.
3. El audio de Vatican News.

La voz se genera una vez por fecha y queda guardada en la CDN de Vercel. El Evangelio
con su reflexión son unos 3.000 caracteres por día (unos 100.000 por mes), dentro del
plan gratuito F0 de Azure Speech (500.000 caracteres de voz neuronal por mes).

### Conectar la voz (una sola vez)
1. En el portal de Azure, crear un recurso **Speech** con el plan de precios **Free F0**.
2. En el recurso, abrir **Keys and Endpoint** y copiar una clave (**KEY 1**) y la
   región (**Location/Region**, por ejemplo `eastus`).
3. En Vercel, abrir el proyecto → **Settings** → **Environment Variables** y cargar:
   - `AZURE_SPEECH_KEY`: la clave.
   - `AZURE_SPEECH_REGION`: la región.
   - Opcional `AZURE_SPEECH_VOICE`: la voz. Por defecto `es-AR-TomasNeural`
     (masculina); `es-AR-ElenaNeural` es femenina.
   - Opcional `AZURE_SPEECH_RATE`: la velocidad, por defecto `-8%` (un poco más pausada).
4. Volver a desplegar (Deployments → Redeploy).

Sin esas variables la función responde 503 y el sitio sigue usando el audio de
Vatican News, como hasta ahora.
