// "Sagas que sigo" (#cp/sagas): solo las que he decidido seguir ("Seguir saga", en la ficha de una de
// sus películas), con lo que llevo, la siguiente que toca y todas sus películas. Al final, sugeridas:
// las que no sigo y de las que he visto 2 o más. Dejar de seguir: aquí o en la ficha.
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { pintarHtml, conservarScroll, aviso, avisoDeshacer } from '../../ui.js';
import * as cvj from '../../datos.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import * as prefs from '../preferencias.js';
import { cabeceraDentro, pestanasSala } from '../piezas.js';
import { tutorialPrimeraVez, enlaceTutorial } from '../../tutorial.js';
import '../marcar.js'; // el botón de vista
import { esc, poster, rutaMedio, tituloSeccion, visto } from '../ui.js';

const VIEJA = 7 * 86400000;
const sagaDe = (v) => datos.medio(v.medio_id)?.saga?.id ?? null;
const vistasDe = (uid) => datos.valoracionesDeUsuario(uid).filter(visto);
const misVistas = () => vistasDe(usuarioActual()?.id);

/** Los ids de las sagas que sigo (o que sigue otro). */
export const seguidas = (uid = usuarioActual()?.id) => [...new Set(prefs.de(uid).sagas.si.map(Number))];
/** Las que no sigo y de las que he visto 2 o más (menos las que dejé de seguir o descarté). */
function sugeridas() {
  const { si, no } = prefs.de().sagas;
  const fuera = new Set([...si, ...no].map(Number));
  const n = new Map();
  for (const id of misVistas().map(sagaDe)) if (id && !fuera.has(Number(id))) n.set(Number(id), (n.get(Number(id)) ?? 0) + 1);
  return [...n].filter(([, x]) => x >= 2).map(([id]) => id);
}
export const sigo = (id) => seguidas().includes(Number(id));
export function seguir(id, quiero) {
  const { si, no } = prefs.de().sagas;
  const sin = (l) => l.filter((x) => x !== id);
  prefs.guardar({ sagas: quiero ? { si: [...sin(si), id], no: sin(no) } : { si: sin(si), no: [...sin(no), id] } }, aviso);
}

/** Una saga con lo que llevo: { id, g, partes, ultima, siguiente, vistas, proxima } o null. */
function datosDe(id, uid = usuarioActual()?.id) {
  const hoy = new Date().toISOString().slice(0, 10);
  const g = datos.saga(id);
  if (!g || g.partes.length < 2) return null;
  const partes = g.partes.map((p) => {
    // Lo mínimo para poder marcarla aunque nadie la haya abierto todavía.
    if (!datos.medio(p.id)) datos.recordarMedio({ ...p, tipo: 'pelicula', tmdb_id: Number(p.id.slice(1)), parcial: true });
    const v = datos.miValoracion(uid, p.id);
    return { p, m: datos.medio(p.id), v, vista: !!visto(v), fuera: !p.fecha || p.fecha > hoy };
  });
  const ultima = partes.reduce((x, { v, vista }) => (vista && String(v.estado_en) > x ? String(v.estado_en) : x), '');
  const siguiente = partes.find((x) => !x.vista && !x.fuera) ?? null;
  return { id, g, partes, ultima, siguiente, vistas: partes.filter((x) => x.vista).length, proxima: partes.find((x) => x.fuera) ?? null };
}
/** Las sagas que sigo con algo por ver, la última tocada primero (Cartelera y Mi sala). */
export const tocan = (uid = usuarioActual()?.id) => seguidas(uid).map((id) => datosDe(id, uid)).filter((s) => s?.siguiente && s.vistas).sort((a, b) => b.ultima.localeCompare(a.ultima));

let estado = 'termina'; // Por terminar | Esperando | Completas

export function render(el, { uid = null } = {}) {
  const de = uid ?? usuarioActual()?.id;
  const esMio = !uid;
  const pedidas = new Set();
  let fallos = 0;
  let vivo = true;

  // Lo que falta por saber: sagas sin datos (o de hace una semana) y películas vistas sin mirar.
  const completar = () => {
    const pedir = (clave, fn) => {
      if (pedidas.has(clave) || pedidas.size >= 60) return;
      pedidas.add(clave);
      fn().catch((e) => { if (clave[0] !== 'c' || e?.estado === 404) return; fallos++; if (vivo) pintar(); });
    };
    for (const id of [...seguidas(), ...sugeridas()]) if (Date.now() - new Date(datos.saga(id)?.actualizado_en || 0).getTime() > VIEJA) pedir(`c${id}`, () => tmdb.saga(id));
    for (const v of misVistas()) {
      const m = datos.medio(v.medio_id);
      if (m?.tipo === 'pelicula' && !m.saga) pedir(m.id, () => tmdb.ficha(m.id));
    }
  };

  const tarjeta = (s) => `
    <article class="cp-saga-v2" data-k="sg-${s.id}">
      <div class="cp-saga-v2-cab"><strong>${esc(s.g.nombre)}</strong><small>${s.vistas} de ${s.partes.length}</small>${esMio ? `<button type="button" data-cp-dejar="${s.id}" aria-label="Dejar de seguir ${esc(s.g.nombre)}">${icono('cerrar', { tam: 14, color: 'currentColor' })}</button>` : ''}</div>
      <i class="cp-afin-barra"><i style="width:${Math.round((s.vistas / s.partes.length) * 100)}%"></i></i>
      <div class="cp-saga-v2-posters" data-lista data-scroll="sg-${s.id}">${s.partes.map((x) => `
        <a class="${x.vista ? 'vista' : ''}" href="${rutaMedio(x.m)}" data-sel="${esc(x.p.id)}" data-k="${esc(x.p.id)}" aria-label="${esc(x.p.titulo)}${x.vista ? ', vista' : ''}">${poster(x.m, { ancho: 34 })}${x.vista ? `<i>${icono('completado', { tam: 14, color: 'var(--acento-base)', trazo: 'var(--sobre-acento)' })}</i>` : ''}</a>`).join('')}</div>
      ${!s.siguiente && s.proxima ? `<small>Por estrenar: ${esc(s.proxima.p.titulo)}${s.proxima.p.anio ? ` (${s.proxima.p.anio})` : ''}</small>` : ''}
    </article>`;
  const toca = (s) => `
    <div class="cp-toca" data-k="toca-${s.id}">
      <a href="${rutaMedio(s.siguiente.m)}">${poster(s.siguiente.m, { ancho: 44 })}<span><strong>${esc(s.siguiente.p.titulo)}</strong><small>${esc(s.g.nombre)} · ${s.vistas + 1} de ${s.partes.length}</small></span></a>
      ${esMio ? `<span role="button" tabindex="0" class="cp-toca-vista" data-cp-marcar="vista" data-medio="${esc(s.siguiente.p.id)}" aria-label="La he visto">${icono('vista', { tam: 18, color: 'currentColor' })}</span>` : ''}
    </div>`;

  const sugerida = (s) => `
    <div class="cp-toca cp-saga-sug" data-k="sug-${s.id}">
      <a href="${rutaMedio((s.siguiente ?? s.partes[0]).m)}">${poster(s.partes[0].m, { ancho: 34 })}<span><strong>${esc(s.g.nombre)}</strong><small>Has visto ${s.vistas} de ${s.partes.length}</small></span></a>
      <button type="button" class="cp-saga-sug-si" data-cp-seguir-sug="${s.id}">Seguir</button>
      <button type="button" class="cp-saga-sug-no" data-cp-descartar-sug="${s.id}" aria-label="No sugerir ${esc(s.g.nombre)}">${icono('cerrar', { tam: 13, color: 'currentColor' })}</button>
    </div>`;
  let todasSug = false;

  function pintar() {
    const ids = seguidas(de);
    const lista = ids.map((id) => datosDe(id, de)).filter(Boolean).sort((a, b) => b.ultima.localeCompare(a.ultima) || a.g.nombre.localeCompare(b.g.nombre, 'es'));
    const esperando = ids.some((id) => !datos.saga(id)) && !fallos;
    const grupos = {
      termina: ['Por terminar', lista.filter((x) => x.siguiente)],
      espera: ['Esperando', lista.filter((x) => !x.siguiente && x.proxima)],
      completa: ['Completas', lista.filter((x) => !x.siguiente && !x.proxima)],
    };
    if (!grupos[estado][1].length) estado = Object.keys(grupos).find((k) => grupos[k][1].length) ?? 'termina';
    const sug = esMio ? sugeridas().map((id) => datosDe(id)).filter((x) => x?.vistas >= 2).sort((a, b) => b.ultima.localeCompare(a.ultima)) : [];
    const tocaVer = lista.filter((x) => x.siguiente && x.vistas).slice(0, 3);
    const nada = datos.estadoCarga() === 'cargando' && !datos.hayDatos() ? 'Cargando…'
      : esperando ? 'Buscando tus sagas…'
      : 'Aún no sigues ninguna. Toca «Seguir saga» en la ficha de cualquiera de sus películas.';
    conservarScroll(el, () => pintarHtml(el, `
      ${esMio ? cabeceraDentro('Sagas que sigo', 'Mi sala') + pestanasSala('sagas') : cabeceraDentro('Sagas', `Sala de ${datos.usuario(de)?.nombre ?? ''}`)}
      <div class="cp-sagas">
        ${fallos ? '<p class="cp-error">No se han podido cargar todas. <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>' : ''}
        ${tocaVer.length ? `<section class="cp-seccion" data-k="toca">${tituloSeccion(esMio ? 'Te toca ver' : 'Le toca ver')}${tocaVer.map(toca).join('')}</section>` : ''}
        ${lista.length ? `<div class="cp-segmentado cp-seg-v2" role="tablist" aria-label="Sagas">${Object.entries(grupos).map(([k, [t, l]]) => `<button type="button" role="tab" class="${estado === k ? 'activo' : ''}" aria-selected="${estado === k}" data-sagas-ver="${k}"${l.length ? '' : ' disabled'}>${t} ${l.length}</button>`).join('')}</div><div class="cp-sagas-lista">${grupos[estado][1].map(tarjeta).join('')}</div>` : `<p class="cp-pista">${esMio ? nada : 'No sigue ninguna saga todavía.'}</p>`}
        ${sug.length ? `<section class="cp-seccion" data-k="sug">${tituloSeccion('Quizá quieras seguir')}${(todasSug ? sug : sug.slice(0, 4)).map(sugerida).join('')}${sug.length > 4 && !todasSug ? `<button type="button" class="enlace-discreto" data-sug-todas>Ver las ${sug.length}</button>` : ''}</section>` : ''}
        ${esMio ? enlaceTutorial('sagas') : ''}
      </div>`));
    if (esMio && datos.estadoCarga() === 'frescos') completar();
  }

  const clic = (e) => {
    if (e.target.closest('[data-cp-reintentar]')) { fallos = 0; pedidas.clear(); pintar(); return; }
    const ver = e.target.closest('[data-sagas-ver]');
    if (ver) { estado = ver.dataset.sagasVer; pintar(); return; }
    if (e.target.closest('[data-sug-todas]')) { todasSug = true; pintar(); return; }
    const mas = e.target.closest('[data-cp-seguir-sug]');
    if (mas) { seguir(Number(mas.dataset.cpSeguirSug), true); return; }
    const menos = e.target.closest('[data-cp-descartar-sug]');
    if (menos) { seguir(Number(menos.dataset.cpDescartarSug), false); return; }
    const b = e.target.closest('[data-cp-dejar]');
    if (!b) return;
    const id = Number(b.dataset.cpDejar);
    const antes = prefs.de().sagas;
    seguir(id, false);
    avisoDeshacer(`Ya no sigues «${datos.saga(id)?.nombre ?? ''}»`, () => prefs.guardar({ sagas: antes }, aviso));
  };
  if (esMio) tutorialPrimeraVez('sagas');
  el.addEventListener('click', clic);
  pintar();
  const quitar = datos.suscribir(pintar);
  const quitarCvj = cvj.suscribir(pintar); // las que sigo van en la cuenta
  return () => { vivo = false; quitar(); quitarCvj(); el.removeEventListener('click', clic); };
}
