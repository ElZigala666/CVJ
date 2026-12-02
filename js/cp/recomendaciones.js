// Recomendaciones de películas y series (CP): la fuente 'cp' de js/recomendar.js.
import { aviso } from '../ui.js';
import { registrarFuente } from '../recomendar.js';
import * as cvj from '../datos.js';
import * as datos from './datos.js';
import { poster, rutaMedio, visto } from './ui.js';
import { marcar, mostrarLetras } from './marcar.js';
import './tmdb.js'; // registra cómo asegurar el medio antes de guardar

registrarFuente('cp', {
  lista: () => datos.recomendaciones(),
  cosa: (r) => r.medio_id,
  titulo: (id) => datos.medio(id)?.titulo,
  imagen: (id, ancho) => poster(datos.medio(id), { ancho, clase: 'rec-portada', franja: true }),
  ruta: (id) => rutaMedio(datos.medio(id)),
  usuario: (id) => datos.usuario(id),
  personas: () => (cvj.estado.usuarios ?? []).filter((u) => u.activo !== false), // también sin CP: le llega un aviso en CVJ
  marca: (u) => (u?.cp_activo ? '' : 'Sin CP'),
  hecha: (uid, id) => { const v = datos.miValoracion(uid, id); return visto(v) ? v : null; },
  crear: (filas) => datos.recomendar(filas.map(({ cosa, ...f }) => ({ ...f, medio_id: cosa })), aviso),
  async responder(r, respuesta) {
    const ok = await datos.responderRecomendacion(r.id, respuesta, aviso);
    // "La veré": a Quiero ver (si no está ya en alguna lista).
    if (ok && respuesta === 'si' && !datos.miValoracion(r.para, r.medio_id)?.estado) return datos.guardarValoracion(r.para, r.medio_id, { estado: 'quiero' }, aviso);
    return ok;
  },
  yaVi: 'Ya la vi',
  // Vista (con su Deshacer) y, si se quiere, la letra.
  marcarYa(r, boton) {
    const sitio = boton.getBoundingClientRect();
    if (visto(datos.miValoracion(r.para, r.medio_id))) return;
    marcar(r.medio_id, 'vista');
    mostrarLetras(sitio, r.medio_id);
  },
  aceptar: 'La veré',
  alAceptar: 'En tu lista Quiero ver',
  aceptada: 'Dijiste que la verías',
  yaHecha: 'Ya la ha visto',
  hizo: 'ya la ha visto',
  verbo: 'la recomienda',
});
