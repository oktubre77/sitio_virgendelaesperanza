// Moderación de la bolsa de trabajo. Usa la misma clave que los comentarios
// de la cadena (CADENA_CLAVE), enviada como "Authorization: Bearer <clave>".
//
// GET  /api/bolsa-moderar?estado=pend|ok   → inscripciones en espera o publicadas (datos completos).
// POST /api/bolsa-moderar { id, accion }   → aprobar | rechazar | quitar | renovar
//                                            | ref-si | ref-no | com-si | com-no

const { configuracion, redis, varios, aObjeto, claveIp, dentroDelLimite } = require('./_redis');
const { claveConfigurada, claveCorrecta } = require('./moderar');
const { nombrePublico } = require('./bolsa');

const ID = /^[a-f0-9]{12}$/;
const INTENTOS_FALLIDOS_POR_HORA = 10;
const VIGENCIA_MS = 90 * 24 * 3600 * 1000; // 3 meses

function completo(id, h) {
  return {
    id,
    codigo: h.codigo || '',
    nombrePublico: nombrePublico(h),
    nombre: h.nombre || '',
    apellido: h.apellido || '',
    mail: h.mail || '',
    oficio: h.oficio || '',
    zona: h.zona || '',
    disponibilidad: h.disponibilidad || '',
    experiencia: h.experiencia || '',
    referencia: h.referencia || '',
    insRef: h.insRef === '1',
    insCom: h.insCom === '1',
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
      const ids = estado === 'ok'
        ? await redis(db, 'ZREVRANGE', 'bt:ok', 0, 299)
        : await redis(db, 'ZRANGE', 'bt:pend', 0, 299);
      const hashes = ids.length ? (await varios(db, ids.map(id => ['HGETALL', 'bt:p:' + id]))).map(aObjeto) : [];
      // Lo que ya se borró solo (vencido) se saca de la lista.
      const borrados = ids.filter((id, i) => !hashes[i].mail);
      if (borrados.length) await redis(db, 'ZREM', estado === 'ok' ? 'bt:ok' : 'bt:pend', ...borrados);
      const pendientes = await redis(db, 'ZCARD', 'bt:pend');
      return res.status(200).json({
        estado, pendientes,
        perfiles: ids.map((id, i) => completo(id, hashes[i])).filter(p => p.mail),
      });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'metodo' });
    }

    const b = typeof req.body === 'object' && req.body ? req.body : {};
    const id = String(b.id || '');
    if (!ID.test(id)) return res.status(400).json({ error: 'id' });
    const k = 'bt:p:' + id;
    const ahora = Date.now();

    switch (b.accion) {
      case 'aprobar': {
        if ((await redis(db, 'ZSCORE', 'bt:pend', id)) === null) return res.status(404).json({ error: 'no-esta' });
        if ((await redis(db, 'EXISTS', k)) !== 1) {
          await redis(db, 'ZREM', 'bt:pend', id);
          return res.status(404).json({ error: 'no-esta' });
        }
        const n = await redis(db, 'INCR', 'bt:n');
        await varios(db, [
          ['HSET', k, 'codigo', 'BT-' + String(n).padStart(3, '0'), 'hasta', ahora + VIGENCIA_MS],
          // Al vencer, los datos se borran solos de la base.
          ['PEXPIREAT', k, ahora + VIGENCIA_MS],
          ['ZREM', 'bt:pend', id],
          ['ZADD', 'bt:ok', ahora, id],
        ], true);
        break;
      }
      case 'rechazar':
        await varios(db, [['ZREM', 'bt:pend', id], ['DEL', k]], true);
        break;
      case 'quitar':
        await varios(db, [['ZREM', 'bt:ok', id], ['DEL', k]], true);
        break;
      case 'renovar':
        if ((await redis(db, 'ZSCORE', 'bt:ok', id)) === null || (await redis(db, 'EXISTS', k)) !== 1) {
          return res.status(404).json({ error: 'no-esta' });
        }
        await varios(db, [['HSET', k, 'hasta', ahora + VIGENCIA_MS], ['PEXPIREAT', k, ahora + VIGENCIA_MS]], true);
        break;
      case 'ref-si': case 'ref-no': case 'com-si': case 'com-no': {
        if ((await redis(db, 'EXISTS', k)) !== 1) return res.status(404).json({ error: 'no-esta' });
        const campo = b.accion.startsWith('ref') ? 'insRef' : 'insCom';
        await redis(db, 'HSET', k, campo, b.accion.endsWith('si') ? '1' : '0');
        break;
      }
      default:
        return res.status(400).json({ error: 'accion' });
    }
    return res.status(200).json({ ok: true });
  } catch (err) {
    console.error('bolsa-moderar:', err.message);
    return res.status(502).json({ error: 'base' });
  }
};
