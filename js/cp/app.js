// CP · Críticas de Películas: el portal (#cp…). Su propia barra (Cartelera, Buscar, "+",
// Avisos y Perfil; en escritorio, barra lateral) y "‹ CVJ" siempre arriba a la izquierda.
// Dentro de CP, navegar es instantáneo: todas sus pantallas vienen en este módulo y se pintan
// con lo que ya hay en memoria (o en este dispositivo) mientras llega lo nuevo.
//   #cp                    Cartelera
//   #cp/buscar             Buscar (#cp/valorar: Buscar para valorar, el "+")
//   #cp/pelicula/{tmdb}    Ficha de película;  #cp/serie/{tmdb}  ficha de serie
//   #cp/avisos             Avisos de CP
//   #cp/perfil[/{id}]      Mi sala o la de otro (#cp/perfil/{id}/tiers: en su tier list)
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import * as cvj from '../datos.js';
import * as datos from './datos.js';
import { marquesina, esc, rutaPerfil } from './ui.js';
import { cabecera } from './piezas.js';
import * as cartelera from './pantallas/cartelera.js';
import * as buscar from './pantallas/buscar.js';
import * as ficha from './pantallas/ficha.js';
import * as avisos from './pantallas/avisos.js';
import * as perfil from './pantallas/perfil.js';

const PANTALLAS = { '': cartelera, cartelera, buscar, valorar: buscar, pelicula: ficha, serie: ficha, avisos, perfil };
const TITULOS = { '': 'Cartelera', cartelera: 'Cartelera', buscar: 'Buscar', valorar: 'Valorar', avisos: 'Avisos', perfil: 'Mi sala' };

const PESTANAS = [
  { id: 'cartelera', ruta: '#cp', texto: 'Cartelera', icono: 'cartelera' },
  { id: 'buscar', ruta: '#cp/buscar', texto: 'Buscar', icono: 'buscar' },
  { id: 'valorar', ruta: '#cp/valorar', texto: null },
  { id: 'avisos', ruta: '#cp/avisos', texto: 'Avisos', icono: 'campana' },
  { id: 'perfil', ruta: '#cp/perfil', texto: 'Perfil', icono: 'perfil' },
];

let ultimoRefresco = 0;

function activaDe(sub, params) {
  if (sub === '' || sub === 'cartelera') return 'cartelera';
  if (sub === 'perfil') return !params[1] || params[1] === usuarioActual()?.id ? 'perfil' : '';
  return PESTANAS.some((p) => p.id === sub) ? sub : '';
}

function barra(activa) {
  const n = datos.avisosSinLeer();
  return PESTANAS.map((p) => {
    if (!p.texto) return `<a class="cp-barra-mas" href="${p.ruta}" aria-label="Valorar una película o serie">${icono('mas', { tam: 26, color: 'var(--sobre-acento)' })}</a>`;
    return `<a class="cp-barra-tab${p.id === activa ? ' activa' : ''}" href="${p.ruta}"${p.id === activa ? ' aria-current="page"' : ''}>${icono(p.icono, { tam: 24, color: 'currentColor' })}<span>${p.texto}</span>${p.id === 'avisos' && n ? `<b class="cp-contador">${n > 99 ? '99+' : n}</b>` : ''}</a>`;
  }).join('');
}

function lateral(activa) {
  const n = datos.avisosSinLeer();
  const fila = (id, ruta, ic, texto, extra = '') => `<a class="cp-lateral-tab${id === activa ? ' activa' : ''}" href="${ruta}">${icono(ic, { tam: 22, color: 'currentColor' })}<span>${texto}</span>${extra}</a>`;
  return `
    <button type="button" class="cp-lateral-volver" data-cp-salir>${icono('atras', { tam: 16, color: 'currentColor' })}${icono('logo', { tam: 16, color: 'var(--acento-base)', trazo: 'transparent' })}<span>Volver a CVJ</span></button>
    <a class="cp-lateral-logo" href="#cp" aria-label="CP, cartelera">${marquesina('md')}</a>
    <a class="cp-lateral-valorar" href="#cp/valorar">${icono('mas', { tam: 18, color: 'currentColor' })}<span>Valorar</span></a>
    <nav class="cp-lateral-nav" aria-label="CP">
      ${fila('cartelera', '#cp', 'cartelera', 'Cartelera')}
      ${fila('buscar', '#cp/buscar', 'buscar', 'Buscar')}
      ${fila('avisos', '#cp/avisos', 'campana', 'Avisos', n ? `<b class="cp-contador">${n > 99 ? '99+' : n}</b>` : '')}
      ${fila('perfil', '#cp/perfil', 'perfil', 'Mi perfil')}
    </nav>
    <p class="cp-lateral-tmdb"><a href="https://www.themoviedb.org/" target="_blank" rel="noopener">Datos de TMDB</a></p>`;
}

export function render(el, { params = [] } = {}) {
  const yo = usuarioActual();
  const sub = PANTALLAS[params[0] ?? ''] ? (params[0] ?? '') : '';
  const pantalla = PANTALLAS[sub];
  const activa = activaDe(sub, params);
  el.classList.add('cp-pantalla');
  el.innerHTML = `
    <div class="cp${sub === 'pelicula' || sub === 'serie' ? ' sin-barra-cp es-ficha' : sub === 'perfil' && params[1] && params[1] !== yo?.id && params[1] !== 'tiers' ? ' sin-barra-cp' : ''}" data-cp-sub="${esc(sub || 'cartelera')}">
      <aside class="cp-lateral" data-ref="lateral">${lateral(activa)}</aside>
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

  const contenido = el.querySelector('[data-ref="contenido"]');
  const limpiarPantalla = pantalla.render(contenido, { sub, params, yo });
  // Contador de avisos de la barra (también tras pintar: la pantalla puede marcarlos al entrar).
  const pintarBarras = () => {
    const b = el.querySelector('[data-ref="barra"]');
    const l = el.querySelector('[data-ref="lateral"]');
    const hb = barra(activa);
    if (b && b.__html !== hb) { b.innerHTML = hb; b.__html = hb; }
    const hl = lateral(activa);
    if (l && l.__html !== hl) { l.innerHTML = hl; l.__html = hl; }
  };
  const quitarBarra = datos.suscribir(pintarBarras);
  pintarBarras();
  return () => {
    clearInterval(intervalo);
    quitarBarra();
    try { limpiarPantalla?.(); } catch (e) { console.error(e); }
  };
}

export { rutaPerfil, cabecera };
