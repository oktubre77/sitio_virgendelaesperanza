// Cartelera de ofertas de trabajo de Hurlingham y alrededores.
//
// GET  /api/ofertas   → ofertas vigentes, para /bolsa-de-trabajo/ofertas/:
//                       - locales: las que cargan comercios y vecinos con el
//                         formulario de la página, después de que alguien de
//                         Peregrinos de la Esperanza las aprueba;
//                       - externas: las que junta una vez por día
//                         api/ofertas-actualizar.js desde la API de Jooble.
// POST /api/ofertas   → oferta nueva de un comercio o vecino, en espera de revisión.
//
// Nada local se publica sin aprobación (ver api/ofertas-moderar.js). Todo vence
// solo: una oferta sin revisar se borra a los 15 días; una publicada, a los 30.
// Las externas se reemplazan cada día y, si la actualización deja de andar,
// desaparecen solas a los 4 días (ver api/ofertas-actualizar.js).

const crypto = require('crypto');
const { configuracion, redis, varios, aObjeto, claveIp, dentroDelLimite } = require('./_redis');

const ZONAS = ['Hurlingham', 'Villa Tesei', 'William C. Morris', 'Otra zona cercana'];
const MAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]{2,}$/;
const MAX_PENDIENTES = 200;
const LIMITE_POR_HORA = 3;
const MOSTRAR = 200;
const VIDA_PENDIENTE_S = 15 * 24 * 3600;
const VIGENCIA_MS = 30 * 24 * 3600 * 1000;

function limpiar(s, max) {
  return String(s || '')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}
const linea = (s, max) => limpiar(s, max).replace(/\s+/g, ' ');

// Valida una oferta. Devuelve { datos } o { error: 'campo' }.
function validar(b) {
  const d = {
    puesto: linea(b.puesto, 80),
    quien: linea(b.quien, 80),
    zona: linea(b.zona, 40),
    tarea: limpiar(b.tarea, 600),
    horario: linea(b.horario, 120),
    pago: linea(b.pago, 120),
    mail: linea(b.mail, 100).toLowerCase(),
  };
  if (d.puesto.length < 3) return { error: 'puesto' };
  if (d.quien.length < 2) return { error: 'quien' };
  if (!ZONAS.includes(d.zona)) return { error: 'zona' };
  if (d.tarea.length < 20) return { error: 'tarea' };
  if (d.horario.length < 3) return { error: 'horario' };
  if (d.pago.length < 2) return { error: 'pago' };
  if (!MAIL.test(d.mail)) return { error: 'mail' };
  if (b.condiciones !== true) return { error: 'condiciones' };
  return { datos: d };
}

function publica(h) {
  return {
    codigo: h.codigo || '',
    puesto: h.puesto || '',
    quien: h.quien || '',
    zona: h.zona || '',
    tarea: h.tarea || '',
    horario: h.horario || '',
    pago: h.pago || '',
    mail: h.mail || '',
    desde: Number(h.desde) || 0,
    hasta: Number(h.hasta) || 0,
  };
}

async function locales(db) {
  const ids = await redis(db, 'ZREVRANGE', 'of:ok', 0, MOSTRAR - 1);
  if (!ids.length) return [];
  const hashes = (await varios(db, ids.map(id => ['HGETALL', 'of:o:' + id]))).map(aObjeto);
  // Las vencidas ya se borraron solas de la base: se limpia la lista.
  const borradas = ids.filter((id, i) => !hashes[i].codigo);
  if (borradas.length) await redis(db, 'ZREM', 'of:ok', ...borradas);
  const ahora = Date.now();
  return hashes
    .filter(h => h.codigo && h.mail && !(Number(h.hasta) && Number(h.hasta) < ahora))
    .map(publica);
}

async function externas(db) {
  const crudo = await redis(db, 'GET', 'of:ext');
  if (!crudo) return { actualizado: '', origen: '', ofertas: [] };
  try {
    const d = JSON.parse(crudo);
    return { actualizado: d.actualizado || '', origen: d.origen || '', ofertas: Array.isArray(d.ofertas) ? d.ofertas : [] };
  } catch (e) {
    return { actualizado: '', origen: '', ofertas: [] };
  }
}

module.exports = async function handler(req, res) {
  const db = configuracion();
  if (!db) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({ error: 'sin-base' });
  }

  try {
    if (req.method === 'GET') {
      // Cambia poco: la CDN la guarda 5 minutos y así la base recibe pocas visitas.
      res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=600');
      const [loc, ext] = await Promise.all([locales(db), externas(db)]);
      return res.status(200).json({ locales: loc, externas: ext.ofertas, actualizado: ext.actualizado, origen: ext.origen });
    }
    res.setHeader('Cache-Control', 'no-store');
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'metodo' });
    }

    const b = typeof req.body === 'object' && req.body ? req.body : {};
    // Campo trampa: las personas no lo ven; los robots suelen llenarlo.
    if (b.web) return res.status(201).json({ ok: true });

    const v = validar(b);
    if (v.error) return res.status(400).json({ error: 'campo', campo: v.error });

    if (!(await dentroDelLimite(db, claveIp(req, 'of:rl:'), LIMITE_POR_HORA))) {
      return res.status(429).json({ error: 'limite' });
    }
    if ((await redis(db, 'ZCARD', 'of:pend')) >= MAX_PENDIENTES) {
      return res.status(503).json({ error: 'cola-llena' });
    }

    const id = crypto.randomBytes(6).toString('hex');
    const ahora = Date.now();
    await varios(db, [
      ['HSET', 'of:o:' + id, ...Object.entries(v.datos).flat(), 'fecha', new Date(ahora).toISOString()],
      ['EXPIRE', 'of:o:' + id, VIDA_PENDIENTE_S],
      ['ZADD', 'of:pend', ahora, id],
    ], true);
    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error('ofertas:', err.message);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'base' });
  }
};

module.exports.validar = validar;
module.exports.publica = publica;
module.exports.ZONAS = ZONAS;
module.exports.VIGENCIA_MS = VIGENCIA_MS;
