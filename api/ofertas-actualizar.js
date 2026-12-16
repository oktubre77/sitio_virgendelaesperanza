// Actualización diaria de la cartelera de ofertas.
//
// La llama Vercel Cron una vez por día (ver "crons" en vercel.json, 10:00 UTC =
// 7:00 de Argentina). Junta ofertas de Hurlingham y alrededores desde la API
// oficial de Jooble y las guarda en la base para que /api/ofertas las muestre.
//
// Por qué Jooble: es un buscador que reúne avisos de muchos portales y ofrece
// una API para que otros sitios muestren sus resultados con el enlace al aviso.
// Copiar avisos directamente de Computrabajo, ZonaJobs, Bumeran o Indeed está
// prohibido en sus condiciones de uso, así que de esos la página solo pone un
// enlace a la búsqueda ya filtrada por zona.
//
// Variables de entorno (en Vercel):
//   JOOBLE_API_KEY  clave de la API, se pide gratis en https://ar.jooble.org/api/about
//   JOOBLE_HOST     opcional; por defecto ar.jooble.org
//   CRON_SECRET     opcional; si está, Vercel la manda y se exige.
//
// Cómo vencen las ofertas viejas:
//   - cada día se reemplaza la lista entera por la nueva;
//   - se descartan avisos de más de 30 días;
//   - la lista guardada se borra sola a los 4 días: si la actualización deja
//     de andar, la página no queda mostrando ofertas viejas.
//
// También se puede correr a mano (por ejemplo, la primera vez) con la clave de
// moderación: POST /api/ofertas-actualizar con "Authorization: Bearer <CADENA_CLAVE>".

const crypto = require('crypto');
const { configuracion, redis, claveIp, dentroDelLimite } = require('./_redis');
const { claveCorrecta } = require('./moderar');

const BUSQUEDAS = [
  { keywords: '', location: 'Hurlingham, Buenos Aires', radius: '8' },
  { keywords: '', location: 'Villa Tesei, Buenos Aires', radius: '4' },
  { keywords: '', location: 'William C. Morris, Buenos Aires', radius: '4' },
];
const POR_BUSQUEDA = 50;
const MAX_OFERTAS = 150;
const ANTIGUEDAD_MAX_MS = 30 * 24 * 3600 * 1000;
const VIDA_LISTA_S = 4 * 24 * 3600;
// Solo frena pedidos repetidos de Vercel Cron. Las corridas a mano no cuentan:
// antes contaban, y una corrida a mano a la tarde hacía que la automática de la
// mañana siguiente se salteara.
const MINIMO_ENTRE_CORRIDAS_MS = 12 * 3600 * 1000;
const INTENTOS_FALLIDOS_POR_HORA = 10;

// Avisos que suelen ser engaños o no son empleo: no se muestran.
const SOSPECHOSOS = /invert[ií]|inversi[oó]n|cripto|forex|trading|multinivel|network marketing|sin inversi|ingresos? extra desde (tu|su) casa|reclutador(a)? independiente|revendedor(a)?s? de cat[aá]logo/i;

const ENTIDADES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function texto(s, max) {
  return String(s || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) ? String.fromCodePoint(n) : todo;
      }
      const v = ENTIDADES[e.toLowerCase()];
      return v === undefined ? todo : v;
    })
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function enlaceSeguro(u) {
  try {
    const url = new URL(String(u || ''));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
  } catch (e) {
    return '';
  }
}

// Pasa un aviso de Jooble a lo que muestra la página.
function convertir(j, ahora = Date.now()) {
  const link = enlaceSeguro(j.link);
  const puesto = texto(j.title, 120);
  if (!link || !puesto) return null;
  const fecha = Date.parse(j.updated);
  if (Number.isFinite(fecha) && ahora - fecha > ANTIGUEDAD_MAX_MS) return null;
  const resumen = texto(j.snippet, 240);
  if (SOSPECHOSOS.test(puesto + ' ' + resumen)) return null;
  return {
    id: crypto.createHash('sha1').update(String(j.id || link)).digest('hex').slice(0, 12),
    puesto,
    empresa: texto(j.company, 80),
    lugar: texto(j.location, 80),
    resumen,
    sueldo: texto(j.salary, 60),
    tipo: texto(j.type, 40),
    fuente: texto(j.source, 60),
    fecha: Number.isFinite(fecha) ? new Date(fecha).toISOString() : '',
    link,
  };
}

async function buscar(host, clave, busqueda) {
  const r = await fetch(`https://${host}/api/${encodeURIComponent(clave)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...busqueda, page: '1', ResultOnPage: String(POR_BUSQUEDA) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw new Error('Jooble HTTP ' + r.status);
  const d = await r.json();
  return Array.isArray(d.jobs) ? d.jobs : [];
}

// Junta, limpia, saca repetidos y ordena de la más nueva a la más vieja.
function combinar(listas, ahora = Date.now()) {
  const vistas = new Set();
  const ofertas = [];
  for (const j of listas.flat()) {
    const o = convertir(j, ahora);
    if (!o) continue;
    const clave = o.link + '|' + (o.puesto + o.empresa).toLowerCase();
    if (vistas.has(o.id) || vistas.has(clave)) continue;
    vistas.add(o.id); vistas.add(clave);
    ofertas.push(o);
  }
  ofertas.sort((a, b) => (Date.parse(b.fecha) || 0) - (Date.parse(a.fecha) || 0));
  return ofertas.slice(0, MAX_OFERTAS);
}

// Quién puede correrla: Vercel Cron o alguien con la clave de moderación.
function esCron(req) {
  const dada = String(req.headers.authorization || '');
  if (process.env.CRON_SECRET) return dada === 'Bearer ' + process.env.CRON_SECRET;
  // Sin CRON_SECRET configurado, el pedido de Vercel Cron llega sin clave: se
  // acepta, pero solo una vez cada 12 horas (ver abajo), así nadie puede usarlo
  // para gastar las búsquedas del día.
  return /vercel-cron/i.test(String(req.headers['user-agent'] || ''));
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const db = configuracion();
  if (!db) return res.status(503).json({ error: 'sin-base' });

  let quien = esCron(req) ? 'cron' : '';
  if (!quien) {
    // Mismo freno que la moderación para quien prueba claves al azar.
    const claveFallos = claveIp(req, 'cf:rlm:');
    if ((Number(await redis(db, 'GET', claveFallos)) || 0) >= INTENTOS_FALLIDOS_POR_HORA) {
      return res.status(429).json({ error: 'limite' });
    }
    if (!claveCorrecta(req)) {
      await dentroDelLimite(db, claveFallos, INTENTOS_FALLIDOS_POR_HORA);
      return res.status(401).json({ error: 'clave' });
    }
    quien = 'manual';
  }

  const clave = String(process.env.JOOBLE_API_KEY || '').trim();
  if (!clave) return res.status(503).json({ error: 'sin-jooble', detalle: 'Falta la variable JOOBLE_API_KEY en Vercel.' });
  const host = String(process.env.JOOBLE_HOST || 'ar.jooble.org').trim().replace(/^https?:\/\//, '').replace(/\/.*$/, '');

  try {
    if (quien === 'cron') {
      const ultima = Number(await redis(db, 'GET', 'of:ext:ultima-cron')) || 0;
      if (Date.now() - ultima < MINIMO_ENTRE_CORRIDAS_MS) {
        return res.status(200).json({ ok: true, salteada: 'ya corrió hace menos de 12 horas' });
      }
      await redis(db, 'SET', 'of:ext:ultima-cron', Date.now());
    }

    const resultados = await Promise.allSettled(BUSQUEDAS.map(b => buscar(host, clave, b)));
    const fallidas = resultados.filter(r => r.status === 'rejected');
    fallidas.forEach(r => console.error('ofertas-actualizar:', r.reason && r.reason.message));
    if (fallidas.length === resultados.length) {
      // No se toca la lista anterior: se vence sola a los 4 días.
      return res.status(502).json({ error: 'jooble', detalle: String(fallidas[0].reason && fallidas[0].reason.message) });
    }
    const ofertas = combinar(resultados.filter(r => r.status === 'fulfilled').map(r => r.value));
    const actualizado = new Date().toISOString();
    await redis(db, 'SET', 'of:ext', JSON.stringify({ actualizado, origen: quien === 'cron' ? 'automatica' : 'manual', ofertas }), 'EX', VIDA_LISTA_S);
    return res.status(200).json({ ok: true, ofertas: ofertas.length, fallidas: fallidas.length, actualizado });
  } catch (err) {
    console.error('ofertas-actualizar:', err.message);
    return res.status(502).json({ error: 'base' });
  }
};

module.exports.convertir = convertir;
module.exports.combinar = combinar;
module.exports.texto = texto;
