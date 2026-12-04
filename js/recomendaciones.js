// Recomendaciones de juegos (CVJ): la fuente 'cvj' de js/recomendar.js.
import * as datos from './datos.js';
import { aviso, portada } from './ui.js';
import { registrarFuente } from './recomendar.js';
import { abrirValorar } from './hoja-valorar.js';

const canon = (id) => datos.canonico(Number(id));

/** Mi valoración si ya lo ha jugado (la suya o la de su colección); si no, null. */
function jugado(uid, id) {
  const v = datos.miValoracion(uid, id);
  if (v && v.estado !== 'pendiente' && v.nota != null) return v;
  const c = datos.coleccionDeJuego(id);
  const vc = c && datos.miValoracionColeccion(uid, c.id);
  if (vc && vc.estado !== 'pendiente') return vc.nota != null || !v || v.estado === 'pendiente' ? vc : v;
  return v && v.estado !== 'pendiente' ? v : null;
}

registrarFuente('cvj', {
  lista: () => datos.estado.recomendaciones ?? [],
  cosa: (r) => canon(r.juego_id),
  titulo: (id) => datos.juegoConocido(id)?.nombre,
  imagen: (id, ancho) => portada(datos.juegoConocido(id), { clase: 'rec-portada', ancho }),
  ruta: (id) => `#juego/${canon(id)}`,
  usuario: (id) => datos.usuario(id),
  personas: () => datos.estado.usuarios.filter((u) => u.activo !== false),
  hecha: jugado,
  crear: (filas) => datos.recomendar(filas.map(({ cosa, ...f }) => ({ ...f, juego_id: canon(cosa) })), aviso),
  async responder(r, respuesta) {
    const ok = await datos.responderRecomendacion(r.id, respuesta, aviso);
    // "Lo jugaré": a pendientes (si no está ya en alguna lista).
    if (ok && respuesta === 'si' && !datos.miValoracion(r.para, canon(r.juego_id))) {
      return datos.guardarValoracion({ usuarioId: r.para, igdbId: canon(r.juego_id), estado: 'pendiente', nota: null, recomendado: null, plataforma: null, resena: null }, aviso);
    }
    return ok;
  },
  yaVi: 'Ya lo había jugado',
  yaAntes: 'ya lo había jugado',
  // La hoja de Valorar, por si quiere ponerle nota (no cuenta como acertada).
  marcarYa(r) { if (!jugado(r.para, canon(r.juego_id))) abrirValorar(canon(r.juego_id)); },
  aceptar: 'Lo jugaré',
  alAceptar: 'En tus pendientes',
  aceptada: 'Dijiste que lo jugarías',
  yaHecha: 'Ya lo ha jugado',
  hizo: 'ya lo ha jugado',
  verbo: 'recomienda este juego',
});
