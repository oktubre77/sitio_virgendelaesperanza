// Evangelio del día leído con una voz sintética natural (Azure AI Speech).
//
// GET /api/evangelio-voz?fecha=AAAA-MM-DD → mp3 con el Evangelio y la palabra
// del día de esa fecha, leídos con una voz neuronal en español de Argentina.
//
// El texto sale del mismo RSS de Vatican News que muestra la sección Lectio.
// Solo se aceptan fechas que estén en el feed (unas dos semanas), así nadie
// puede gastar el cupo pidiendo textos sueltos.
//
// El mp3 de cada fecha se genera una sola vez: la respuesta queda guardada en
// la CDN de Vercel. Un Evangelio con su reflexión son unos 3.000 caracteres, o
// sea unos 100.000 por mes, dentro de los 500.000 gratis por mes del plan F0.
//
// Configuración en Vercel (Settings → Environment Variables):
//   AZURE_SPEECH_KEY     clave del recurso de Speech (obligatoria)
//   AZURE_SPEECH_REGION  región del recurso, por ejemplo eastus (obligatoria)
//   AZURE_SPEECH_VOICE   voz, por defecto es-AR-TomasNeural (opcional;
//                        por ejemplo es-AR-ElenaNeural para voz femenina)
//   AZURE_SPEECH_RATE    velocidad, por defecto -8% (opcional)
// Sin clave la función responde 503 y la página pasa sola al audio de Vatican News.

const { FEEDS, parsear, decodificar } = require('./rss');

const VOZ_POR_DEFECTO = 'es-AR-TomasNeural';
const VELOCIDAD_POR_DEFECTO = '-8%';
// 48 kbps mono: cinco minutos pesan menos de 2 MB y cargan bien con datos.
const FORMATO = 'audio-24khz-48kbitrate-mono-mp3';

function configuracion(env = process.env) {
  const clave = (env.AZURE_SPEECH_KEY || '').trim();
  // "East US" o " eastus " quedan como eastus.
  const region = (env.AZURE_SPEECH_REGION || '').toLowerCase().replace(/\s+/g, '');
  if (!clave || !/^[a-z0-9]+$/.test(region)) return null;
  const voz = (env.AZURE_SPEECH_VOICE || '').trim();
  const velocidad = (env.AZURE_SPEECH_RATE || '').trim();
  return {
    clave,
    region,
    voz: /^[a-z]{2}-[A-Z]{2}-[A-Za-z0-9:]+$/.test(voz) ? voz : VOZ_POR_DEFECTO,
    velocidad: /^[+-]?\d{1,2}%$/.test(velocidad) ? velocidad : VELOCIDAD_POR_DEFECTO,
  };
}

function fechaDelItem(item) {
  const m = (item.link || '').match(/\/(\d{4})\/(\d{2})\/(\d{2})\.html/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

// El feed trae las tildes como entidades (&aacute;, &ntilde;, &iquest;…) y
// decodificar() de rss.js solo conoce unas pocas. Las letras con tilde,
// diéresis, etc. se arman con la marca combinada y se normalizan.
const MARCAS = { acute: '\u0301', grave: '\u0300', tilde: '\u0303', uml: '\u0308', circ: '\u0302' };
const OTRAS = {
  iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’',
  hellip: '…', mdash: '—', ndash: '–', ordf: 'ª', ordm: 'º', middot: '·', ccedil: 'ç', Ccedil: 'Ç',
};
function decodificarTodo(s) {
  const conLetras = String(s)
    .replace(/&([a-zA-Z])(acute|grave|tilde|uml|circ);/g, (t, letra, marca) => (letra + MARCAS[marca]).normalize('NFC'))
    .replace(/&([a-zA-Z]+);/g, (t, nombre) => (OTRAS[nombre] !== undefined ? OTRAS[nombre] : t));
  return decodificar(conLetras);
}

// Separa el HTML del feed en párrafos de texto plano.
function parrafos(html) {
  const partes = String(html || '').split(/<\/p>/i);
  return partes
    .map(p => decodificarTodo(p.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' '))
      .replace(/\(\s*(…|\.\.\.)\s*\)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim())
    .filter(Boolean);
}

// "Lucas 1, 26-38" o "Juan 1, 6-8. 19-28" → "Lucas". La cita no se lee en voz
// alta: la voz diría "veintiséis menos treinta y ocho".
const LIBROS = { mateo: 'Mateo', marcos: 'Marcos', lucas: 'Lucas', juan: 'Juan' };
function libroDeCita(texto) {
  const m = /^(Mateo|Marcos|Lucas|Juan)\s+\d+\s*,\s*\d/i.exec(texto || '');
  return m ? LIBROS[m[1].toLowerCase()] : '';
}

// Del item del feed arma lo que se lee: el anuncio del Evangelio, el texto y la
// palabra del día que viene después (el feed no marca dónde termina uno y
// empieza la otra, así que se leen seguidos, como en el audio de Vatican News).
function textoParaLeer(item) {
  const ps = parrafos(item.description || item.content || '');
  let i = ps.findIndex(p => /^lectura del santo evangelio/i.test(p));
  let libro = '';
  if (i >= 0) {
    if (libroDeCita(ps[i + 1])) i++; // se saltea la cita
  } else {
    // Algunos días el feed trae solo la cita, sin el anuncio.
    i = ps.findIndex(p => libroDeCita(p));
    if (i < 0) return null;
    libro = libroDeCita(ps[i]);
  }
  if (!libro) {
    const anuncio = ps.slice(0, i + 1).reverse().find(p => /^lectura del santo evangelio/i.test(p)) || '';
    const m = /seg[uú]n san (Mateo|Marcos|Lucas|Juan)/i.exec(anuncio);
    libro = m ? LIBROS[m[1].toLowerCase()] : (libroDeCita(ps[i]) || '');
  }
  const cuerpo = ps.slice(i + 1);
  if (!cuerpo.length || !libro) return null;
  return [`Lectura del santo Evangelio según san ${libro}.`, ...cuerpo];
}

function escaparXml(s) {
  return String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
}

function ssml(parrafosTexto, cfg) {
  const idioma = cfg.voz.slice(0, 5);
  const cuerpo = parrafosTexto
    .map(p => escaparXml(p))
    .join('<break time="900ms"/>');
  return `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${idioma}">` +
    `<voice name="${cfg.voz}"><prosody rate="${cfg.velocidad}">${cuerpo}</prosody></voice></speak>`;
}

async function conCorte(ms, fn) {
  const ctrl = new AbortController();
  const corte = setTimeout(() => ctrl.abort(), ms);
  try { return await fn(ctrl.signal); } finally { clearTimeout(corte); }
}

// Causa de una falla de red: fetch() solo dice "fetch failed" y deja el
// motivo real (ENOTFOUND, ECONNREFUSED, certificado…) en e.cause.
function causa(e) {
  if (e && e.name === 'AbortError') return 'tiempo agotado';
  const c = e && e.cause;
  const detalle = c && (c.code || c.message);
  return String(detalle || (e && e.message) || 'error desconocido');
}

async function leerFeed() {
  const r = await conCorte(8000, signal => fetch(FEEDS.lectio, {
    signal,
    headers: {
      'User-Agent': 'Mozilla/5.0 (compatible; PeregrinosDeLaEsperanza/1.0; +https://www.peregrinosdelaesperanza.org)',
      Accept: 'application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
    },
  })).catch(e => { throw new Error(`Vatican News: ${causa(e)}`); });
  if (!r.ok) throw new Error(`Vatican News respondió HTTP ${r.status}`);
  return parsear(await r.text());
}

async function sintetizar(texto, cfg) {
  const r = await conCorte(25000, signal => fetch(`https://${cfg.region}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: 'POST',
    signal,
    headers: {
      'Ocp-Apim-Subscription-Key': cfg.clave,
      'Content-Type': 'application/ssml+xml',
      'X-Microsoft-OutputFormat': FORMATO,
      'User-Agent': 'PeregrinosDeLaEsperanza',
    },
    body: ssml(texto, cfg),
  })).catch(e => { throw new Error(`Azure Speech (región ${cfg.region}): ${causa(e)}`); });
  if (!r.ok) throw new Error(`Azure Speech respondió HTTP ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

function error(res, codigo, mensaje, detalle) {
  res.setHeader('Cache-Control', 'no-store');
  const cuerpo = { status: 'error', message: mensaje };
  if (detalle) cuerpo.detalle = detalle;
  res.status(codigo).json(cuerpo);
}

// Motivo corto y sin datos sensibles (solo el paso y el código HTTP), para
// poder ver qué falló sin entrar a los logs de Vercel.
function motivo(e) {
  return String((e && e.message) || 'error desconocido').slice(0, 120);
}

async function handler(req, res) {
  const fecha = String((req.query && req.query.fecha) || '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return error(res, 400, 'fecha inválida');

  const cfg = configuracion();
  if (!cfg) return error(res, 503, 'voz no configurada');

  // HEAD: la página pregunta si hay voz sin generar nada.
  if (req.method === 'HEAD') {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.status(200).end();
    return;
  }
  if (req.method !== 'GET') return error(res, 405, 'método no permitido');

  try {
    const items = await leerFeed();
    const item = items.find(i => fechaDelItem(i) === fecha);
    if (!item) return error(res, 404, 'no hay Evangelio para esa fecha');
    const texto = textoParaLeer(item);
    if (!texto) throw new Error('No se encontró el Evangelio en el item');

    const mp3 = await sintetizar(texto, cfg);
    // El Evangelio de una fecha no cambia: la CDN lo guarda un año.
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=31536000, immutable');
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Content-Length', String(mp3.length));
    res.status(200).end(mp3);
  } catch (e) {
    console.error('api/evangelio-voz', fecha, e && e.message);
    error(res, 502, 'No se pudo generar el audio', motivo(e));
  }
}

module.exports = handler;
module.exports.configuracion = configuracion;
module.exports.parrafos = parrafos;
module.exports.textoParaLeer = textoParaLeer;
module.exports.ssml = ssml;
