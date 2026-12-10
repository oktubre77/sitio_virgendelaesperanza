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

export const config = {
  matcher: '/',
};

const SITIO = 'https://www.peregrinosdelaesperanza.org';

const ROBOTS = /whatsapp|facebookexternalhit|facebookcatalog|meta-externalagent|facebot|twitterbot|telegrambot|slackbot|discordbot|linkedinbot|skypeuripreview|pinterest|embedly|redditbot|applebot|iframely|vkshare|viber/i;

type Temporada = { titulo: string; descripcion: string; imagen: string; alt: string };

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
  return html;
}

function temporadaDe(hoy: string): Temporada | null {
  const t = TEMPORADAS.find(x => hoy >= x.desde && hoy <= x.hasta);
  return t ? t.datos : null;
}

export default async function middleware(request: Request): Promise<Response | undefined> {
  // Sin return: Vercel sigue y sirve el index.html estático de siempre.
  if (!ROBOTS.test(request.headers.get('user-agent') || '')) return;

  const temporada = temporadaDe(hoyEnArgentina());
  if (!temporada) return;

  try {
    // /index.html no pasa por esta función (el matcher es solo '/'), así que no hay bucle.
    const res = await fetch(new URL('/index.html', request.url));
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
