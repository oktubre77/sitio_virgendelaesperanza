// Campaña de donaciones del momento: UN SOLO LUGAR para sus datos.
//
// La usan la seccion Donaciones del inicio (index.html) y la franja de aviso
// que se muestra arriba de la bolsa de trabajo y de las ofertas
// (js/franja-donacion.js).
//
// - Se muestra con activa: true y hasta el dia "hasta" INCLUSIVE; despues
//   desaparece sola de todas las paginas.
// - La barra de progreso del inicio aparece solo si meta > 0: actualizar
//   "recaudado" y "actualizado" a mano. Montos en pesos.
// - "franja" son los textos de la franja: "corto" para el celular y "largo"
//   para la computadora (va despues del titulo).
//
// Al cambiar de campaña, acordate tambien de CAMPANIA_HASTA en middleware.ts y
// de la vista previa (og:*) de donaciones/index.html.
window.CAMPANIA_DONACIONES = {
    activa: true,
    titulo: 'Navidad con la gente de la calle',
    descripcion: 'Juntamos para un encuentro con las personas en situación de calle, para festejar juntos la Navidad. Tu aporte nos ayuda a que no falte nada. Cualquier monto suma.',
    franja: {
        corto: 'Ayudanos a festejar la Navidad con la gente de la calle.',
        largo: 'Juntamos para un encuentro con las personas en situación de calle. Cualquier monto suma.'
    },
    link: 'https://link.mercadopago.com.ar/caritascalle',
    meta: 0,
    recaudado: 0,
    hasta: '2026-12-26',
    actualizado: ''   // texto libre, ej. '20 de diciembre'
};
