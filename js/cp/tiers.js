// La tier list de CP con el componente de CVJ (js/vistas-perfil.js): vistas compacta y completa,
// orden manual (usuarios.cp_tiers_orden) con "Ordenar por…" y compartir como imagen. Películas
// y series juntas; la franja dorada marca las series. Lista: 'cp:{usuario}:{todo|pelicula|serie}'.
import { usuarioActual } from '../sesion.js';
import { aviso } from '../ui.js';
import { LETRAS, notaALetra, formatearNota } from '../notas.js';
import { registrarFuenteTiers, htmlTiersFuente } from '../vistas-perfil.js';
import * as datos from './datos.js';
import { urlPoster } from './tmdb.js';
import { esc, rutaMedio, colorBloque } from './ui.js';

const partir = (lista) => { const [, uid, filtro = 'todo'] = String(lista).split(':'); return { uid, filtro }; };
const UNIDAD = { todo: ['título', 'títulos'], pelicula: ['película', 'películas'], serie: ['serie', 'series'] };

function datosCp(lista) {
  const { uid, filtro } = partir(lista);
  const orden = datos.usuario(uid)?.cp_tiers_orden ?? {};
  const filas = Object.fromEntries(LETRAS.map((l) => [l, []]));
  let total = 0;
  const vs = datos.valoracionesDeUsuario(uid).filter((v) => v.nota != null && v.estado !== 'quiero');
  vs.forEach((v, i) => {
    const m = datos.medio(v.medio_id);
    if (!m || (filtro !== 'todo' && m.tipo !== filtro)) return;
    const l = notaALetra(v.nota);
    filas[l].push({
      clave: m.id, juego: { nombre: m.titulo, anio: m.anio }, esColeccion: false, medio: m, v, i,
      nota: Number(v.nota), horas: null, imagen: urlPoster(m.poster, 342), franja: m.tipo === 'serie',
    });
    total++;
  });
  const pos = (x) => (Number.isFinite(orden[x.clave]) ? orden[x.clave] : Infinity);
  for (const l of LETRAS) filas[l].sort((a, b) => pos(a) - pos(b) || b.nota - a.nota || a.i - b.i);
  return { total, solos: 0, filas };
}

function item(x, { prioridad, orden, ancho }) {
  const m = x.medio;
  const url = urlPoster(m.poster, ancho);
  return `
    <a class="tier-item cp-tier-item"${orden ? ` data-orden="${esc(x.clave)}"` : ''} href="${rutaMedio(m)}" aria-label="${esc(m.titulo)}${m.tipo === 'serie' ? ' (serie)' : ''}, ${formatearNota(x.nota)}" draggable="false">
      <div class="portada portada-tier" style="--bloque:${colorBloque(m.id)}">
        ${url ? `<img src="${esc(url)}" alt="" loading="${prioridad ? 'eager' : 'lazy'}" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : `<span class="portada-titulo portada-titulo-arriba">${esc(m.titulo)}</span>`}
        ${m.tipo === 'serie' ? '<i class="cp-franja" aria-hidden="true"></i>' : ''}
      </div>
      <span class="tier-nota">${formatearNota(x.nota)}</span>
    </a>`;
}

registrarFuenteTiers('cp', {
  datos: datosCp,
  esMia: (lista) => partir(lista).uid === usuarioActual()?.id,
  item,
  sub: null,
  vacio: 'Todavía no hay notas para la tier list.',
  vacioRango: '—',
  unidad: ['título', 'títulos'],
  guardarOrden(porRango) {
    const yo = usuarioActual();
    if (!yo) return;
    const orden = { ...(datos.usuario(yo.id)?.cp_tiers_orden ?? {}) };
    for (const claves of Object.values(porRango)) claves.forEach((k, i) => { orden[k] = i; });
    datos.guardarOrden(yo.id, orden, aviso);
  },
  criterios: [
    ['nota', 'Nota', 'De más a menos'],
    ['nombre', 'Título', 'De la A a la Z'],
    ['salida', 'Año de estreno', 'Del más antiguo al más nuevo'],
    ['jugado', 'Cuándo la vi', 'Lo más reciente primero'],
  ],
  cuando: (x) => new Date(x.v?.estado_en || x.v?.creado_en || 0).getTime(),
  autor: (lista) => datos.usuario(partir(lista).uid),
  titulo(lista) {
    const { uid, filtro } = partir(lista);
    const n = datos.usuario(uid)?.nombre ?? '';
    return `${filtro === 'serie' ? 'Series' : filtro === 'pelicula' ? 'Películas' : 'Pelis y series'} de ${n}`;
  },
  repintar: () => datos.repintar(),
});

/** La tier list de CP de alguien (con su filtro). */
export const htmlTiersCp = (uid, filtro = 'todo') => htmlTiersFuente(`cp:${uid}:${filtro}`);
export const unidadDe = (filtro) => UNIDAD[filtro] ?? UNIDAD.todo;
