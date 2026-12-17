// Franja discreta de donacion arriba del contenido (no es un modal).
// Lee la campaña de js/campania-donaciones.js: si no esta activa o ya paso la
// fecha "hasta", no muestra nada. Quien la cierra no la vuelve a ver en el dia.
(function () {
    var c = window.CAMPANIA_DONACIONES;
    if (!c || !c.activa || !c.titulo) return;

    var hoy = new Date(); hoy.setHours(0, 0, 0, 0);
    if (c.hasta && new Date(c.hasta + 'T00:00:00') < hoy) return;

    var hoyISO = hoy.getFullYear() + '-' + String(hoy.getMonth() + 1).padStart(2, '0') + '-' + String(hoy.getDate()).padStart(2, '0');
    var CLAVE = 'franja-donacion-cerrada';
    try { if (localStorage.getItem(CLAVE) === c.titulo + '|' + hoyISO) return; } catch (e) {}

    var estilos = document.createElement('style');
    estilos.textContent =
        '.fd{background:#F7F1E3;border-bottom:1px solid #e8dcc0;color:#14284B;font-family:"DM Sans",system-ui,sans-serif}' +
        '.fd-in{max-width:72rem;margin:0 auto;padding:.6rem 1rem;display:flex;align-items:center;gap:.75rem}' +
        '.fd-ico{flex:none;width:2rem;height:2rem;border-radius:999px;background:#14284B;color:#F7F1E3;display:flex;align-items:center;justify-content:center;font-size:1rem}' +
        '.fd-txt{flex:1;min-width:0;font-size:.9rem;line-height:1.3}' +
        '.fd-txt b{font-weight:700}' +
        '.fd-mas{color:#14284B;text-decoration:underline;text-underline-offset:2px;margin-left:.25rem;white-space:nowrap}' +
        '.fd-btn{flex:none;background:#B8862B;color:#fff;font-weight:700;font-size:.9rem;padding:.5rem 1rem;border-radius:999px;text-decoration:none;white-space:nowrap}' +
        '.fd-btn:hover{background:#9c7123}' +
        '.fd-x{flex:none;background:none;border:0;color:#14284B;opacity:.6;font-size:1.25rem;line-height:1;width:2rem;height:2rem;cursor:pointer;border-radius:999px}' +
        '.fd-x:hover{opacity:1;background:rgba(20,40,75,.08)}' +
        '.fd-largo{display:none}' +
        '@media (min-width:768px){.fd-largo{display:inline}.fd-corto{display:none}}';
    document.head.appendChild(estilos);

    var franja = document.createElement('aside');
    franja.className = 'fd';
    franja.setAttribute('aria-label', 'Campaña de donación');
    franja.innerHTML =
        '<div class="fd-in">' +
            '<span class="fd-ico" aria-hidden="true">★</span>' +
            '<p class="fd-txt">' +
                '<span class="fd-corto"></span>' +
                '<span class="fd-largo"><b></b> — </span>' +
                '<a class="fd-mas" href="/#donaciones">Ver más</a>' +
            '</p>' +
            '<a class="fd-btn" target="_blank" rel="noopener">Donar</a>' +
            '<button type="button" class="fd-x" aria-label="Cerrar aviso">×</button>' +
        '</div>';
    var textos = c.franja || {};
    franja.querySelector('.fd-btn').href = c.link || 'https://link.mercadopago.com.ar/caritascalle';
    franja.querySelector('.fd-corto').textContent = textos.corto || c.titulo;
    franja.querySelector('.fd-largo b').textContent = c.titulo;
    franja.querySelector('.fd-largo').appendChild(document.createTextNode(textos.largo || 'Cualquier monto suma.'));
    franja.querySelector('.fd-x').addEventListener('click', function () {
        franja.remove();
        try { localStorage.setItem(CLAVE, c.titulo + '|' + hoyISO); } catch (e) {}
    });

    // Va justo debajo del encabezado (que queda fijo arriba al bajar).
    var header = document.getElementById('header');
    if (header && header.parentNode) header.parentNode.insertBefore(franja, header.nextSibling);
    else document.body.insertBefore(franja, document.body.firstChild);
})();
