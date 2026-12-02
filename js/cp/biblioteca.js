// Biblioteca de CP (pestaña de Mi sala y de la sala de otro): todo lo marcado, tenga nota o no.
// Vistas · Viendo · Quiero ver · La dejé · Favoritas, con filtro película o serie, buscador y
// orden (fecha, nota, título, año). Las vistas sin nota llevan una marca discreta "Sin nota".
// En la sala de otro, cada póster con los botones de marcar de un toque.
import { usuarioActual } from '../sesion.js';
import { pintarHtml, chipLetra } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import { icono } from '../icons.js';
import * as datos from './datos.js';
import { esc, poster, rutaMedio } from './ui.js';
import { marcas } from './marcar.js';
import { MATICES, textoMatiz } from './matiz.js';

const ESTADOS = [
  ['vista', 'Vistas', (v) => v.estado === 'vista'],
  ['viendo', 'Viendo', (v) => v.estado === 'viendo'],
  ['quiero', 'Quiero ver', (v) => v.estado === 'quiero'],
  ['dejada', 'La dejé', (v) => v.estado === 'dejada'],
  ['favoritas', 'Favoritas', (v) => v.favorita],
];
// Cómo las vi (solo en Vistas): todas o uno de los matices.
const COMO = [['todas', 'Todas'], ...MATICES.map((x) => [x.id ?? 'entera', x.id ? x.texto : 'Enteras'])];
const ORDENES = [['fecha', 'Fecha'], ['nota', 'Nota'], ['titulo', 'Título'], ['anio', 'Año']];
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

  const pintar = () => {
    const todas = datos.valoracionesDeUsuario(uid).map((v) => ({ v, m: datos.medio(v.medio_id) })).filter((x) => x.m);
    const cuenta = Object.fromEntries(ESTADOS.map(([id, , f]) => [id, todas.filter((x) => f(x.v)).length]));
    const filtro = ESTADOS.find((e) => e[0] === s.estado)?.[2] ?? ESTADOS[0][2];
    const q = normal(s.texto).trim();
    const nComo = Object.fromEntries(COMO.map(([id]) => [id, todas.filter((x) => x.v.estado === 'vista' && (id === 'todas' || (x.v.matiz ?? 'entera') === id)).length]));
    const como = s.estado === 'vista' ? s.como ?? 'todas' : 'todas';
    let lista = todas.filter((x) => filtro(x.v) && (como === 'todas' || (x.v.matiz ?? 'entera') === como) && (s.tipo === 'todo' || x.m.tipo === s.tipo)
      && (!q || normal(x.m.titulo).includes(q) || normal(x.m.titulo_original).includes(q)));
    const porTitulo = (a, b) => a.m.titulo.localeCompare(b.m.titulo, 'es');
    lista.sort({
      fecha: (a, b) => String(b.v.estado_en).localeCompare(String(a.v.estado_en)),
      nota: (a, b) => (b.v.nota ?? -1) - (a.v.nota ?? -1) || porTitulo(a, b),
      titulo: porTitulo,
      anio: (a, b) => (b.m.anio ?? 0) - (a.m.anio ?? 0) || porTitulo(a, b),
    }[s.orden]);
    const total = lista.length;
    lista = lista.slice(0, s.cuantas);
    pintarHtml(cont, `
      <div class="cp-bib-filtros">
        <div class="cp-filtros" role="tablist" aria-label="Qué enseñar">
          ${ESTADOS.map(([id, t]) => `<button type="button" role="tab" class="cp-filtro${s.estado === id ? ' activo' : ''}" aria-selected="${s.estado === id}" data-bib-estado="${id}">${t} <small>${cuenta[id]}</small></button>`).join('')}
          ${esMia && nComo.hace ? `<button type="button" class="cp-filtro${como === 'hace' ? ' activo' : ''}" aria-pressed="${como === 'hace'}" data-bib-volver>Para volver a verlas <small>${nComo.hace}</small></button>` : ''}
        </div>
        ${s.estado === 'vista' && (nComo.ratos || nComo.hace) ? `<div class="cp-segmentado cp-bib-como" role="tablist" aria-label="Cómo las ${esMia ? 'vi' : 'vio'}">${COMO.map(([id, t]) => `<button type="button" role="tab" class="${como === id ? 'activo' : ''}" aria-selected="${como === id}" data-bib-como="${id}">${t}</button>`).join('')}</div>` : ''}
        <div class="cp-bib-fila">
          <div class="cp-segmentado" role="tablist" aria-label="Tipo">
            ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="${s.tipo === v ? 'activo' : ''}" aria-selected="${s.tipo === v}" data-bib-tipo="${v}">${t}</button>`).join('')}
          </div>
          <label class="cp-bib-orden">${icono('ajustes', { tam: 16, color: 'currentColor' })}<select data-bib-orden aria-label="Orden">${ORDENES.map(([v, t]) => `<option value="${v}"${s.orden === v ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
        </div>
        <label class="cp-buscador cp-bib-buscar">${icono('buscar', { tam: 18, color: 'var(--cp-texto-2)' })}<input type="search" data-bib-texto placeholder="Buscar en ${esMia ? 'mi' : 'su'} biblioteca" value="${esc(s.texto)}" autocomplete="off" enterkeyhint="search"></label>
      </div>
      ${total ? `<p class="cp-resultados">${total} ${total === 1 ? 'título' : 'títulos'}</p>` : ''}
      <div class="cp-bib-rejilla" data-lista>
        ${lista.map(({ v, m }) => `
          <a class="cp-bib-item" href="${rutaMedio(m)}" data-k="b-${esc(m.id)}" data-sel="${esc(m.id)}">
            ${poster(m, { ancho: 110, clase: 'cp-poster-bib', franja: true })}
            ${esMia ? '' : marcas(m, { clase: 'en-poster' })}
            ${v.nota != null ? `<span class="cp-bib-nota"><b>${formatearNota(v.nota)}</b>${chipLetra(notaALetra(v.nota), 'mini')}</span>`
              : v.estado === 'vista' || v.estado === 'dejada' ? `<span class="cp-bib-sin">${v.matiz ? textoMatiz(v.matiz) : 'Sin nota'}</span>` : ''}
            ${v.favorita && s.estado !== 'favoritas' ? `<span class="cp-bib-fav">${icono('favorita', { tam: 14, color: 'var(--cp-bombilla)' })}</span>` : ''}
            <span class="cp-bib-titulo">${esc(m.titulo)}<small>${m.anio ?? ''}</small></span>
          </a>`).join('')}
      </div>
      ${!total ? `<p class="cp-pista cp-bib-vacia">${q ? 'Nada con ese título.' : 'Nada aquí todavía.'}</p>` : ''}
      ${total > lista.length ? `<button type="button" class="cp-ver-mas" data-bib-mas>Ver más<small>${total - lista.length} más</small></button>` : ''}`);
  };

  const clic = (e) => {
    const t = e.target;
    const est = t.closest('[data-bib-estado]');
    if (est) { s.estado = est.dataset.bibEstado; s.como = 'todas'; s.cuantas = PASO; pintar(); return; }
    const como = t.closest('[data-bib-como]');
    if (como) { s.como = como.dataset.bibComo; s.cuantas = PASO; pintar(); return; }
    if (t.closest('[data-bib-volver]')) { s.estado = 'vista'; s.como = s.como === 'hace' ? 'todas' : 'hace'; s.cuantas = PASO; pintar(); return; }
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
  return () => { quitar(); cont.removeEventListener('click', clic); cont.removeEventListener('change', cambio); cont.removeEventListener('input', escribir); };
}
