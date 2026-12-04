// Biblioteca de CP (pestaña de Mi sala y de la sala de otro): todo lo marcado, tenga nota o no.
// Vistas · Viendo · Quiero ver · La dejé · Favoritas, con filtro película o serie, buscador y
// orden (fecha, nota, título, año). Las vistas sin nota llevan una marca discreta "Sin nota".
// "Para revisitar": lo visto hace mucho (no está en Vistas). En la mía, filtros "Sin nota" y
// "Sin reseña" con acceso a la valoración rápida (abrirColocar de tiers.js) con esa lista.
// En la sala de otro, cada póster con los botones de marcar de un toque.
import { usuarioActual } from '../sesion.js';
import { pintarHtml, chipLetra } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import { icono } from '../icons.js';
import * as datos from './datos.js';
import { esc, poster, rutaMedio } from './ui.js';
import { marcas } from './marcar.js';
import { MATICES, textoMatiz } from './matiz.js';
import { abrirColocar } from './tiers.js';
import { titulosDe } from './titulos.js';

const ESTADOS = [
  ['vista', 'Vistas', (v) => v.estado === 'vista' && v.matiz !== 'hace'],
  ['viendo', 'Viendo', (v) => v.estado === 'viendo'],
  ['quiero', 'Quiero ver', (v) => v.estado === 'quiero'],
  ['dejada', 'La dejé', (v) => v.estado === 'dejada'],
  ['favoritas', 'Favoritas', (v) => v.favorita],
  ['revisitar', 'Para revisitar', (v) => v.estado === 'vista' && v.matiz === 'hace'],
];
// Lo que falta por completar (solo en la mía): sin nota (nunca lo visto hace mucho) o sin reseña.
const FALTA = {
  nota: (v) => v.nota == null && v.matiz !== 'hace' && ['vista', 'viendo', 'dejada'].includes(v.estado),
  resena: (v) => !v.resena && v.estado !== 'quiero',
};
// Cómo las vi (solo en Vistas): todas o uno de los matices.
const COMO = [['todas', 'Todas'], ...MATICES.filter((x) => x.id !== 'hace').map((x) => [x.id ?? 'entera', x.id ? x.texto : 'Enteras'])];
const ORDENES = [['fecha', 'Recientes'], ['nota', 'Nota'], ['titulo', 'Título'], ['anio', 'Año']];
const PASO = 60;
const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

// Lo elegido se recuerda mientras la app está abierta (por sala).
const recordado = new Map();

/** inicial: con qué filtro se abre ('favoritas', la pestaña Favoritas de la barra); se recuerda aparte. */
export function montarBiblioteca(cont, uid, inicial = null) {
  const yo = usuarioActual()?.id;
  const esMia = uid === yo;
  const clave = `${uid}:${inicial ?? ''}`;
  const s = recordado.get(clave) ?? { estado: inicial ?? 'vista', tipo: 'todo', texto: '', orden: 'fecha', cuantas: PASO };
  recordado.set(clave, s);

  let buscando = !!s.texto;
  let ultimaLista = [];
  const pintar = () => {
    const todas = datos.valoracionesDeUsuario(uid).map((v) => ({ v, m: datos.medio(v.medio_id) })).filter((x) => x.m);
    const cuenta = Object.fromEntries(ESTADOS.map(([id, , f]) => [id, todas.filter((x) => f(x.v)).length]));
    const filtro = ESTADOS.find((e) => e[0] === s.estado)?.[2] ?? ESTADOS[0][2];
    const q = normal(s.texto).trim();
    const nComo = Object.fromEntries(COMO.map(([id]) => [id, todas.filter((x) => filtro === ESTADOS[0][2] && filtro(x.v) && (id === 'todas' || (x.v.matiz ?? 'entera') === id)).length]));
    const como = s.estado === 'vista' ? s.como ?? 'todas' : 'todas';
    const conFalta = esMia && s.estado !== 'quiero';
    const falta = conFalta ? FALTA[s.falta] : null;
    const nFalta = conFalta ? Object.fromEntries(Object.entries(FALTA).map(([k, f]) => [k, todas.filter((x) => filtro(x.v) && f(x.v)).length])) : {};
    let lista = todas.filter((x) => filtro(x.v) && (!falta || falta(x.v)) && (como === 'todas' || (x.v.matiz ?? 'entera') === como) && (s.tipo === 'todo' || x.m.tipo === s.tipo)
      && (!q || titulosDe(x.m).some((t) => normal(t).includes(q))));
    const porTitulo = (a, b) => a.m.titulo.localeCompare(b.m.titulo, 'es');
    lista.sort({
      fecha: (a, b) => String(b.v.estado_en).localeCompare(String(a.v.estado_en)),
      nota: (a, b) => (b.v.nota ?? -1) - (a.v.nota ?? -1) || porTitulo(a, b),
      titulo: porTitulo,
      anio: (a, b) => (b.m.anio ?? 0) - (a.m.anio ?? 0) || porTitulo(a, b),
    }[s.orden]);
    const total = lista.length;
    ultimaLista = lista.map((x) => x.m.id);
    lista = lista.slice(0, s.cuantas);
    pintarHtml(cont, `
      <div class="cp-bib-pestanas" role="tablist" aria-label="Qué enseñar" data-scroll="bib-pest">
        ${ESTADOS.map(([id, t]) => `<button type="button" role="tab" class="${s.estado === id ? 'activa' : ''}" aria-selected="${s.estado === id}" data-bib-estado="${id}">${esMia ? t : t.replace('La dejé', 'La dejó').replace('Quiero', 'Quiere')} <small>${cuenta[id]}</small></button>`).join('')}
      </div>
      ${buscando ? `<label class="cp-buscador cp-bib-buscar" data-k="bib-buscar">${icono('buscar', { tam: 18, color: 'var(--cp-texto-2)' })}<input type="search" data-bib-texto placeholder="Buscar en ${esMia ? 'mi' : 'su'} biblioteca" value="${esc(s.texto)}" autocomplete="off" enterkeyhint="search"></label>` : ''}
      <div class="cp-chips cp-bib-fila" data-k="bib-fila">
        ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" class="cp-chip${s.tipo === v ? ' activo' : ''}" aria-pressed="${s.tipo === v}" data-bib-tipo="${v}">${t}</button>`).join('')}
        <label class="cp-bib-orden"><select data-bib-orden aria-label="Orden">${ORDENES.map(([v, t]) => `<option value="${v}"${s.orden === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      </div>
      ${s.estado === 'vista' && nComo.ratos ? `<div class="cp-chips cp-bib-como" data-k="bib-como">${COMO.map(([id, t]) => `<button type="button" class="cp-chip${como === id ? ' activo' : ''}" aria-pressed="${como === id}" data-bib-como="${id}">${t}</button>`).join('')}</div>` : ''}
      ${conFalta && (nFalta.nota || nFalta.resena || s.falta) ? `<div class="cp-chips cp-bib-falta" data-k="bib-falta">
        ${[['nota', 'Sin nota'], ['resena', 'Sin reseña']].map(([k, t]) => `<button type="button" class="cp-chip${s.falta === k ? ' activo' : ''}" aria-pressed="${s.falta === k}" data-bib-falta="${k}">${t} <small>${nFalta[k]}</small></button>`).join('')}
        ${falta && total ? `<button type="button" class="cp-boton-acento cp-bib-rapido" data-bib-rapido>Valorar rápido · ${total}</button>` : ''}
      </div>` : ''}
      <div class="cp-bib-rejilla" data-lista>
        ${lista.map(({ v, m }) => `
          <a class="cp-bib-item" href="${rutaMedio(m)}" data-k="b-${esc(m.id)}" data-sel="${esc(m.id)}">
            ${poster(m, { ancho: 113, clase: 'cp-poster-bib', franja: true })}
            ${esMia ? '' : marcas(m, { clase: 'en-poster' })}
            ${v.favorita && s.estado !== 'favoritas' ? `<span class="cp-bib-fav">${icono('favorita', { tam: 14, color: 'var(--cp-bombilla)', trazo: 'transparent' })}</span>` : ''}
            <span class="cp-bib-titulo">${esc(m.titulo)}</span>
            ${v.nota != null ? `<span class="cp-bib-pie">${formatearNota(v.nota)}${chipLetra(notaALetra(v.nota), 'mini')}</span>`
              : v.estado === 'vista' || v.estado === 'dejada' ? `<span class="cp-bib-pie sin">${v.matiz ? textoMatiz(v.matiz) : 'Sin nota'}</span>`
              : v.estado === 'viendo' && v.temporada ? `<span class="cp-bib-pie sin">T${v.temporada}</span>` : ''}
          </a>`).join('')}
      </div>
      ${!total ? `<p class="cp-pista cp-bib-vacia">${q ? 'Nada con ese título.' : 'Nada aquí todavía.'}</p>` : ''}
      ${total > lista.length ? `<button type="button" class="cp-ver-mas" data-bib-mas>Ver más<small>${total - lista.length} más</small></button>` : ''}`);
  };

  const clic = (e) => {
    const t = e.target;
    const est = t.closest('[data-bib-estado]');
    if (est) { s.estado = est.dataset.bibEstado; s.como = 'todas'; if (s.estado === 'quiero') s.falta = null; s.cuantas = PASO; pintar(); return; }
    const fa = t.closest('[data-bib-falta]');
    if (fa) { s.falta = s.falta === fa.dataset.bibFalta ? null : fa.dataset.bibFalta; s.cuantas = PASO; pintar(); return; }
    if (t.closest('[data-bib-rapido]')) { abrirColocar('todo', ultimaLista, s.falta === 'resena' ? 'Reseñas rápidas' : 'Valoración rápida'); return; }
    const como = t.closest('[data-bib-como]');
    if (como) { s.como = como.dataset.bibComo; s.cuantas = PASO; pintar(); return; }
    const tipo = t.closest('[data-bib-tipo]');
    if (tipo) { s.tipo = tipo.dataset.bibTipo; s.cuantas = PASO; pintar(); return; }
    if (t.closest('[data-bib-mas]')) { s.cuantas += PASO; pintar(); }
  };
  const cambio = (e) => { if (e.target.matches('[data-bib-orden]')) { s.orden = e.target.value; pintar(); } };
  const escribir = (e) => { if (e.target.matches('[data-bib-texto]')) { s.texto = e.target.value; s.cuantas = PASO; pintar(); } };
  cont.addEventListener('click', clic);
  cont.addEventListener('change', cambio);
  cont.addEventListener('input', escribir);
  pintar();
  const quitar = datos.suscribir(pintar);
  const fin = () => { quitar(); cont.removeEventListener('click', clic); cont.removeEventListener('change', cambio); cont.removeEventListener('input', escribir); };
  return {
    quitar: fin,
    /** La lupa: enseña el buscador (y lo quita si está vacío). */
    buscar() {
      buscando = !buscando || !!s.texto;
      pintar();
      cont.querySelector('[data-bib-texto]')?.focus();
    },
  };
}
