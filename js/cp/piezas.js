// Piezas de CP que usan varias pantallas: cabecera, la entrada troquelada (en la cartelera y en
// "Quién la ha visto"), las tarjetas de "Queremos ver" y las reacciones a las reseñas (las
// mismas cinco de CVJ, con el mismo aspecto; aquí sin respuestas).
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import * as cvj from '../datos.js';
import { avatar, aviso } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { REACCIONES, reaccion } from '../social.js';
import * as datos from './datos.js';
import { marquesina, esc, poster, matriz, verbo, rutaMedio, rutaPerfil, tipoTexto, cuando, avatares, ESTADOS } from './ui.js';
import { marcas } from './marcar.js';
import { textoVista } from './matiz.js';
import { sinTocar } from '../menu-secciones.js';

/** "‹ CVJ": vuelve a la pantalla de CVJ desde la que se entró (js/app.js). */
export const botonCvj = (clase = '') => `
  <button type="button" class="cp-volver ${clase}" data-cp-salir aria-label="Volver a CVJ">
    ${icono('atras', { tam: 18, color: 'currentColor' })}${icono('logo', { tam: 18, color: 'var(--acento-base)', trazo: 'transparent' })}<span><span class="cp-solo-escritorio">Volver a </span>CVJ</span>
  </button>`;

/** La campana de Avisos con su contador (arriba, junto al avatar o a los ajustes). */
export function botonAvisos(clase = '') {
  const n = datos.avisosSinLeer();
  return `<a class="cp-campana ${clase}" href="#cp/avisos" aria-label="Avisos">${icono('campana', { tam: 22, color: 'currentColor' })}<b class="cp-contador" data-cp-avisos-n${n ? '' : ' hidden'}>${n > 99 ? '99+' : n}</b></a>`;
}

/** La lupa, a la izquierda de la campana: el mismo buscador que el "+". */
export const botonLupa = (clase = '') => `<a class="cp-campana ${clase}" href="#cp/buscar" aria-label="Buscar una película o serie">${icono('buscar', { tam: 22, color: 'currentColor' })}</a>`;
/** El logo: abre el menú con todas las secciones de CP. */
export const botonLogo = () => `<button type="button" class="cp-cabecera-logo${sinTocar() ? ' cp-agita' : ''}" data-menu-secciones="cp" aria-label="Todas las secciones de CP" aria-haspopup="menu">${marquesina('sm')}</button>`;

/** Cabecera de la Cartelera: ‹ CVJ · la marquesina · lupa y avisos. */
export function cabecera() {
  return `
    <header class="cp-cabecera">
      ${botonCvj()}
      ${botonLogo()}
      <span class="cp-cabecera-der">${botonLupa('cuadrada')}${botonAvisos('cuadrada punto')}</span>
    </header>`;
}

/** Pantallas raíz (Descubrir, Biblioteca): ‹ CVJ · título · lupa. */
export const cabeceraRaiz = (titulo) => `
  <header class="cp-cab-v2 raiz">${botonCvj()}<h1>${esc(titulo)}</h1>${botonLupa('cuadrada')}</header>`;
/** El hexágono de CVJ (pantallas dedicadas, a la derecha). */
export const botonHex = () => `<button type="button" class="cp-cuadrado" data-cp-salir aria-label="Volver a CVJ">${icono('logo', { tam: 20, color: 'var(--acento-base)', trazo: 'transparent' })}</button>`;
/** Pantallas dedicadas: ‹ Atrás · dónde estoy · hexágono de CVJ. */
export const cabeceraDentro = (titulo, antes = '', extra = '') => `
  <header class="cp-cab-v2">
    <button type="button" class="cp-cuadrado" data-cp-volver aria-label="Atrás">${icono('atras', { tam: 20, color: 'currentColor' })}</button>
    <span>${antes ? `<small>${esc(antes)}</small>` : ''}<h1>${esc(titulo)}</h1></span>
    ${extra}${botonHex()}
  </header>`;
/** Las secciones de Mi sala, para pasar de una a otra. */
export const pestanasSala = (activa) => `<nav class="cp-sw" aria-label="Mi sala" data-scroll="cp-sw">${[['biblioteca', 'Biblioteca'], ['tiers', 'Tier list'], ['sagas', 'Sagas'], ['soyese', 'Soy ese'], ['afinidad', 'Afinidad'], ['recomendaciones', 'Recomendaciones']].map(([id, t]) => `<a href="#cp/${id}"${id === activa ? ' class="activa" aria-current="page"' : ''}>${t}</a>`).join('')}</nav>`;
/** Atribución obligatoria de TMDB. */
export const lineaTmdb = '<p class="cp-tmdb-linea">Datos e imágenes de <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>';

/** Nombre o avatar que lleva a la sala de esa persona (dentro de un enlace a otra cosa). */
const aPerfil = (uid, html, clase = '') => `<span class="cp-a-perfil ${clase}" data-cp-perfil="${esc(uid)}" role="link" tabindex="0">${html}</span>`;

/**
 * La entrada troquelada.
 *  - modo 'grupo' (Cartelera): póster, "Dani la vio", título, reseña y "Película · hace 2 h".
 *  - modo 'ficha' ("Quién la ha visto"): la persona, cuándo y su reseña; debajo, las reacciones.
 */
export function entrada(v, { yoId = null, modo = 'grupo' } = {}) {
  const m = datos.medio(v.medio_id);
  const u = datos.usuario(v.usuario_id);
  if (!m || !u) return '';
  const resena = v.resena?.trim() ? `<p class="cp-entrada-resena texto-seleccionable">«${esc(v.resena.trim())}»</p>` : '';
  if (modo === 'ficha') {
    const sub = [m.tipo === 'serie' ? subSerie(v, m) : (v.estado === 'dejada' ? 'La dejó' : v.estado === 'vista' ? textoVista(v, m) : ''), cuando(v.estado_en)].filter(Boolean).join(' · ');
    return `
      <article class="cp-entrada-bloque" data-k="v-${esc(v.id)}" id="cp-v-${esc(v.id)}">
        <div class="cp-entrada cp-troquel en-ficha">
          <div class="cp-entrada-cuerpo">
            <div class="cp-entrada-quien">
              ${aPerfil(u.id, avatar(u, 28))}
              <span class="cp-entrada-quien-texto">${aPerfil(u.id, `<strong>${esc(u.nombre)}</strong>`)}<small>${esc(sub[0]?.toUpperCase() + sub.slice(1))}</small></span>
            </div>
            ${resena}
          </div>
          ${matriz(v)}
        </div>
        ${v.resena?.trim() || v.nota != null ? tira(v, yoId) : ''}
      </article>`;
  }
  return `
    <a class="cp-entrada cp-troquel" href="${rutaMedio(m)}" data-k="e-${esc(v.id)}">
      <div class="cp-entrada-cuerpo">
        ${poster(m, { ancho: 58, clase: 'cp-poster-entrada' })}
        <div class="cp-entrada-texto">
          <span class="cp-entrada-quien">${aPerfil(u.id, avatar(u, 20))}<span>${aPerfil(u.id, `<strong>${esc(u.nombre)}</strong>`)} ${esc(verbo(v, m))}</span></span>
          <strong class="cp-entrada-titulo">${esc(m.titulo)}</strong>
          ${resena}
          <small class="cp-entrada-meta">${esc(tipoTexto(m))} · ${esc(cuando(v.estado_en))}</small>
        </div>
      </div>
      ${matriz(v)}
    </a>`;
}

/** "Completa", "La ha visto (a ratos)", "Va por la T2", "Viendo". */
function subSerie(v, m) {
  if (v.estado === 'viendo') return v.temporada ? `Viendo · va por la T${v.temporada}` : 'Viendo';
  if (v.estado === 'dejada') return v.temporada ? `La dejó en la T${v.temporada}` : 'La dejó';
  if (v.estado === 'vista') {
    if (!v.matiz && m.temporadas > 1 && v.temporada && v.temporada < m.temporadas) return `Temporada ${v.temporada} completa`;
    return textoVista(v, m);
  }
  return ESTADOS[v.estado]?.texto ?? '';
}

/** Tarjeta de "Lo que más queremos ver" (móvil: carrusel). */
export function tarjetaQuiero({ medio: m, quienes }) {
  return `
    <a class="cp-quiero" href="${rutaMedio(m)}" data-k="q-${esc(m.id)}" data-sel="${esc(m.id)}">
      ${poster(m, { ancho: 112, clase: 'cp-poster-quiero', franja: true })}
      ${marcas(m, { clase: 'en-poster' })}
      <span class="cp-quiero-pie">${avatares(quienes, 20, 3)}<small>${quienes.length} ${quienes.length === 1 ? 'quiere' : 'quieren'}</small></span>
    </a>`;
}

/** Fila numerada de "Lo que más queremos ver" (escritorio). */
export function filaQuiero({ medio: m, quienes }, n) {
  return `
    <li><a class="cp-quiero-fila" href="${rutaMedio(m)}" data-k="qf-${esc(m.id)}">
      <b class="cp-quiero-n">${n}</b>
      ${poster(m, { ancho: 54, clase: 'cp-poster-fila', franja: true })}
      <span class="cp-quiero-fila-texto"><strong>${esc(m.titulo)}</strong><span>${avatares(quienes, 20)}<small>${quienes.length} ${quienes.length === 1 ? 'quiere' : 'quieren'} verla</small></span></span>
    </a></li>`;
}

// ---------------------------------------------------------------------------
// Reacciones a las reseñas (como en CVJ: una por persona, se cambia o se quita)
// ---------------------------------------------------------------------------
function tira(v, yoId) {
  const lista = datos.reaccionesDe(v.id);
  const mia = yoId ? lista.find((r) => r.usuario_id === yoId) : null;
  const r = mia ? reaccion(mia.tipo) : null;
  const cuenta = new Map();
  for (const x of lista) cuenta.set(x.tipo, (cuenta.get(x.tipo) ?? 0) + 1);
  const orden = REACCIONES.filter((x) => cuenta.has(x.id));
  return `
    <div class="social cp-social" data-cp-social="${esc(v.id)}">
      <div class="social-fila">
        ${lista.length ? `<button type="button" class="social-resumen" data-cp-quien="${esc(v.id)}" aria-label="Ver quién ha reaccionado (${lista.length})">${orden.map((x) => `<span class="social-chip" data-r="${x.id}">${icono(x.icono, { tam: 16 })}<span>${cuenta.get(x.id)}</span></span>`).join('')}</button>` : ''}
        <span class="social-hueco"></span>
        ${yoId && yoId !== v.usuario_id ? `
          <button type="button" class="social-boton${r ? ' activa' : ''}" data-cp-reaccionar="${esc(v.id)}" aria-haspopup="menu" aria-label="${r ? `Tu reacción: ${esc(r.texto)}. Cambiar` : 'Reaccionar'}">
            <span class="social-boton-icono">${icono(r?.icono ?? 'reaccionar', { tam: 18 })}</span><span class="social-boton-texto">${r ? esc(r.id === 'wtf' ? '¿Qué cojones?' : r.texto) : 'Reaccionar'}</span>
          </button>` : ''}
      </div>
    </div>`;
}

let cerrarMenu = null;
/** El menú de las cinco reacciones, junto al botón (como en CVJ). */
function abrirReaccionar(boton, valoracionId) {
  cerrarMenu?.();
  const yo = usuarioActual();
  const v = datos.valoracion(valoracionId);
  if (!yo || !v) return;
  const mia = datos.reaccionesDe(v.id).find((r) => r.usuario_id === yo.id)?.tipo ?? null;
  const menu = document.createElement('div');
  menu.className = 'social-menu cp-social-menu';
  menu.setAttribute('role', 'menu');
  menu.innerHTML = `
    ${REACCIONES.map((x) => `
      <button type="button" role="menuitemradio" aria-checked="${mia === x.id}" class="social-menu-op${mia === x.id ? ' activa' : ''}${x.id === 'wtf' ? ' estrella' : ''}" data-r="${x.id}">
        <span class="social-menu-icono">${icono(x.icono, { tam: 22 })}</span><span>${esc(x.texto)}</span>
      </button>`).join('')}
    ${mia ? '<button type="button" role="menuitem" class="social-menu-op quitar" data-r="">Quitar mi reacción</button>' : ''}`;
  document.body.appendChild(menu);
  const b = boton.getBoundingClientRect();
  const alto = menu.offsetHeight;
  const ancho = menu.offsetWidth;
  const top = b.bottom + 6 + alto <= window.innerHeight - 12 ? b.bottom + 6 : Math.max(12, b.top - 6 - alto);
  const left = Math.min(Math.max(12, b.right - ancho), window.innerWidth - ancho - 12);
  Object.assign(menu.style, { top: `${top}px`, left: `${left}px` });
  requestAnimationFrame(() => menu.classList.add('visible'));
  const fuera = (e) => { if (!menu.contains(e.target) && !boton.contains(e.target)) cerrar(); };
  const tecla = (e) => { if (e.key === 'Escape') cerrar(); };
  function cerrar() {
    cerrarMenu = null;
    document.removeEventListener('pointerdown', fuera, true);
    document.removeEventListener('keydown', tecla);
    window.removeEventListener('scroll', cerrar, true);
    window.removeEventListener('hashchange', cerrar);
    menu.remove();
  }
  setTimeout(() => {
    document.addEventListener('pointerdown', fuera, true);
    window.addEventListener('scroll', cerrar, true);
  }, 0);
  document.addEventListener('keydown', tecla);
  window.addEventListener('hashchange', cerrar);
  menu.addEventListener('click', (e) => {
    const op = e.target.closest('[data-r]');
    if (!op) return;
    const nueva = op.dataset.r || null;
    cerrar();
    if (nueva !== mia) datos.reaccionar(yo.id, v.id, nueva, aviso);
  });
  cerrarMenu = cerrar;
}

function abrirQuien(valoracionId) {
  const v = datos.valoracion(valoracionId);
  const lista = datos.reaccionesDe(valoracionId).slice().sort((a, b) => REACCIONES.findIndex((r) => r.id === a.tipo) - REACCIONES.findIndex((r) => r.id === b.tipo));
  if (!v || !lista.length) return;
  abrirHoja({
    titulo: `${lista.length} ${lista.length === 1 ? 'reacción' : 'reacciones'}`,
    antetitulo: `Reseña de ${datos.usuario(v.usuario_id)?.nombre ?? ''} · ${datos.medio(v.medio_id)?.titulo ?? ''}`,
    html: `
      <div class="social-quien">
        ${lista.map((r) => {
          const u = datos.usuario(r.usuario_id);
          const x = reaccion(r.tipo);
          return `
            <div class="social-quien-fila">
              ${avatar(u, 36)}
              <span class="social-quien-texto"><strong>${esc(u?.nombre ?? '')}</strong><small>${esc(x?.texto ?? '')} · ${esc(cuando(r.creado_en))}</small></span>
              <span class="social-quien-icono" data-r="${esc(r.tipo)}">${icono(x?.icono ?? 'reaccionar', { tam: 22 })}</span>
            </div>`;
        }).join('')}
      </div>`,
  });
}

// Delegado: reaccionar, ver quién y abrir perfiles de CP (también dentro de enlaces).
document.addEventListener('click', (e) => {
  const p = e.target.closest?.('[data-cp-perfil]');
  if (p) {
    e.preventDefault();
    e.stopPropagation();
    location.hash = rutaPerfil(p.dataset.cpPerfil, usuarioActual()?.id);
    return;
  }
  const r = e.target.closest?.('[data-cp-reaccionar]');
  if (r) { abrirReaccionar(r, r.dataset.cpReaccionar); return; }
  const q = e.target.closest?.('[data-cp-quien]');
  if (q) abrirQuien(q.dataset.cpQuien);
}, true);
