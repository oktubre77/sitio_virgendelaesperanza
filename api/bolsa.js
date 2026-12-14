// Bolsa de trabajo comunitaria.
//
// GET  /api/bolsa   → perfiles aprobados y vigentes, para la página.
// POST /api/bolsa   → inscripción nueva, en espera de revisión.
//
// Nada se publica sin aprobación (ver api/bolsa-moderar.js).
// Lo público es: nombre de pila + inicial del apellido, oficio, zona,
// disponibilidad, experiencia, mail e insignias. El apellido completo y la
// referencia quedan solo para quien modera. No se pide teléfono.
//
// Los datos se borran solos: una inscripción sin revisar, a los 30 días; un
// perfil publicado, cuando vence (3 meses, se puede renovar). Rechazar o
// quitar lo borra en el momento.

const crypto = require('crypto');
const { configuracion, redis, varios, aObjeto, claveIp, dentroDelLimite } = require('./_redis');

const OFICIOS = [
  'Limpieza', 'Cuidado de personas mayores', 'Cuidado de niños', 'Albañilería y construcción',
  'Pintura', 'Electricidad', 'Plomería y gas', 'Jardinería', 'Cocina', 'Costura',
  'Changas y mudanzas', 'Mecánica', 'Peluquería', 'Administración y oficina', 'Otro',
];
const ZONAS = ['Hurlingham', 'Villa Tesei', 'William C. Morris', 'Otra zona cercana'];
const MAIL = /^[^\s@<>"(),;:]+@[^\s@<>"(),;:]+\.[^\s@<>"(),;:]{2,}$/;
const MAX_PENDIENTES = 300;
const LIMITE_POR_HORA = 3;
const MOSTRAR = 300;
// Una inscripción que nadie revisa se borra sola a los 30 días.
const VIDA_PENDIENTE_S = 30 * 24 * 3600;

function limpiar(s, max) {
  return String(s || '')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, max);
}
const linea = (s, max) => limpiar(s, max).replace(/\s+/g, ' ');

// Valida una inscripción. Devuelve { datos } o { error: 'campo' }.
function validar(b) {
  const d = {
    nombre: linea(b.nombre, 40),
    apellido: linea(b.apellido, 40),
    mail: linea(b.mail, 100).toLowerCase(),
    oficio: linea(b.oficio, 40),
    otroOficio: linea(b.otroOficio, 40),
    zona: linea(b.zona, 40),
    disponibilidad: linea(b.disponibilidad, 120),
    experiencia: limpiar(b.experiencia, 400),
    referencia: limpiar(b.referencia, 200),
  };
  if (d.nombre.length < 2) return { error: 'nombre' };
  if (d.apellido.length < 2) return { error: 'apellido' };
  if (!MAIL.test(d.mail)) return { error: 'mail' };
  if (!OFICIOS.includes(d.oficio)) return { error: 'oficio' };
  if (d.oficio === 'Otro') {
    if (d.otroOficio.length < 3) return { error: 'otroOficio' };
    d.oficio = d.otroOficio.charAt(0).toUpperCase() + d.otroOficio.slice(1);
  }
  delete d.otroOficio;
  if (!ZONAS.includes(d.zona)) return { error: 'zona' };
  if (d.disponibilidad.length < 3) return { error: 'disponibilidad' };
  if (d.experiencia.length < 10) return { error: 'experiencia' };
  if (b.mayor !== true) return { error: 'mayor' };
  if (b.consentimiento !== true) return { error: 'consentimiento' };
  return { datos: d };
}

// Nombre de pila y la inicial del apellido: «Marta G.»
function nombrePublico(h) {
  const pila = String(h.nombre || '').split(' ')[0];
  const ini = String(h.apellido || '').trim().charAt(0).toUpperCase();
  return pila + (ini ? ' ' + ini + '.' : '');
}

function publico(h) {
  return {
    codigo: h.codigo || '',
    nombre: nombrePublico(h),
    oficio: h.oficio || '',
    zona: h.zona || '',
    disponibilidad: h.disponibilidad || '',
    experiencia: h.experiencia || '',
    mail: h.mail || '',
    referencia: h.insRef === '1' ? 'si' : '',
    comunidad: h.insCom === '1' ? 'si' : '',
  };
}

async function listarVigentes(db) {
  const ids = await redis(db, 'ZREVRANGE', 'bt:ok', 0, MOSTRAR - 1);
  if (!ids.length) return [];
  const hashes = (await varios(db, ids.map(id => ['HGETALL', 'bt:p:' + id]))).map(aObjeto);
  // Los perfiles vencidos ya se borraron solos de la base: se limpia la lista.
  const borrados = ids.filter((id, i) => !hashes[i].codigo);
  if (borrados.length) await redis(db, 'ZREM', 'bt:ok', ...borrados);
  const ahora = Date.now();
  return hashes
    .filter(h => h.codigo && h.mail && !(Number(h.hasta) && Number(h.hasta) < ahora))
    .map(publico);
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const db = configuracion();
  if (!db) return res.status(503).json({ error: 'sin-base' });

  try {
    if (req.method === 'GET') {
      return res.status(200).json({ perfiles: await listarVigentes(db) });
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).json({ error: 'metodo' });
    }

    const b = typeof req.body === 'object' && req.body ? req.body : {};
    // Campo trampa: las personas no lo ven; los robots suelen llenarlo.
    if (b.web) return res.status(201).json({ ok: true });

    const v = validar(b);
    if (v.error) return res.status(400).json({ error: 'campo', campo: v.error });

    if (!(await dentroDelLimite(db, claveIp(req, 'bt:rl:'), LIMITE_POR_HORA))) {
      return res.status(429).json({ error: 'limite' });
    }
    if ((await redis(db, 'ZCARD', 'bt:pend')) >= MAX_PENDIENTES) {
      return res.status(503).json({ error: 'cola-llena' });
    }

    const id = crypto.randomBytes(6).toString('hex');
    const ahora = Date.now();
    const campos = Object.entries(v.datos).flat();
    await varios(db, [
      ['HSET', 'bt:p:' + id, ...campos, 'fecha', new Date(ahora).toISOString()],
      ['EXPIRE', 'bt:p:' + id, VIDA_PENDIENTE_S],
      ['ZADD', 'bt:pend', ahora, id],
    ], true);
    return res.status(201).json({ ok: true });
  } catch (err) {
    console.error('bolsa:', err.message);
    return res.status(502).json({ error: 'base' });
  }
};

module.exports.VIDA_PENDIENTE_S = VIDA_PENDIENTE_S;
module.exports.validar = validar;
module.exports.publico = publico;
module.exports.nombrePublico = nombrePublico;
module.exports.OFICIOS = OFICIOS;
module.exports.ZONAS = ZONAS;
