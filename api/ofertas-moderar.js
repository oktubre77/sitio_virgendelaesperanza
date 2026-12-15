// Moderación de las ofertas que cargan comercios y vecinos. Usa la misma clave
// que la bolsa y la cadena (CADENA_CLAVE), enviada como "Authorization: Bearer <clave>".
//
// GET  /api/ofertas-moderar?estado=pend|ok   → ofertas en espera o publicadas.
// POST /api/ofertas-moderar { id, accion }   → aprobar | rechazar | quitar | renovar

const { configuracion, redis, varios, aObjeto, claveIp, dentroDelLimite } = require('./_redis');
const { claveConfigurada, claveCorrecta } = require('./moderar');
const { VIGENCIA_MS } = require('./ofertas');

const ID = /^[a-f0-9]{12}$/;
const INTENTOS_FALLIDOS_POR_HORA = 10;

function completa(id, h) {
  return {
    id,
    codigo: h.codigo || '',
    puesto: h.puesto || '',
    quien: h.quien || '',
    zona: h.zona || '',
    tarea: h.tarea || '',
    horario: h.horario || '',
    pago: h.pago || '',
    mail: h.mail || '',
    fecha: h.fecha || '',
    hasta: Number(h.hasta) || 0,
  };
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const db = configuracion();
  if (!db) return res.status(503).json({ error: 'sin-base' });
  if (!claveConfigurada()) return res.status(503).json({ error: 'sin-clave' });

  try {
    const claveFallos = claveIp(req, 'cf:rlm:');
    const fallos = Number(await redis(db, 'GET', claveFallos)) || 0;
    if (fallos >= INTENTOS_FALLIDOS_POR_HORA) return res.status(429).json({ error: 'limite' });
    if (!claveCorrecta(req)) {
      await dentroDelLimite(db, claveFallos, INTENTOS_FALLIDOS_POR_HORA);
      return res.status(401).json({ error: 'clave' });
    }

    if (req.method === 'GET') {
      const estado = req.query.estado === 'ok' ? 'ok' : 'pend';
      const lista = estado === 'ok' ? 'of:ok' : 'of:pend';
      const ids = estado === 'ok'
        ? await redis(db, 'ZREVRANGE', lista, 0, 199)
        : await redis(db, 'ZRANGE', lista, 0, 199);
      const hashes = ids.length ? (await varios(db, ids.map(id => ['HGETALL', 'of:o:' + id]))).map(aObjeto) : [];
      const borradas = ids.filter((id, i) => !hashes[i].mail);
      if (borradas.length) await redis(db, 'ZREM', lista, ...borradas);
      const pendientes = await redis(db, 'ZCARD', 'of:pend');
      return res.status(200).json({
        estado, pendientes,
        ofertas: ids.map((id, i) => completa(id, hashes[i])).filter(o => o.mail),
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'metodo' });
    }

    const b = typeof req.body === 'object' && req.body ? req.body : {};
    const id = String(b.id || '');
    if (!ID.test(id)) return res.status(400).json({ error: 'id' });
    const k = 'of:o:' + id;
    const ahora = Date.now();

    switch (b.accion) {
      case 'aprobar': {
        if ((await redis(db, 'ZSCORE', 'of:pend', id)) === null) return res.status(404).json({ error: 'no-esta' });
        if ((await redis(db, 'EXISTS', k)) !== 1) {
          await redis(db, 'ZREM', 'of:pend', id);
          return res.status(404).json({ error: 'no-esta' });
        }
        const n = await redis(db, 'INCR', 'of:n');
        await varios(db, [
          ['HSET', k, 'codigo', 'OF-' + String(n).padStart(3, '0'), 'desde', ahora, 'hasta', ahora + VIGENCIA_MS],
          // Al vencer, la oferta se borra sola de la base.
          ['PEXPIREAT', k, ahora + VIGENCIA_MS],
          ['ZREM', 'of:pend', id],
          ['ZADD', 'of:ok', ahora, id],
        ], true);
        break;
      }
      case 'rechazar':
        await varios(db, [['ZREM', 'of:pend', id], ['DEL', k]], true);
        break;
      case 'quitar':
        await varios(db, [['ZREM', 'of:ok', id], ['DEL', k]], true);
        break;
      case 'renovar':
        if ((await redis(db, 'ZSCORE', 'of:ok', id)) === null || (await redis(db, 'EXISTS', k)) !== 1) {
          return res.status(404).json({ error: 'no-esta' });
        }
        await varios(db, [['HSET', k, 'hasta', ahora + VIGENCIA_MS], ['PEXPIREAT', k, ahora + VIGENCIA_MS]], true);
        break;
      default:
        return res.status(400).json({ error: 'accion' });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('ofertas-moderar:', err.message);
    return res.status(502).json({ error: 'base' });
  }
};
