// CP · Críticas de Películas: el portal (#cp…). Su propia barra (Cartelera, Buscar, "+",
// Avisos y Perfil; en escritorio, barra lateral) y "‹ CVJ" siempre arriba a la izquierda.
// Dentro de CP, navegar es instantáneo: todas sus pantallas vienen en este módulo y se pintan
// con lo que ya hay en memoria (o en este dispositivo) mientras llega lo nuevo.
//   #cp                    Cartelera
//   #cp/buscar             Buscar (el "+" de la barra); #cp/valorar: buscar para valorar
//   #cp/pelicula/{tmdb}    Ficha de película;  #cp/serie/{tmdb}  ficha de serie
//   #cp/sagas              Sagas que sigo
//   #cp/soyese             Soy ese (personajes y pactos)
//   #cp/avisos             Avisos de CP
//   #cp/perfil[/{id}]      Mi sala o la de otro (#cp/perfil/{id}/tiers: en su tier list)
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

const PANTALLAS = { '': cartelera, cartelera, buscar, valorar: buscar, pelicula: ficha, serie: ficha, avisos, perfil, aldia, soyese, sagas };
const TITULOS = { '': 'Cartelera', cartelera: 'Cartelera', buscar: 'Buscar', valorar: 'Valorar', avisos: 'Avisos', perfil: 'Mi sala', aldia: 'Ponerse al día', soyese: 'Soy ese', sagas: 'Sagas que sigo' };

let ultimoRefresco = 0;

/** La pestaña activa (de la barra de CP) según la ruta. */
function activaDe(sub, params, todas = false) {
  const yo = usuarioActual()?.id;
  if (sub === '' || sub === 'cartelera') return 'cartelera';
  if (sub === 'perfil') {
    if (params[1] && params[1] !== yo) return '';
    // #cp/perfil/{yo}/tiers|quiero|viendo: su pestaña si está en la barra; si no, Mi sala.
    return params[2] && (todas ? cfgBarra.opcion(params[2]) : cfgBarra.config().pestanas.includes(params[2])) ? params[2] : 'perfil';
  }
  return sub;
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

/** En escritorio, la barra lateral de CP: las mismas pestañas, en el mismo orden. */
function lateral(activa) {
  const n = datos.avisosSinLeer();
  // Primero las de la barra del móvil, en su orden; después, todas las demás secciones.
  const suyas = cfgBarra.config().pestanas;
  const ids = [...suyas, ...cfgBarra.OPCIONES.map((o) => o.id).filter((x) => !suyas.includes(x))];
  return `
    <button type="button" class="cp-lateral-volver" data-cp-salir>${icono('atras', { tam: 16, color: 'currentColor' })}${icono('logo', { tam: 16, color: 'var(--acento-base)', trazo: 'transparent' })}<span>Volver a CVJ</span></button>
    <a class="cp-lateral-logo" href="#cp" aria-label="CP, cartelera">${marquesina('md')}</a>
    <a class="cp-lateral-valorar" href="#cp/buscar">${icono('buscar', { tam: 18, color: 'currentColor' })}<span>Buscar</span></a>
    <nav class="cp-lateral-nav" aria-label="CP">
      ${ids.map((id) => { const o = cfgBarra.opcion(id); return `<a class="cp-lateral-tab${id === activa ? ' activa' : ''}" href="${cfgBarra.ruta(id)}">${icono(o.icono, { tam: 22, color: 'currentColor' })}<span>${o.texto}</span></a>`; }).join('')}
      <a class="cp-lateral-tab${activa === 'soyese' ? ' activa' : ''}" href="#cp/soyese">${icono('pacto', { tam: 22, color: 'currentColor' })}<span>Soy ese</span></a>
      <a class="cp-lateral-tab${activa === 'avisos' ? ' activa' : ''}" href="#cp/avisos">${icono('campana', { tam: 22, color: 'currentColor' })}<span>Avisos</span>${contador(n)}</a>
      <button type="button" class="cp-lateral-tab" data-abrir-ajustes="ajustes-cp">${icono('ajustes', { tam: 22, color: 'currentColor' })}<span>Ajustes de CP</span></button>
    </nav>
    <p class="cp-lateral-tmdb"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener">Datos de TMDB</a></p>`;
}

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
  const sub = PANTALLAS[params[0] ?? ''] ? (params[0] ?? '') : '';
  const pantalla = PANTALLAS[sub];
  const activa = activaDe(sub, params);
  el.classList.add('cp-pantalla');
  el.innerHTML = `
    <div class="cp${sub === 'pelicula' || sub === 'serie' ? ' sin-barra-cp es-ficha' : sub === 'aldia' ? ` es-aldia${cfgBarra.config().pestanas.includes('aldia') ? '' : ' sin-barra-cp'}` : sub === 'perfil' && params[1] && params[1] !== yo?.id && params[1] !== 'tiers' ? ' sin-barra-cp' : ''}" data-cp-sub="${esc(sub || 'cartelera')}">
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
  if (Date.now() - ultimoRefresco > 20000) { ultimoRefresco = Date.now(); datos.refrescar(); }
  const intervalo = setInterval(() => {
    if (document.visibilityState === 'visible') { ultimoRefresco = Date.now(); datos.refrescar(); }
  }, 60000);

  tutorialPrimeraVez('cp'); // la bienvenida, una vez por usuario
  prepararSeleccion();
  const contenido = el.querySelector('[data-ref="contenido"]');
  const limpiarPantalla = pantalla.render(contenido, { sub, params, yo });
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
  const pintarSala = () => { prefs.aplicar(visitado); pintarBarras(); };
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
