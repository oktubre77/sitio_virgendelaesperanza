// Vista previa de temporada al compartir el link del inicio.
//
// WhatsApp, Facebook, Telegram y compañía no ejecutan JavaScript: leen las
// etiquetas og:* del HTML tal como sale del servidor. Por eso el cambio por
// fecha no puede hacerse en la página; se hace acá, antes de servirla.
//
// Solo actúa cuando quien pide la página es el robot de una red social. Las
// personas reciben el index.html de siempre, sin pasar por esta función, así
// que el sitio no se pone más lento.
//
//   - Del 29/11 al 23/12: imagen y texto de Adviento.
//   - Del 24/12 al 06/01: imagen y texto de Navidad.
//   - Fuera de esas fechas no toca nada: vuelve la vista previa de siempre.
//
// Las imágenes de 1200x630 están en /og/. Tienen nombre propio por temporada
// para que WhatsApp no reutilice la imagen anterior que tenga guardada.
//
// /donaciones/ es el link para compartir la seccion Donaciones. Su HTML trae la
// vista previa de la campaña del momento; pasada la fecha de CAMPANIA_HASTA,
// esta funcion la cambia por una vista previa general de donaciones.
//
// /evangelio/?fecha=AAAA-MM-DD es el link que arma el boton Compartir de la
// pagina del Evangelio. Para ese link la vista previa dice el dia y la cita
// ("Evangelio del domingo 20 de diciembre · Lucas 1, 26-38") y la primera frase.
// Cada dia tiene su propio link, asi que WhatsApp no muestra la vista previa
// guardada de otro dia. Sin fecha (o si el feed no la trae) queda la vista
// previa general que ya trae evangelio/index.html.

export const config = {
  matcher: ['/', '/donaciones', '/donaciones/', '/evangelio', '/evangelio/'],
};

const SITIO = 'https://www.peregrinosdelaesperanza.org';

const ROBOTS = /whatsapp|facebookexternalhit|facebookcatalog|meta-externalagent|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|pinterest|embedly|redditbot|applebot|iframely|vkshare|viber/i;

type Temporada = { titulo: string; descripcion: string; imagen: string; alt: string; url?: string };

const TEMPORADAS: { desde: string; hasta: string; datos: Temporada }[] = [
  {
    desde: '2026-11-29',
    hasta: '2026-12-23',
    datos: {
      titulo: 'Tiempo de Adviento — Peregrinos de la Esperanza',
      descripcion: '«Preparen el camino del Señor» (Is 40,3). Pesebres vivientes el sábado 19 y misa de Nochebuena el jueves 24 a las 19 hs. Horarios de Navidad en las comunidades.',
      imagen: `${SITIO}/og/og-adviento-2026.jpg`,
      alt: 'Corona de Adviento con velas encendidas y el texto «Preparen el camino del Señor».',
    },
  },
  {
    desde: '2026-12-24',
    hasta: '2027-01-06',
    datos: {
      titulo: '¡Feliz Navidad! — Peregrinos de la Esperanza',
      descripcion: '«Hoy les ha nacido un Salvador» (Lc 2,11). Nochebuena jueves 24 a las 19 hs en Virgen de la Esperanza, Navidad viernes 25 a las 19 hs en Santa Clara. Horarios hasta Reyes.',
      imagen: `${SITIO}/og/og-navidad-2026.jpg`,
      alt: 'Estrella de Belén sobre el pesebre y el texto «¡Feliz Navidad!».',
    },
  },
];

// Ultimo dia (inclusive) de la campaña que muestra donaciones/index.html.
const CAMPANIA_HASTA = '2026-12-26';

const DONACIONES_GENERAL: Temporada = {
  titulo: 'Doná a Peregrinos de la Esperanza',
  descripcion: 'Con tu aporte llevamos viandas, abrigo y compañía a personas en situación de calle en Hurlingham. Doná por Mercado Pago: cualquier monto suma.',
  imagen: `${SITIO}/og-peregrinos.jpg`,
  alt: 'Logo de Peregrinos de la Esperanza, Jubileo 2025.',
};

function hoyEnArgentina(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' });
}

function escaparAtributo(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function aplicarTemporada(html: string, t: Temporada): string {
  const poner = (atributo: string, nombre: string, valor: string) => {
    const re = new RegExp(`(<meta\\s+${atributo}="${nombre}"\\s+content=")[^"]*(")`);
    html = html.replace(re, `$1${escaparAtributo(valor)}$2`);
  };
  poner('property', 'og:title', t.titulo);
  poner('property', 'og:description', t.descripcion);
  poner('property', 'og:image', t.imagen);
  poner('property', 'og:image:alt', t.alt);
  poner('name', 'twitter:title', t.titulo);
  poner('name', 'twitter:description', t.descripcion);
  poner('name', 'twitter:image', t.imagen);
  if (t.url) {
    poner('property', 'og:url', t.url);
    html = html.replace(/<title>[^<]*<\/title>/, `<title>${escaparAtributo(t.titulo)}</title>`);
  }
  return html;
}

function temporadaDe(hoy: string): Temporada | null {
  const t = TEMPORADAS.find(x => hoy >= x.desde && hoy <= x.hasta);
  return t ? t.datos : null;
}

// --- Evangelio del dia ---

const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// "2026-12-20" → "domingo 20 de diciembre". Se arma a mano para no depender
// de los datos de idioma del servidor.
function fechaLegible(iso: string): string {
  const [a, m, d] = iso.split('-').map(Number);
  const dia = new Date(Date.UTC(a, m - 1, d)).getUTCDay();
  return `${DIAS[dia]} ${d} de ${MESES[m - 1]}`;
}

// El feed trae las tildes como entidades (&aacute;, &ntilde;, &laquo;…).
const MARCAS: Record<string, string> = { acute: '\u0301', grave: '\u0300', tilde: '\u0303', uml: '\u0308', circ: '\u0302' };
const ENTIDADES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', iexcl: '¡', iquest: '¿', laquo: '«', raquo: '»',
  ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', hellip: '…', mdash: '—', ndash: '–', ccedil: 'ç',
};
function decodificar(s: string): string {
  return s
    .replace(/&([a-zA-Z])(acute|grave|tilde|uml|circ);/g, (_t, letra, marca) => (letra + MARCAS[marca]).normalize('NFC'))
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (todo, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : todo;
      }
      return ENTIDADES[e] ?? ENTIDADES[e.toLowerCase()] ?? todo;
    });
}

function parrafos(html: string): string[] {
  return String(html || '').split(/<\/p>/i)
    .map(p => decodificar(p.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

const CITA = /^(Mateo|Marcos|Lucas|Juan)\s+\d+\s*,\s*\d/i;

// Cita y primera frase del Evangelio del item (mismo criterio que la pagina).
function citaYFrase(html: string): { cita: string; frase: string } {
  const ps = parrafos(html);
  let i = ps.findIndex(p => /^lectura del santo evangelio/i.test(p));
  if (i < 0) i = ps.findIndex(p => CITA.test(p) && p.length < 60);
  if (i < 0) return { cita: '', frase: '' };
  const ev = ps.slice(i);
  const iCita = ev.slice(0, 2).findIndex(p => CITA.test(p) && p.length < 60);
  const cita = iCita >= 0 ? ev[iCita] : '';
  const texto = ev[(iCita >= 0 ? iCita : 0) + 1] || '';
  const m = /^(.{20,170}?[.!?;:])(\s|$)/.exec(texto);
  const frase = m ? m[1] : (texto.length > 150 ? texto.slice(0, 150).replace(/\s+\S*$/, '') + '…' : texto);
  return { cita, frase };
}

type ItemFeed = { link?: string; description?: string; content?: string };

async function vistaEvangelio(request: Request): Promise<Temporada | null> {
  const fecha = new URL(request.url).searchParams.get('fecha') || '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return null;
  // /api/rss ya tiene el feed en la CDN: no se le pide nada nuevo a Vatican News.
  const res = await fetch(new URL('/api/rss?feed=lectio', request.url));
  if (!res.ok) return null;
  const data = await res.json() as { items?: ItemFeed[] };
  const ruta = `/${fecha.replace(/-/g, '/')}.html`;
  const item = (data.items || []).find(i => (i.link || '').endsWith(ruta));
  if (!item) return null;
  const { cita, frase } = citaYFrase(item.description || item.content || '');
  return {
    titulo: `Evangelio del ${fechaLegible(fecha)}${cita ? ` · ${cita}` : ''}`,
    descripcion: `${frase ? `«${frase}» ` : ''}Leelo y escuchalo en Peregrinos de la Esperanza.`,
    imagen: `${SITIO}/og/og-evangelio.jpg`,
    alt: 'Biblia abierta iluminada y el texto «La Palabra de cada día. Para leer y escuchar».',
    url: `${SITIO}/evangelio/?fecha=${fecha}`,
  };
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  // Sin return: Vercel sigue y sirve el index.html estático de siempre.
  if (!ROBOTS.test(request.headers.get('user-agent') || '')) return;

  if (new URL(request.url).pathname.startsWith('/evangelio')) {
    try {
      const vista = await vistaEvangelio(request);
      if (!vista) return;
      // /evangelio/index.html no pasa por esta funcion (el matcher no lo incluye).
      const res = await fetch(new URL('/evangelio/index.html', request.url));
      if (!res.ok) return;
      return new Response(aplicarTemporada(await res.text(), vista), {
        status: 200,
        headers: {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'public, max-age=0, s-maxage=3600',
        },
      });
    } catch {
      return;
    }
  }

  const esDonaciones = new URL(request.url).pathname.startsWith('/donaciones');
  const hoy = hoyEnArgentina();
  const temporada = esDonaciones
    ? (hoy > CAMPANIA_HASTA ? DONACIONES_GENERAL : null)
    : temporadaDe(hoy);
  if (!temporada) return;

  try {
    // Los .../index.html no pasan por esta funcion (el matcher no los incluye), asi que no hay bucle.
    const archivo = esDonaciones ? '/donaciones/index.html' : '/index.html';
    const res = await fetch(new URL(archivo, request.url));
    if (!res.ok) return;
    const html = aplicarTemporada(await res.text(), temporada);
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=0, s-maxage=3600',
      },
    });
  } catch {
    // Ante cualquier problema, la vista previa de siempre.
    return;
  }
}
