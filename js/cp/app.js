// CP · Críticas de Películas: el portal (#cp…). Su propia barra (Cartelera, Buscar, "+",
// Avisos y Perfil; en escritorio, barra lateral) y "‹ CVJ" siempre arriba a la izquierda.
// Dentro de CP, navegar es instantáneo: todas sus pantallas vienen en este módulo y se pintan
// con lo que ya hay en memoria (o en este dispositivo) mientras llega lo nuevo.
//   #cp                    Cartelera
//   #cp/buscar             Buscar (el "+" de la barra); #cp/valorar: buscar para valorar
//   #cp/pelicula/{tmdb}    Ficha de película;  #cp/serie/{tmdb}  ficha de serie
//   #cp/descubrir          Descubrir;  #cp/fila/{clave}  una de sus filas, entera;  #cp/aldia  Ponerse al día
//   #cp/biblioteca[/{estado}]  #cp/tiers  #cp/afinidad  #cp/recomendaciones  #cp/actividad  #cp/deseado
//   #cp/sagas              Sagas que sigo
//   #cp/soyese             Soy ese (personajes y pactos)
//   #cp/avisos             Avisos de CP
//   #cp/perfil[/{id}]      Mi sala o la de otro (#cp/perfil/{id}/tiers: en su tier list)
import { revisarRatos } from '../avisos.js';
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import * as cvj from '../datos.js';
import * as datos from './datos.js';
import { marquesina, esc, rutaPerfil } from './ui.js';
import { cabecera } from './piezas.js';
import * as cfgBarra from './barra.js';
import * as prefs from './preferencias.js';
import { tutorialPrimeraVez } from '../tutorial.js';
import { prepararSeleccion } from './seleccion.js';
import * as cartelera from './pantallas/cartelera.js';
import * as buscar from './pantallas/buscar.js';
import * as ficha from './pantallas/ficha.js';
import * as avisos from './pantallas/avisos.js';
import * as perfil from './pantallas/perfil.js';
import * as aldia from './pantallas/aldia.js';
import * as soyese from './pantallas/soyese.js';
import * as sagas from './pantallas/sagas.js';
import * as descubrir from './pantallas/descubrir.js';
import * as secciones from './pantallas/secciones.js';
import { pendientes } from '../recomendar.js';
import { volver } from '../navegacion.js';

const PANTALLAS = { '': cartelera, cartelera, buscar, valorar: buscar, pelicula: ficha, serie: ficha, avisos, perfil, aldia, soyese, sagas, descubrir, biblioteca: secciones, tiers: secciones, afinidad: secciones, recomendaciones: secciones, actividad: secciones, deseado: secciones, fila: secciones };
const TITULOS = { '': 'Cartelera', cartelera: 'Cartelera', buscar: 'Buscar', valorar: 'Valorar', avisos: 'Avisos', perfil: 'Mi sala', aldia: 'Ponerse al día', soyese: 'Soy ese', sagas: 'Sagas que sigo', descubrir: 'Descubrir', biblioteca: 'Biblioteca', tiers: 'Tier list', afinidad: 'Afinidad', recomendaciones: 'Recomendaciones', actividad: 'Actividad', deseado: 'Lo más deseado', fila: 'Descubrir' };
// Las que cuelgan de una pestaña: se marca esa si no están en la barra.
const RAIZ = { aldia: 'descubrir', fila: 'descubrir', actividad: 'cartelera', deseado: 'cartelera', tiers: 'perfil', sagas: 'perfil', soyese: 'perfil', afinidad: 'perfil', recomendaciones: 'perfil' };
const DE_OTRO = { biblioteca: secciones, quiero: secciones, favoritas: secciones, viendo: secciones, tiers: secciones, soyese: secciones, comparar: secciones, sagas };
// De antes, cuando iban dentro de Mi sala.
const VIEJAS = { biblioteca: 'biblioteca', tiers: 'tiers', quiero: 'biblioteca/quiero', viendo: 'biblioteca/viendo', favoritas: 'biblioteca/favoritas', afinidad: 'afinidad' };

let ultimoRefresco = 0;

/** La pestaña activa (de la barra de CP) según la ruta. */
function activaDe(sub, params, todas = false) {
  const yo = usuarioActual()?.id;
  const esta = (id) => (todas ? !!cfgBarra.opcion(id) : cfgBarra.config().pestanas.includes(id));
  if (sub === '' || sub === 'cartelera') return 'cartelera';
  if (sub === 'perfil') return params[1] && params[1] !== yo ? 'cartelera' : 'perfil';
  if (sub === 'biblioteca') return params[1] && !todas && esta(params[1]) ? params[1] : 'biblioteca';
  if (todas && RAIZ[sub] && RAIZ[sub] !== 'perfil') return RAIZ[sub];
  return esta(sub) ? sub : RAIZ[sub] ?? sub;
}

const contador = (n) => (n ? `<b class="cp-contador">${n > 99 ? '99+' : n}</b>` : '');

/** La barra de abajo: Cartelera, las elegidas y el "+" en el centro (js/cp/barra.js). */
function barra(activa) {
  const ids = cfgBarra.config().pestanas;
  const celdas = ids.map((id) => {
    const o = cfgBarra.opcion(id);
    return `<a class="cp-barra-tab${id === activa ? ' activa' : ''}" href="${cfgBarra.ruta(id)}"${id === activa ? ' aria-current="page"' : ''}>${icono(o.icono, { tam: 24, color: 'currentColor' })}<span>${o.texto}</span></a>`;
  });
  // El "+" (el buscador) siempre en el centro: dos lados del mismo ancho; con 5 o 6, más pequeñas.
  const centro = Math.ceil(ids.length / 2);
  const densa = ids.length >= 5 ? ' densa' : '';
  return `<span class="cp-barra-lado${densa}">${celdas.slice(0, centro).join('')}</span>`
    + `<a class="cp-barra-mas${activa === 'buscar' ? ' activa' : ''}" href="#cp/buscar" aria-label="Buscar una película o serie (y valorarla)">${icono('mas', { tam: 26, color: 'var(--sobre-acento)' })}</a>`
    + `<span class="cp-barra-lado${densa}">${celdas.slice(centro).join('')}</span>`;
}

/** En escritorio, la barra lateral de CP (cp-diseno-v2, 16); en tableta, plegada (js/lateral.js). */
function lateral(activa) {
  const n = datos.avisosSinLeer();
  const recs = pendientes('cp', usuarioActual()?.id).length;
  const fila = (id, t, cuenta = 0) => { const o = cfgBarra.opcion(id); return `<a class="cp-lateral-tab${id === activa ? ' activa' : ''}" href="${cfgBarra.ruta(id)}" title="${t}"${id === activa ? ' aria-current="page"' : ''}>${icono(o.icono, { tam: 20, color: 'currentColor' })}<span>${t}</span>${contador(cuenta)}</a>`; };
  return `
    <button type="button" class="cp-lateral-volver" data-cp-salir title="Volver a CVJ">${icono('volver-cvj', { tam: 22, color: 'currentColor', trazo: 'transparent' })}<span><small>Salir de CP</small>Volver a CVJ</span></button>
    <div class="cp-lateral-cab">
      <button type="button" class="cp-lateral-plegar" data-lateral-plegar aria-label="Desplegar la barra">${icono('menu', { tam: 20, color: 'currentColor' })}</button>
      <a class="cp-lateral-logo" href="#cp" aria-label="CP, cartelera">${marquesina('sm')}</a>
    </div>
    <label class="cp-lateral-buscar">${icono('buscar', { tam: 18, color: 'currentColor' })}<input type="search" data-cp-buscar-global placeholder="Película o serie" autocomplete="off" aria-label="Buscar película o serie"></label>
    <a class="cp-lateral-lupa${activa === 'buscar' ? ' activa' : ''}" href="#cp/buscar" title="Buscar" aria-label="Buscar">${icono('buscar', { tam: 20, color: 'currentColor' })}</a>
    <a class="cp-lateral-valorar" href="#cp/valorar" title="Valorar" aria-label="Valorar una película o serie">${icono('mas', { tam: 22, color: 'currentColor' })}<span>Valorar</span></a>
    <nav class="cp-lateral-nav" aria-label="CP">
      ${fila('cartelera', 'Cartelera')}${fila('descubrir', 'Descubrir')}${fila('biblioteca', 'Biblioteca')}${fila('perfil', 'Mi sala')}
      <i class="cp-lateral-raya" aria-hidden="true"></i>
      ${fila('tiers', 'Tier list')}${fila('sagas', 'Sagas')}${fila('soyese', 'Soy ese')}${fila('afinidad', 'Afinidad')}${fila('recomendaciones', 'Recomendaciones', recs)}
    </nav>
    <nav class="cp-lateral-nav pie" aria-label="Más">
      <a class="cp-lateral-tab${activa === 'avisos' ? ' activa' : ''}" href="#cp/avisos" title="Avisos">${icono('campana', { tam: 20, color: 'currentColor' })}<span>Avisos</span>${contador(n)}</a>
      <button type="button" class="cp-lateral-tab" data-abrir-ajustes="ajustes-cp" title="Ajustes de CP">${icono('ajustes', { tam: 20, color: 'currentColor' })}<span>Ajustes de CP</span></button>
    </nav>
    <p class="cp-lateral-tmdb"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener">Datos de TMDB</a></p>`;
}

// Buscador de la barra lateral: lo que se escribe pasa al de #cp/buscar (y se sigue escribiendo ahí).
let textoCp = null;
function pasarACpBuscar(n = 0) {
  const q = document.getElementById('cp-q');
  if (!q) { if (n < 60) requestAnimationFrame(() => pasarACpBuscar(n + 1)); return; }
  if (textoCp == null) return;
  q.value = textoCp;
  textoCp = null;
  q.dispatchEvent(new Event('input', { bubbles: true }));
  q.focus();
  q.setSelectionRange(q.value.length, q.value.length);
  for (const g of document.querySelectorAll('[data-cp-buscar-global]')) g.value = '';
}
document.addEventListener('input', (e) => {
  if (!e.target.matches?.('[data-cp-buscar-global]')) return;
  const esperando = textoCp != null;
  textoCp = e.target.value;
  if (esperando) return;
  if (!/^#cp\/(buscar|valorar)/.test(location.hash)) location.hash = '#cp/buscar';
  requestAnimationFrame(() => pasarACpBuscar());
});

export function render(el, { params = [] } = {}) {
  const yo = usuarioActual();
  // Recién entrado desde CVJ en #cp: la pestaña elegida para abrir CP (Ajustes de CP → Barra).
  let recien = false;
  try { recien = sessionStorage.getItem('cvj.cp.recien') === '1'; sessionStorage.removeItem('cvj.cp.recien'); } catch { /* nada */ }
  const ini = cfgBarra.config().inicio;
  if (recien && !params.filter(Boolean).length && ini !== 'cartelera') {
    history.replaceState(history.state, '', cfgBarra.ruta(ini));
    params = cfgBarra.ruta(ini).replace(/^#cp\/?/, '').split('/');
  }
  // Enlaces de antes (#cp/perfil/{yo}/tiers…): a su pantalla.
  const mia = params[0] === 'perfil' && (VIEJAS[params[1]] ?? (params[1] === yo?.id ? VIEJAS[params[2]] : null));
  if (mia) {
    history.replaceState(history.state, '', `#cp/${mia}`);
    params = mia.split('/');
  }
  const sub = PANTALLAS[params[0] ?? ''] ? (params[0] ?? '') : '';
  // La sección de otro (#cp/perfil/{id}/tiers…), en su propia pantalla.
  const otro = sub === 'perfil' && params[1] && params[1] !== yo?.id && DE_OTRO[params[2]] ? params[1] : null;
  const pantalla = otro ? DE_OTRO[params[2]] : PANTALLAS[sub];
  const activa = activaDe(sub, params);
  el.classList.add('cp-pantalla');
  el.innerHTML = `
    <div class="cp${sub === 'pelicula' || sub === 'serie' ? ' sin-barra-cp es-ficha' : sub === 'aldia' ? ` es-aldia sin-barra-cp` : ''}" data-cp-sub="${esc(sub || 'cartelera')}">
      <aside class="cp-lateral" data-ref="lateral">${lateral(activaDe(sub, params, true))}</aside>
      <div class="cp-contenido" data-ref="contenido"></div>
      <nav class="cp-barra" data-ref="barra" aria-label="CP">${barra(activa)}</nav>
    </div>`;
  if (!el.hidden) document.title = `CP · ${TITULOS[sub] ?? 'Críticas de Películas'}`;

  // Sin CP activado: solo la invitación (nadie llega aquí sin querer, pero por si acaso).
  if (!cvj.usuario(yo?.id)?.cp_activo && cvj.estadoCarga() === 'frescos') {
    el.querySelector('[data-ref="contenido"]').innerHTML = `
      ${cabecera()}
      <div class="cp-vacio">
        ${marquesina('xl')}
        <h1>Críticas de Películas</h1>
        <p>Un rincón voluntario de CVJ para valorar películas y series con el grupo. Nada de lo que hagas aquí se mezcla con tus juegos.</p>
        <button type="button" class="cp-boton-acento" data-cp-activar>Activar CP</button>
      </div>`;
    el.addEventListener('click', (e) => {
      if (!e.target.closest('[data-cp-activar]')) return;
      datos.activar(yo.id, true, (m) => import('../ui.js').then((u) => u.aviso(m)));
    });
    const quitar = cvj.suscribir(() => { if (cvj.usuario(yo?.id)?.cp_activo) window.dispatchEvent(new HashChangeEvent('hashchange')); });
    return () => quitar();
  }

  datos.iniciar();
  // Lo que se abre para ver o responder algo (y lo que llegó estando fuera), recién pedido.
  const ya = datos.atrasado || ['avisos', 'soyese', 'recomendaciones', 'perfil', 'pelicula', 'serie'].includes(sub);
  if (ya || Date.now() - ultimoRefresco > 20000) {
    const todo = datos.atrasado || Date.now() - ultimoRefresco > 20000;
    if (todo) ultimoRefresco = Date.now();
    datos.refrescarYa(todo ? null : ['avisos', 'recomendaciones', 'valoraciones']);
  }
  const intervalo = setInterval(() => {
    if (document.visibilityState === 'visible') { ultimoRefresco = Date.now(); datos.refrescar(); }
  }, 60000);

  if (!revisarRatos()) tutorialPrimeraVez('cp'); // la bienvenida, una vez por usuario
  prepararSeleccion();
  const contenido = el.querySelector('[data-ref="contenido"]');
  contenido.addEventListener('click', (e) => { if (e.target.closest('[data-cp-volver]')) volver(otro ? `#cp/perfil/${otro}` : RAIZ[sub] ? cfgBarra.ruta(RAIZ[sub]) : '#cp'); });
  const limpiarPantalla = pantalla.render(contenido, { sub: otro ? params[2] : sub, params, yo, uid: otro });
  // Contador de avisos de la barra (también tras pintar: la pantalla puede marcarlos al entrar).
  const pintarBarras = () => {
    const b = el.querySelector('[data-ref="barra"]');
    const l = el.querySelector('[data-ref="lateral"]');
    const hb = barra(activa);
    if (b && b.__html !== hb) { b.innerHTML = hb; b.__html = hb; }
    const hl = lateral(activaDe(sub, params, true));
    if (l && l.__html !== hl) { l.innerHTML = hl; l.__html = hl; }
    // La campana de la cabecera (Buscar la pinta una sola vez).
    const sin = datos.avisosSinLeer();
    for (const c of el.querySelectorAll('[data-cp-avisos-n]')) { c.hidden = !sin; c.textContent = sin > 99 ? '99+' : String(sin); }
  };
  const quitarBarra = datos.suscribir(pintarBarras);
  pintarBarras();
  // La sala y el acento de CP (los míos; en la sala de otro, su acento de CP si eligió uno).
  const visitado = sub === 'perfil' ? params[1] : null;
  const pintarSala = () => { revisarRatos(); prefs.aplicar(visitado); pintarBarras(); };
  pintarSala();
  const quitarSala = cvj.suscribir(pintarSala);
  window.addEventListener('cp:barra', pintarBarras);
  return () => {
    clearInterval(intervalo);
    quitarBarra();
    quitarSala();
    window.removeEventListener('cp:barra', pintarBarras);
    try { limpiarPantalla?.(); } catch (e) { console.error(e); }
  };
}

export { rutaPerfil, cabecera };
