// Cartelera (raíz de CP, cp-diseno-v2 01 y 16): lo del grupo. Secciones (orden y cuáles, en Ajustes de CP):
//   ahora  "Lo último del grupo": una grande y las filas siguientes (js/cp/actividad.js)
//   parati "Para ti": Ponerse al día y lo que toca en mis sagas (en escritorio, también recomendaciones)
//   quiero "Lo más deseado" · mejores "Top del grupo" (mejor valoradas o más vistas)
//   juntos quién quiere ver lo mismo que yo (solo si hay) · fuera "Fuera del grupo" (tendencias de TMDB)
// En escritorio, "Para ti", "juntos" y "Top del grupo" van en la columna de la derecha.
import { icono } from '../../icons.js';
import { pintarHtml, avatar, conservarScroll } from '../../ui.js';
import { formatearNota, notaALetra } from '../../notas.js';
import * as datos from '../datos.js';
import * as cvj from '../../datos.js';
import * as prefs from '../preferencias.js';
import { cabecera, tarjetaQuiero, lineaTmdb } from '../piezas.js';
import { rutaPerfil, tituloSeccion, marquesina, esc, poster, rutaMedio } from '../ui.js';
import { activas, queremosVer, mejores, masVistas, juntos, porRevisar } from '../grupo.js';
import { filas, htmlFilaActividad, destacada, htmlDestacada } from '../actividad.js';
import '../recomendaciones.js';
import { pendientes } from '../../recomendar.js';
import * as desc from '../descubrir.js';
import { tocan } from './sagas.js';
import { urlFondo } from '../tmdb.js';

let top = 'mejores';
const ancha = () => !!window.matchMedia?.('(min-width: 1024px)').matches;
const DE_LADO = ['parati', 'juntos', 'mejores'];
const mas = (ruta, t) => `<a class="cp-mas" href="${ruta}">${t} ›</a>`;

/** Quien tiene CP activado (yo el primero), con un aro si ha hecho algo hoy. Tocar = su sala. */
function gente(yoId) {
  const hoy = new Set(activas().filter((v) => Date.now() - new Date(v.estado_en).getTime() < 86400000).map((v) => v.usuario_id));
  const lista = [...datos.activos()].sort((a, b) => (a.id === yoId ? -1 : b.id === yoId ? 1 : a.nombre.localeCompare(b.nombre, 'es')));
  if (lista.length < 2) return '';
  return `
    <nav class="cp-gente-v2" aria-label="Quién está en CP" data-k="gente" data-scroll="cp-gente">
      ${lista.map((u) => `<a class="${hoy.has(u.id) && u.id !== yoId ? 'nuevo' : ''}" href="${rutaPerfil(u.id, yoId)}" data-k="g-${esc(u.id)}">${avatar(u, 52)}<span>${u.id === yoId ? 'Tú' : esc(u.nombre)}</span></a>`).join('')}
    </nav>`;
}

function paraTi(yoId) {
  const pend = porRevisar(yoId);
  const sagas = tocan();
  const recs = pendientes('cp', yoId);
  return `
    <section class="cp-seccion cp-parati" data-k="s-parati">
      ${tituloSeccion('Para ti')}
      <div class="cp-parati-fila">
        <a class="cp-tarjeta cp-pt-aldia" href="#cp/aldia">
          ${pend.slice(0, 2).map((m, i) => `<i class="p${i}" aria-hidden="true">${poster(m, { ancho: 44 })}</i>`).join('')}
          <strong>Ponerse al día</strong><small>${pend.length ? `${pend.length} por revisar` : 'Marca lo que ya has visto'}</small>
        </a>
        ${sagas.length ? `
          <a class="cp-tarjeta cp-pt-saga" href="${sagas.length > 1 ? '#cp/sagas' : rutaMedio(sagas[0].siguiente.m)}">
            <em>Te toca en tus sagas</em>
            <span>${poster(sagas[0].siguiente.m, { ancho: 40 })}<strong>${esc(sagas[0].siguiente.p.titulo)}</strong></span>
            <small>${sagas.length > 1 ? `y ${sagas.length - 1} ${sagas.length === 2 ? 'saga' : 'sagas'} más` : esc(sagas[0].g.nombre)}</small>
          </a>` : ''}
        ${recs.length ? `
          <a class="cp-tarjeta cp-pt-rec" href="#cp/recomendaciones">
            ${poster(datos.medio(recs[0].medio_id), { ancho: 40 })}
            <span><em>${recs.length} ${recs.length === 1 ? 'recomendación' : 'recomendaciones'}</em><strong>${esc(datos.usuario(recs[0].de)?.nombre ?? '')}: ${esc(datos.medio(recs[0].medio_id)?.titulo ?? '')}</strong></span>
          </a>` : ''}
      </div>
    </section>`;
}

function seccion(id, yoId) {
  if (id === 'ahora') {
    const todas = filas();
    const grande = destacada(todas);
    const resto = todas.filter((f) => f !== grande).slice(0, ancha() ? 4 : 3);
    if (!grande && !resto.length) return '';
    return `
      <section class="cp-seccion cp-ultimo" data-k="s-ahora">
        ${tituloSeccion('Lo último del grupo', { extra: mas('#cp/actividad', 'Toda la actividad') })}
        <div class="cp-ultimo-fila">
          ${grande ? htmlDestacada(grande, yoId, urlFondo) : ''}
          ${resto.length ? `<div class="cp-tarjeta cp-act-lista">${resto.map((f) => htmlFilaActividad(f, yoId)).join('')}</div>` : ''}
        </div>
      </section>`;
  }
  if (id === 'parati') return paraTi(yoId);
  if (id === 'quiero') {
    const l = queremosVer();
    return l.length ? `
      <section class="cp-seccion cp-deseado" data-k="s-quiero">
        ${tituloSeccion('Lo más deseado', { extra: mas('#cp/deseado', 'Ver todo') })}
        <div class="cp-carrusel" data-scroll="cp-quiero" data-lista>${l.map(tarjetaQuiero).join('')}</div>
      </section>` : '';
  }
  if (id === 'mejores') {
    const l = top === 'mejores' ? mejores() : masVistas();
    if (!l.length) return '';
    return `
      <section class="cp-seccion cp-top" data-k="s-mejores">
        ${tituloSeccion('Top del grupo')}
        <div class="cp-chips" role="tablist" aria-label="Top del grupo">${[['mejores', 'Mejor valoradas'], ['vistas', 'Más vistas']].map(([v, t]) => `<button type="button" role="tab" class="cp-chip${top === v ? ' activo' : ''}" aria-selected="${top === v}" data-cp-top="${v}">${t}</button>`).join('')}</div>
        <div class="cp-tarjeta cp-act-lista" data-lista>${l.map((x, i) => `
          <a class="cp-top-fila" href="${rutaMedio(x.medio)}" data-k="t-${esc(x.medio.id)}" data-sel="${esc(x.medio.id)}">
            <b>${i + 1}</b>${poster(x.medio, { ancho: 34 })}<strong>${esc(x.medio.titulo)}</strong>
            <span>${top === 'mejores' ? `<b>${formatearNota(x.g.media)} ${notaALetra(x.g.media)}</b><small>${x.g.votos} ${x.g.votos === 1 ? 'nota' : 'notas'}</small>` : `<b>${x.n}</b><small>${x.n === 1 ? 'persona' : 'personas'}</small>`}</span>
          </a>`).join('')}</div>
      </section>`;
  }
  if (id === 'juntos') {
    const j = juntos(yoId)[0];
    if (!j) return '';
    const ms = j.medios.map((m) => m.titulo);
    const lista = ms.length <= 2 ? ms.join(' y ') : `${ms.slice(0, 2).join(', ')} y ${ms.length - 2} más`;
    return `
      <section class="cp-seccion cp-juntos-v2" data-k="s-juntos">
        <a class="cp-tarjeta" href="#cp/perfil/${esc(j.usuario.id)}/comparar">
          <span class="cp-juntos-caras">${avatar(cvj.usuario(yoId), 36)}${avatar(j.usuario, 36)}</span>
          <span><strong>${esc(j.usuario.nombre)} y tú queréis ver ${ms.length === 1 ? '1 título' : `${ms.length} títulos`}</strong><small>${esc(lista)}. ¿${ms.length > 1 ? 'Sesión doble' : 'Quedáis'}?</small></span>
          ${icono('adelante', { tam: 16, color: 'currentColor' })}
        </a>
      </section>`;
  }
  if (id === 'fuera') return desc.htmlFuera(mas('#cp/descubrir', 'Descubrir'));
  return '';
}

export function render(el, { yo }) {
  let vigia = null;
  const pintar = () => {
    const orden = prefs.de().cartelera;
    const vacio = !activas().length;
    const trozo = (id) => (vacio && id !== 'fuera' && id !== 'parati' ? '' : seccion(id, yo?.id));
    const lado = ancha() ? DE_LADO.filter((id) => orden.includes(id)) : [];
    conservarScroll(el, () => pintarHtml(el, `
      ${cabecera()}
      <div class="cp-cartelera">
        <div class="cp-cartelera-centro">
          ${gente(yo?.id)}
          ${vacio ? `
            <div class="cp-vacio">
              ${marquesina('xl')}
              <h1>La sala está vacía</h1>
              <p>Aquí saldrá lo que vea el grupo. Empieza buscando una película o una serie que hayas visto, o una que quieras ver.</p>
              <a class="cp-boton-acento" href="#cp/buscar">${icono('buscar', { tam: 20, color: 'currentColor' })}<span>Buscar</span></a>
            </div>` : ''}
          ${orden.filter((id) => !lado.includes(id)).map(trozo).join('')}
          ${datos.estadoCarga() === 'fallo' && vacio ? '<p class="cp-error">No se ha podido cargar la sala. <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>' : ''}
          ${lineaTmdb}
        </div>
        ${lado.length ? `<aside class="cp-cartelera-lado">${lado.map(trozo).join('')}</aside>` : ''}
      </div>`));
    vigia?.mirar();
  };
  pintar();
  vigia = desc.observar(el, pintar);
  vigia.mirar();
  const quitar = [datos.suscribir(pintar), cvj.suscribir(pintar)];
  const clic = (e) => {
    if (e.target.closest('[data-cp-reintentar]')) datos.refrescar();
    const b = e.target.closest('[data-cp-top]');
    if (b) { top = b.dataset.cpTop; pintar(); }
  };
  const mq = window.matchMedia('(min-width: 1024px)');
  mq.addEventListener('change', pintar);
  el.addEventListener('click', clic);
  return () => { vigia.quitar(); for (const q of quitar) q(); mq.removeEventListener('change', pintar); el.removeEventListener('click', clic); };
}
