// Arranque de CVJ: sesión, datos, rutas (#inicio, #buscar, #juego/123...) y barra inferior.
import { icono } from './icons.js';
import { usuarioActual, salir, refrescarUsuario, difuntoGuardado, guardarDifunto, hashSesion, latido } from './sesion.js';
import * as datos from './datos.js';
import { aplicarAcento, SELECCIONABLE, avatar } from './ui.js';
import { iniciarInstalacion } from './instalar.js';
import { iniciarApariencia, aplicarApariencia, olvidarApariencia, aparienciaActual, acentoVisitado, colorSistemaCvj, ACENTO_DEFECTO } from './apariencia.js';
import { anotarNavegacion, corregirRuta } from './navegacion.js';
import { iniciarSeleccionTexto } from './seleccion-texto.js';
import * as cfgBarra from './barra.js';
import { aplicarIcono } from './icono-app.js';
import './menu-secciones.js';
import './lateral.js';
import { escuchar, alDia } from './tiempo-real.js';

// CP, solo al entrar: su telón, sus ajustes y su barra.
let telon = null;
let prefsCp = null;
let barraCp = null;
const cargarCp = async () => {
  if (telon) return;
  const [t, p, b] = await Promise.all([import('./cp/telon.js'), import('./cp/preferencias.js'), import('./cp/barra.js'), import('./cp/app.js')]);
  telon = t; prefsCp = p; barraCp = b;
};

const vista = document.getElementById('vista');
const barra = document.getElementById('barra');

// Cada pantalla se descarga cuando se abre por primera vez (y las pestañas, en cuanto la
// primera está pintada): al arrancar solo viaja lo que hace falta para lo que se ve.
const buscar = () => import('./pantallas/buscar.js');
const RUTAS = {
  inicio: () => import('./pantallas/inicio.js'),
  buscar,
  valorar: buscar, // el botón central abre Buscar en modo valorar
  elegir: buscar,  // #elegir/{psnTitleId}: "¿Qué juego es?" (emparejar con PSN)
  rankings: () => import('./pantallas/rankings.js'),          // #rankings y #rankings/comparar/{a}/{b}
  perfil: () => import('./pantallas/perfil.js'),              // #perfil, #perfil/{id} y #perfil/{id}/{tiers,estadisticas,biblioteca,columna}
  estadisticas: () => import('./pantallas/estadisticas.js'),  // #estadisticas/{id}: ruta antigua, abre el perfil en Estadísticas
  juego: () => import('./pantallas/juego.js'),
  revisar: () => import('./pantallas/revisar.js'),            // #revisar: "Revisa tu biblioteca"
  duplicados: () => import('./pantallas/duplicados.js'),      // #duplicados: horas que pueden repetirse entre Steam y Xbox
  coleccion: () => import('./pantallas/coleccion.js'),        // #coleccion/{id}: ficha de una colección
  saga: () => import('./pantallas/saga.js'),                  // #saga/{id}: página de una saga (Persona, Zelda...)
  escribir: () => import('./pantallas/escribir.js'),          // #escribir/{id} o #escribir/nueva[/juego|coleccion|saga/{id}]: editor de columna
  entrada: () => import('./pantallas/lectura.js'),            // #entrada/{id}: leer una entrada de columna
  columna: () => import('./pantallas/columna.js'),            // #columna/{id}: página de una columna
  columnas: () => import('./pantallas/columnas.js'),          // #columnas: todas las columnas y sus últimas entradas
  cementerio: () => import('./pantallas/cementerio.js'),      // #cementerio: los expulsados, sus lápidas y las reanimaciones
  propuestas: () => import('./pantallas/propuestas.js'),      // #propuestas(/{id}): proponer, votar y (admin) decidir
  soyese: () => import('./pantallas/soyese.js'),              // #soyese(/grupo/{id}|/pacto/{id}): personajes y pactos
  evento: () => import('./pantallas/evento.js'),              // #evento/{id}: evento destacado (TGA...); #evento/{id}/editar y #evento/nuevo: el admin
  // Pestañas que se pueden poner en la barra (js/barra.js): la tier list y las estadísticas
  // (las mías, con la fila de personas; #tierlist/{id|grupo}, #cifras/{id|grupo}) y mi biblioteca.
  tierlist: () => import('./pantallas/rankings.js').then((m) => ({ render: (el, c) => m.render(el, { ...c, solo: 'tiers' }) })),
  cifras: () => import('./pantallas/rankings.js').then((m) => ({ render: (el, c) => m.render(el, { ...c, solo: 'estadisticas' }) })),
  biblioteca: () => import('./pantallas/perfil.js').then((m) => ({ render: (el, c) => m.render(el, { ...c, params: [usuarioActual()?.id, 'biblioteca'] }) })),
  eventos: () => import('./pantallas/eventos.js'),            // #eventos: los pasados, con sus resultados y su porra
  'editar-perfil': () => import('./pantallas/editar-perfil.js'), // #editar-perfil: todo lo de mi perfil en un sitio
  avisos: () => import('./pantallas/avisos.js'),              // #avisos: el centro de avisos (notificaciones)
  // CP · Críticas de Películas (#cp…): un portal aparte, con su barra y su telón (js/cp/app.js).
  cp: () => import('./cp/app.js'),
};
const login = () => import('./pantallas/entrada.js');
const pantallaDifunto = () => import('./pantallas/difunto.js'); // expulsado: su lápida y Apelar
const pantallaLlamada = () => import('./pantallas/llamada.js'); // #llamada/{token}: aceptar reanimación o propuesta

// Lo que no hace falta para pintar: se carga cuando se usa o cuando la app está quieta.
const abrirAjustes = (...a) => import('./ajustes.js').then((m) => m.abrirAjustes(...a));
const plataformas = () => Promise.all([import('./psn.js'), import('./xbox.js'), import('./steam.js'), import('./igdb.js')]);
let seleccion = null; // js/seleccion.js, cuando llega
const cargarSeleccion = () => import('./seleccion.js').then((m) => { if (!seleccion) { seleccion = m; m.iniciarSeleccion(vista); } });
const enCalma = (fn, ms = 1500) => (window.requestIdleCallback ? requestIdleCallback(fn, { timeout: ms + 2000 }) : setTimeout(fn, ms));
let segundoPlano = false;
/** Tras pintar la primera pantalla: selección múltiple, estimaciones y las otras pestañas. */
function cargarSegundoPlano() {
  if (segundoPlano) return;
  segundoPlano = true;
  setTimeout(() => enCalma(() => {
    cargarSeleccion();
    import('./deslizar.js').then((m) => m.iniciarDeslizar(vista, { foto: fotoDe, indicador: moverIndicador, indicadorQuieto: () => colocarIndicador(), principales: () => (enCp() ? barraCp.config().pestanas : cfgBarra.principales()), barra,
      indice: () => (enCp() ? (window.innerWidth < 768 ? barraCp.config().pestanas.indexOf(pestanaCp(leerRuta().params)) : -1) : null),
      movido: () => (enCp() && vista.querySelector('.cp-contenido')) || vista,
      ruta: (id) => (enCp() ? barraCp.ruta(id) : `#${id}`) }));
    import('./estimaciones.js').then((m) => m.iniciarEstimaciones());
    import('./insignias.js').then((m) => m.iniciarInsignias());
    for (const r of ['inicio', 'perfil', 'buscar', 'rankings', 'juego']) RUTAS[r]().catch(() => {});
    import('./hoja-valorar.js').catch(() => {});
  }), 1200);
}
// Rutas que se ven a pantalla completa, sin la barra inferior (la ficha tiene la suya).
const SIN_BARRA = new Set(['editar-perfil', 'eventos', 'juego', 'revisar', 'duplicados', 'coleccion', 'saga', 'escribir', 'entrada', 'columna', 'columnas', 'cementerio', 'propuestas', 'soyese', 'evento', 'cp']);
const REFRESCO_MS = 60_000;

let datosIniciados = false;

// Deslizar entre pestañas (js/deslizar.js): la última foto de cada pestaña principal, para
// que la vecina se vea al arrastrar (sin ids ni animación de entrada).
// Las pestañas principales son las de la barra del móvil (en su orden; js/barra.js).
const fotos = new Map();
let montada = null; // { ruta, params } de la pantalla que se ve
const esPestana = (c) => !!c?.ruta && cfgBarra.principales().includes(c.ruta) && !(c.params ?? []).filter(Boolean).length;
/** Con barra: lo de siempre y, además, cualquier pestaña elegida (aunque normalmente vaya sin ella). */
const conBarraEn = (ruta) => ruta !== 'cp' && (!SIN_BARRA.has(ruta) || cfgBarra.principales().includes(ruta));
/** Copia de una pantalla para enseñarla quieta (sin ids, sin foco, sin animación). */
function copiaDe(p) {
  const copia = p.cloneNode(true);
  copia.hidden = false;
  copia.classList.add('vuelta');
  for (const x of copia.querySelectorAll('[id]')) x.removeAttribute('id');
  for (const x of copia.querySelectorAll('input, textarea, select, button, a')) x.setAttribute('tabindex', '-1');
  return copia;
}
// CP: la pestaña de su barra en la que estoy ('' si no es ninguna) y sus fotos.
const enCp = () => montada?.ruta === 'cp';
function pestanaCp(params) {
  const p = (params ?? []).filter(Boolean);
  if (!p.length) return 'cartelera';
  if (p[0] === 'biblioteca' && p[1]) return p[1];
  if (p[0] === 'perfil' && p[1]) return p.length === 2 && p[1] === usuarioActual()?.id ? 'perfil' : '';
  return p.length === 1 ? p[0] : '';
}
const fotosCp = new Map();
function fotoCp() {
  const id = pestanaCp(montada.params);
  if (!barraCp.config().pestanas.includes(id)) return;
  const copia = copiaDe(actual.pantalla);
  for (const x of copia.querySelectorAll('.cp-barra, .cp-lateral')) x.remove();
  fotosCp.set(id, copia);
}
function guardarFoto() {
  if (actual?.pantalla && enCp()) { fotoCp(); return; }
  if (actual?.pantalla && esPestana(montada)) fotos.set(montada.ruta, copiaDe(actual.pantalla));
}
/** La vecina al deslizar: si sigue montada, una copia de cómo está ahora; si no, la última foto. */
const fotoDe = (ruta) => (enCp() ? fotosCp.get(ruta)?.cloneNode(true) ?? null : vivas.get(ruta) ? copiaDe(vivas.get(ruta).pantalla) : fotos.get(ruta)?.cloneNode(true) ?? null);

// Las pestañas principales ya visitadas se quedan montadas (ocultas): volver es instantáneo y
// sin repintar. Las demás pantallas se desmontan al salir.
const vivas = new Map(); // ruta → { pantalla, limpiar, clave, scrollY } (el título lo pone navegar())
let actual = null;       // la que se ve
function desmontar(x) {
  try { x.limpiar?.(); } catch (e) { console.error(e); }
  x.pantalla.remove();
}
/** Al cerrar sesión (o entrar otra persona): fuera todo lo montado. */
function olvidarPestanas() {
  for (const x of vivas.values()) desmontar(x);
  vivas.clear();
  fotos.clear();
  fotosCp.clear();
}

// Indicador de la barra inferior: bajo la pestaña activa; al deslizar, acompaña al dedo.
const indicadorBarra = document.createElement('span');
indicadorBarra.className = 'barra-indicador';
indicadorBarra.setAttribute('aria-hidden', 'true');
function centroTab(ruta) {
  // La que se ve (en el móvil, la de la barra elegida; las de escritorio están ocultas).
  const a = ruta && [...barra.querySelectorAll(`.barra-tab[data-ruta="${ruta}"]`)].find((x) => x.getClientRects().length);
  if (!a || !a.getClientRects().length) return null;
  const r = a.getBoundingClientRect();
  return r.left + r.width / 2 - barra.getBoundingClientRect().left;
}
function colocarIndicador(x = centroTab([...barra.querySelectorAll('.barra-tab.activa')].find((a) => a.getClientRects().length)?.dataset.ruta), animar = true) {
  if (!indicadorBarra.isConnected) barra.appendChild(indicadorBarra);
  indicadorBarra.style.transition = animar ? '' : 'none';
  if (x == null) { indicadorBarra.style.opacity = '0'; return; }
  indicadorBarra.style.opacity = '1';
  indicadorBarra.style.transform = `translateX(${x}px)`;
}
function moverIndicador(desde, hacia, p) {
  const a = centroTab(desde);
  const b = hacia ? centroTab(hacia) : null;
  if (a == null) return;
  colocarIndicador(b == null ? a : a + (b - a) * p, p === 0 || p === 1);
}
window.addEventListener('resize', () => colocarIndicador(undefined, false));

// ---------------------------------------------------------------------------
// Barra inferior
// ---------------------------------------------------------------------------
/** La barra del móvil: Inicio, las pestañas elegidas y el "+" en el centro (js/barra.js). */
let barraPintada = '';
/** CP en la barra: un monograma discreto, como los demás iconos; con novedades, un punto. */
const cpNuevos = () => { const yo = usuarioActual()?.id; return datos.notificaciones().filter((n) => n.usuario_id === yo && n.tipo === 'cp' && !n.leida).reduce((a, n) => a + (n.n ?? 1), 0); };
const firmaBarra = () => JSON.stringify([cfgBarra.enBarra(), cfgBarra.conCp()]);
function barraMovil() {
  const ids = cfgBarra.enBarra();
  const centro = Math.ceil(ids.length / 2);
  const celdas = ids.map((id) => {
    const o = cfgBarra.opcion(id);
    if (id === 'cp') return `<a class="barra-tab barra-movil barra-cp" href="#cp" data-ruta="cp" aria-label="CP">${icono('cp', { tam: 24 })}<span>${o.texto}</span><i class="cp-punto-nuevo" data-cp-nuevo hidden></i></a>`;
    const cont = id === 'avisos' ? '<b class="avisos-contador" data-avisos-contador hidden></b>' : '';
    return `<a class="barra-tab barra-movil" href="#${id}" data-ruta="${id}">${icono(o.icono, { tam: 24 })}<span>${o.texto}</span>${cont}</a>`;
  });
  // El "+" (el buscador) siempre en el centro: las pestañas van en dos lados del mismo ancho,
  // aunque a un lado haya una más. Con 5 o 6 pestañas, más pequeñas (.densa).
  const densa = ids.length >= 5 ? ' densa' : '';
  barraPintada = firmaBarra();
  return `<span class="barra-lado barra-movil${densa}">${celdas.slice(0, centro).join('')}</span>`
    + `<a class="barra-fab barra-movil" href="#buscar" data-ruta="buscar" aria-label="Buscar un juego (y valorarlo)">${icono('mas', { tam: 26, color: 'var(--sobre-acento)' })}</a>`
    + `<span class="barra-lado barra-movil${densa}">${celdas.slice(centro).join('')}</span>`;
}
function pintarBarra() {
  // En escritorio (css/escritorio.css) esta barra es la lateral: con logo, buscador y
  // "Valorar" con texto, y las secciones en grupos (Principal · Portales · Tu perfil · El grupo).
  // Entre 768 y 1180 px va plegada (solo iconos) y se despliega con el botón de arriba.
  // En móvil esas piezas no se ven (display: none).
  const tab = (ruta, texto, ic, extra = '') => `<a class="barra-tab barra-solo-escritorio" href="#${ruta}" data-ruta="${ruta}" title="${texto}">${icono(ic, { tam: 22 })}<span>${texto}</span>${extra}</a>`;
  const grupo = (titulo, items) => `<p class="barra-grupo barra-solo-escritorio">${titulo}</p>${items.join('')}`;
  barra.innerHTML = `
    <a class="barra-logo" href="#inicio" aria-label="CVJ, ir a Inicio">${icono('logo', { tam: 30, color: 'var(--acento)' })}<span>CVJ</span></a>
    <button type="button" class="barra-plegar barra-solo-escritorio" data-lateral-plegar aria-label="Desplegar la barra">${icono('menu', { tam: 22 })}</button>
    <label class="barra-buscar">${icono('buscar', { tam: 18, color: 'var(--texto-2)' })}<input type="search" data-buscar-global placeholder="Buscar un juego" autocomplete="off" aria-label="Buscar un juego"><kbd>/</kbd></label>
    <a class="barra-fab barra-escritorio" href="#valorar" data-ruta="valorar" aria-label="Valorar un juego" title="Valorar">${icono('mas', { tam: 26, color: 'var(--sobre-acento)' })}<span class="barra-fab-texto">Valorar</span></a>
  ` + barraMovil()
    + grupo('Principal', [tab('inicio', 'Inicio', 'inicio'), tab('buscar', 'Buscar', 'buscar'), tab('rankings', 'Rankings', 'rankings'), tab('columnas', 'Columnas', 'columnas'), tab('avisos', 'Avisos', 'aviso')])
    + (cfgBarra.conCp() ? grupo('Portales', [tab('cp', 'CP', 'cp', '<i class="cp-punto-nuevo" data-cp-nuevo hidden></i>').replace('barra-tab ', 'barra-tab barra-cp-lateral ')]) : '')
    + grupo('Tu perfil', [tab('perfil', 'Perfil', 'perfil'), tab('tierlist', 'Tier list', 'trofeo'), tab('cifras', 'Estadísticas', 'diana'), tab('biblioteca', 'Biblioteca', 'monitor')])
    + grupo('El grupo', [tab('soyese', 'Soy ese', 'pacto'), tab('propuestas', 'Propuestas', 'urna'), tab('cementerio', 'Cementerio', 'lapida'), tab('eventos', 'Eventos pasados', 'trofeo')])
    + `<button type="button" class="barra-tab barra-solo-escritorio barra-ajustes" data-abrir-ajustes="ajustes" title="Ajustes">${icono('ajustes', { tam: 22 })}<span>Ajustes</span></button>`;
}

// Buscador de la barra lateral (escritorio): lo que se escribe va al buscador de la app.
// El texto (y el cursor) pasan al buscador de la pantalla Buscar en cuanto existe, y se
// sigue escribiendo ahí. Si se teclea deprisa mientras se abre, va siempre lo último.
let textoPendiente = null;
function pasarABuscar() {
  const q = document.getElementById('q');
  if (!q || textoPendiente == null) return false;
  const texto = textoPendiente;
  textoPendiente = null;
  q.value = texto;
  q.dispatchEvent(new Event('input', { bubbles: true }));
  q.focus();
  q.setSelectionRange(texto.length, texto.length);
  const g = barra.querySelector('[data-buscar-global]');
  if (g) g.value = '';
  return true;
}
function alBuscarGlobal(texto) {
  const esperando = textoPendiente != null;
  textoPendiente = texto;
  if (location.hash.startsWith('#buscar') && pasarABuscar()) return;
  if (esperando) return; // ya hay una espera en marcha: se llevará el último texto
  const intentar = (n = 0) => { if (!pasarABuscar() && n < 60) requestAnimationFrame(() => intentar(n + 1)); };
  if (!location.hash.startsWith('#buscar')) {
    window.addEventListener('hashchange', () => requestAnimationFrame(() => intentar()), { once: true });
    location.hash = '#buscar';
  } else intentar();
}
barra.addEventListener('input', (e) => { if (e.target.matches('[data-buscar-global]')) alBuscarGlobal(e.target.value); });
barra.addEventListener('keydown', (e) => {
  if (!e.target.matches('[data-buscar-global]')) return;
  if (e.key === 'Escape') { e.target.value = ''; e.target.blur(); }
  if (e.key === 'Enter') alBuscarGlobal(e.target.value);
});
// Teclado de escritorio: "/" enfoca el buscador (el de la barra lateral si se ve).
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.('input, textarea, select, [contenteditable="true"]') || document.body.classList.contains('hoja-abierta')) return;
  const global = barra.querySelector('[data-buscar-global]');
  e.preventDefault();
  if (global && global.offsetParent !== null) { global.focus(); global.select(); return; }
  if (location.hash.startsWith('#buscar')) { document.getElementById('q')?.focus(); return; }
  window.addEventListener('hashchange', () => requestAnimationFrame(() => document.getElementById('q')?.focus()), { once: true });
  location.hash = '#buscar';
});

/**
 * El acento de toda la app: el mío o, en el perfil de otro y lo que cuelga de él (su tier
 * list, sus estadísticas, su columna y sus entradas), el suyo. Aquí y en ningún otro sitio.
 */
function fijarAcentoDeRuta() {
  const { ruta, params } = leerRuta();
  const yo = usuarioActual()?.id;
  let dueno = null;
  if (ruta === 'perfil' || ruta === 'estadisticas') dueno = params[0] || null;
  else if (ruta === 'columna') dueno = datos.columna(params[0])?.usuario_id ?? null;
  else if (ruta === 'entrada') dueno = datos.entrada(params[0])?.usuario_id ?? null;
  else if (ruta === 'cp' && params[0] === 'perfil') dueno = params[1] && params[1] !== 'tiers' ? params[1] : null; // su sala de CP
  // El que tiene elegido en su Apariencia; si nunca ha elegido, el de la app (nunca el mío).
  acentoVisitado(dueno && dueno !== yo ? datos.usuario(dueno)?.acento || ACENTO_DEFECTO : null);
}

// ---------------------------------------------------------------------------
// CP: de dónde se entró, para que "‹ CVJ" vuelva justo ahí (y no se apile historial)
// ---------------------------------------------------------------------------
let ultimaRutaCvj = '#inicio';
function guardarEntradaCp() {
  const e = { prof: history.state?.cvjProf ?? null, origen: ultimaRutaCvj };
  try { sessionStorage.setItem('cvj.cp.entrada', JSON.stringify(e)); sessionStorage.setItem('cvj.cp.recien', '1'); } catch { /* nada */ }
}
function salirDeCp() {
  let e = null;
  try { e = JSON.parse(sessionStorage.getItem('cvj.cp.entrada') || 'null'); } catch { /* nada */ }
  const p = history.state?.cvjProf;
  // La primera pantalla de CP está en la profundidad e.prof; la de CVJ de antes, justo detrás.
  if (e && typeof p === 'number' && typeof e.prof === 'number' && e.prof > 0 && p >= e.prof) history.go(-(p - e.prof + 1));
  else location.hash = e?.origen && !e.origen.startsWith('#cp') ? e.origen : '#inicio';
}
document.addEventListener('click', (e) => {
  if (!e.target.closest?.('[data-cp-salir]')) return;
  e.preventDefault();
  salirDeCp();
});

function marcarBarra(ruta, params) {
  // Perfil propio, sus tiers y estadísticas marcan "Perfil"; los de otros, nada.
  const yo = usuarioActual()?.id;
  let activa = ruta;
  if (ruta === 'perfil' || ruta === 'estadisticas') activa = !params[0] || params[0] === yo ? 'perfil' : '';
  if (ruta === 'columna' || ruta === 'entrada' || ruta === 'escribir') activa = 'columnas';
  if (ruta === 'perfil' && params[1] === 'biblioteca' && (!params[0] || params[0] === yo) && cfgBarra.principales().includes('biblioteca')) activa = 'biblioteca';
  for (const a of barra.querySelectorAll('[data-ruta]')) {
    const on = a.dataset.ruta === activa;
    a.classList.toggle('activa', on);
    if (on) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  colocarIndicador();
}

// ---------------------------------------------------------------------------
// Rutas
// ---------------------------------------------------------------------------
function leerRuta() {
  const [ruta, ...params] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');
  return { ruta: RUTAS[ruta] ? ruta : 'inicio', params };
}

// Al llegar desde un aviso: resaltar el sitio exacto (la reseña, la lápida...).
function irAlDestacado() {
  let hay = null;
  try { hay = sessionStorage.getItem('cvj.destacar'); } catch { /* nada */ }
  if (hay) import('./avisos.js').then((m) => m.destacarPendiente());
}
// Esquina de arriba a la derecha (solo escritorio, css/escritorio.css): los avisos con su
// contador y mi avatar, como la cabecera de Inicio en el móvil, en todas las pantallas.
const esquina = document.createElement('div');
esquina.className = 'esquina';
esquina.hidden = true;
document.body.appendChild(esquina);
const enMiPerfil = (yo) => montada?.ruta === 'biblioteca' || (montada?.ruta === 'perfil' && (!montada.params?.[0] || montada.params[0] === yo.id));
function pintarContadorAvisos() {
  const yo = usuarioActual();
  // Sin sesión (entrar, difunto, enlace de llamada sin sesión): nada.
  esquina.hidden = !yo || !montada?.ruta || montada.ruta === 'cp';
  if (esquina.hidden) { esquina.innerHTML = ''; esquina.__html = ''; return; }
  const n = datos.notificaciones().filter((x) => x.usuario_id === yo.id && !x.leida).length;
  for (const b of barra.querySelectorAll('[data-avisos-contador]')) { b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); }
  // CP: punto dorado (móvil) y número (barra lateral) con las novedades sin leer.
  const ncp = cpNuevos();
  for (const p of barra.querySelectorAll('[data-cp-nuevo]')) p.hidden = !ncp;
  const html = `
    <a class="cabecera-avisos" href="#buscar" aria-label="Buscar un juego">${icono('buscar', { tam: 22, color: 'currentColor' })}</a><a class="cabecera-avisos esquina-avisos" href="#avisos" data-ruta="avisos" aria-label="Avisos${n ? `: ${n} sin leer` : ''}">
      ${icono('aviso', { tam: 24, color: 'currentColor' })}
      ${n ? `<b class="avisos-contador">${n > 99 ? '99+' : n}</b>` : ''}
    </a>${enMiPerfil(yo)
    // En mi perfil ya estoy: Ajustes ocupa el sitio del avatar.
    ? `<a class="cabecera-avisos" href="#editar-perfil" aria-label="Editar perfil">${icono('editar', { tam: 22, color: 'currentColor' })}</a><button type="button" class="cabecera-avisos" data-abrir-ajustes="ajustes" aria-label="Ajustes">${icono('ajustes', { tam: 22, color: 'currentColor' })}</button>`
    : avatar(datos.usuario(yo.id) ?? yo, 40, '#perfil')}`;
  if (esquina.__html !== html) { esquina.innerHTML = html; esquina.__html = html; }
}

function repintarBarra() {
  pintarBarra();
  if (montada?.ruta) {
    marcarBarra(montada.ruta, montada.params ?? []);
    const con = conBarraEn(montada.ruta);
    barra.hidden = !con;
    document.body.classList.toggle('sin-barra', !con);
  }
  pintarContadorAvisos();
}
window.addEventListener('cvj:barra', repintarBarra);

let turnoMontar = 0;
/** Dentro o fuera de CP: su sala (fondo, colores y barra del sistema) o la apariencia de siempre. */
function marcarCp(dentro) {
  const raiz = document.documentElement;
  if (dentro === raiz.hasAttribute('data-cp')) return;
  raiz.toggleAttribute('data-cp', dentro);
  if (dentro) prefsCp.aplicar();
  else { prefsCp?.quitar(); colorSistemaCvj(); }
  aplicarIcono(); // el de la pestaña: el de CP dentro, el de CVJ fuera
}
async function montar(cargar, contexto, conBarra, scroll = 0, retraso = 0) {
  // La pantalla anterior se queda hasta que llega el código de la nueva (la primera vez).
  const turno = ++turnoMontar;
  let modulo;
  try {
    // Con telón (entrar o salir de CP): el cambio, cuando la pantalla ya está tapada.
    [modulo] = await Promise.all([cargar(), retraso ? new Promise((ok) => setTimeout(ok, retraso)) : null]);
  } catch (e) {
    console.error(e);
    if (turno === turnoMontar) import('./ui.js').then((m) => m.aviso('No se ha podido abrir. Revisa la conexión.'));
    return;
  }
  if (turno !== turnoMontar) return; // se ha ido a otra pantalla mientras tanto
  marcarCp(contexto?.ruta === 'cp');
  guardarFoto();
  // La que se deja: si es una pestaña principal, se queda montada y oculta.
  if (actual) {
    if (actual.clave && contexto?.ruta) {
      actual.scrollY = window.scrollY;
      actual.pantalla.hidden = true;
      actual.pantalla.classList.add('vuelta'); // al volver, sin animación de entrada
      vivas.set(actual.clave, actual);
    } else desmontar(actual);
    actual = null;
  }
  if (!contexto?.ruta) olvidarPestanas(); // entrar, difunto: sin nada de la sesión anterior
  seleccion?.alCambiarPantalla();
  montada = { ruta: contexto?.ruta, params: contexto?.params };
  pintarContadorAvisos();
  barra.hidden = !conBarra;
  document.body.classList.toggle('sin-barra', !conBarra);

  const clave = esPestana(contexto) ? contexto.ruta : null;
  const viva = clave ? vivas.get(clave) : null;
  if (viva) {
    // Ya montada: se enseña tal cual (sus datos se han ido actualizando sin repintar de más).
    vivas.delete(clave);
    actual = viva;
    viva.pantalla.hidden = false;
    window.scrollTo(0, scroll || viva.scrollY || 0);
    // Buscar tocando su botón (no deslizando): el teclado, como al entrar la primera vez.
    if (clave === 'buscar' && document.documentElement.dataset.llegada !== 'deslizar') {
      const q = viva.pantalla.querySelector('#q');
      if (q && !q.value) q.focus({ preventScroll: true });
    }
    window.dispatchEvent(new Event('cvj:pantalla'));
    irAlDestacado();
    return;
  }

  const pantalla = document.createElement('div');
  pantalla.className = 'pantalla';
  vista.appendChild(pantalla);
  const r = modulo.render(pantalla, contexto);
  actual = { pantalla, limpiar: typeof r === 'function' ? r : null, clave };
  window.scrollTo(0, scroll);
  // Al volver: lo que se pinta un poco después (imágenes, datos) puede cambiar la altura.
  if (scroll) for (const ms of [50, 200, 500]) setTimeout(() => { if (window.scrollY < scroll - 2) window.scrollTo(0, scroll); }, ms);
  // Ya está pintada (deslizar.js quita la capa de la vecina cuando llega esto).
  window.dispatchEvent(new Event('cvj:pantalla'));
  irAlDestacado();
  cargarSegundoPlano();
}

function navegar() {
  const usuario = usuarioActual();

  // El enlace de confirmación (reanimar / proponer): con o sin sesión, sin nada del grupo.
  const llamada = location.hash.match(/^#llamada\/([0-9a-f]{20,64})$/i);
  if (llamada) {
    montar(pantallaLlamada, { token: llamada[1].toLowerCase(), alSalir: () => { corregirRuta(location.pathname + location.search); navegar(); } }, false);
    document.title = 'CVJ · Te llaman';
    return;
  }

  if (!usuario) {
    if (location.hash) corregirRuta(location.pathname + location.search);
    const difunto = difuntoGuardado();
    if (difunto) {
      montar(pantallaDifunto, { difunto, alEntrar, alOtro: navegar }, false);
      document.title = 'CVJ · Más allá';
      return;
    }
    montar(login, { alEntrar, alDifunto: navegar }, false);
    document.title = 'CVJ · Entrar';
    return;
  }

  iniciarDatos();
  // La primera vez que se entra en CP se descarga lo suyo (después, al momento).
  if (!telon && /^#cp(\/|$)/.test(location.hash)) {
    const pedido = location.hash;
    cargarCp().then(() => { if (location.hash === pedido) navegar(); }, () => {
      import('./ui.js').then((m) => m.aviso('No se ha podido abrir CP. Revisa la conexión.'));
      if (location.hash !== pedido) return;
      if (montada?.ruta) history.back(); else location.hash = '#inicio';
    });
    return;
  }
  const scroll = anotarNavegacion();
  const { ruta, params } = leerRuta();
  if (ruta !== 'juego') import('./galeria.js').then((m) => { if (!m.esFicha(location.hash)) m.olvidarGaleria(); });
  const pedida = location.hash.replace(/^#\/?/, '').split('/')[0];
  if (pedida !== ruta) corregirRuta(`#${ruta}`);
  // Título por defecto; las pantallas con nombre propio lo cambian al pintarse.
  const TITULOS = { 'editar-perfil': 'Editar perfil', eventos: 'Eventos pasados', tierlist: 'Tier list', cifras: 'Estadísticas', cp: 'Críticas de Películas' };
  document.title = `${ruta === 'cp' ? 'CP' : 'CVJ'} · ${TITULOS[ruta] ?? ruta[0].toUpperCase() + ruta.slice(1)}`;
  // Entrar en CP o salir de él: el telón (dentro de CP, y en CVJ, sin animación).
  const antes = montada?.ruta;
  let retraso = 0;
  if (ruta === 'cp' && antes && antes !== 'cp') {
    guardarEntradaCp();
    retraso = telon.cambio();
    telon.entrar();
  } else if (ruta !== 'cp' && antes === 'cp') {
    retraso = telon.cambio();
    telon.salir();
  }
  if (ruta !== 'cp') ultimaRutaCvj = location.hash || '#inicio';
  montar(RUTAS[ruta], { ruta, params, alSalir }, conBarraEn(ruta), scroll, retraso);
  // Lo que se abre para ver o responder algo: con lo del servidor, no con lo de hace un minuto.
  if (['avisos', 'propuestas', 'cementerio', 'evento', 'perfil'].includes(ruta) && datos.datosFrescos()) datos.refrescarYa();
  marcarBarra(ruta, params);
  fijarAcentoDeRuta();
}

// ---------------------------------------------------------------------------
// Sesión
// ---------------------------------------------------------------------------
function alEntrar(usuario) {
  aplicarAcento(usuario.acento);
  corregirRuta('#inicio');
  navegar();
}

function alSalir() {
  salir();
  plataformas().then(([psn, xbox, steam]) => { psn.olvidar(); xbox.olvidar(); steam.olvidar(); });
  escuchar(null);
  datos.borrarCache();
  datosIniciados = false;
  aplicarAcento(null);
  olvidarApariencia();
  corregirRuta(location.pathname + location.search);
  navegar();
}

let revisando = false;
function revisarPlataformas() {
  if (revisando) return;
  revisando = true;
  enCalma(() => plataformas().then(([psn, xbox, steam, igdb]) => {
    revisando = false;
    if (!usuarioActual()) return;
    psn.revisarAutomatico();
    xbox.revisarAutomatico();
    xbox.revisarHoras();
    steam.revisarAutomatico();
    // Biblioteca sincronizada con reglas antiguas: recalcularla una vez con las nuevas.
    psn.revisarReproceso();
    // Juegos guardados antes de la migración 005: marcar cuáles son online (una vez).
    igdb.revisarOnline(datos.estado.juegos, () => datos.refrescar());
  }, () => { revisando = false; }), 800);
}

let suscrito = false;
let migrada = false;
let acentoSubido = false;
function iniciarDatos() {
  if (datosIniciados) return;
  datosIniciados = true;
  if (!suscrito) suscrito = !!datos.suscribir(() => {
    aplicarIcono();
    // Si cambian mis datos (nombre, color, acento) en el servidor, actualizarlos aquí.
    const yo = usuarioActual();
    const fresco = yo && datos.usuario(yo.id);
    // Expulsado por el admin: se cierra la sesión y ve su pantalla de difunto (puede apelar).
    // Su identidad se queda en el dispositivo (id y hash): si le reaniman, entra solo.
    if (fresco?.activo === false) { guardarDifunto({ id: yo.id, hash: hashSesion() }); alSalir(); return; }
    // Un color que se quedó solo en este dispositivo (se eligió y no llegó a la cuenta):
    // se sube una vez, para que los demás lo vean en su perfil.
    if (fresco && !fresco.acento && /^#[0-9a-f]{6}$/i.test(yo.acento ?? '') && datos.datosFrescos() && !acentoSubido) {
      acentoSubido = true;
      datos.actualizarUsuario(yo.id, { acento: yo.acento.toUpperCase() }, null);
      return;
    }
    if (fresco && (fresco.acento !== yo.acento || fresco.color !== yo.color || fresco.nombre !== yo.nombre || (fresco.foto_url ?? null) !== (yo.foto_url ?? null))) {
      refrescarUsuario(fresco);
    }
    // Fondo y acento van en la cuenta: si se cambian en otro dispositivo, llegan aquí.
    if (fresco && 'apariencia' in fresco) {
      aplicarApariencia(fresco.apariencia, fresco.acento ?? null);
      // Lo de antes del diseño v2 (tema de este móvil + fondo): se pasa una vez a lo nuevo.
      if (fresco.apariencia?.v !== 2 && datos.datosFrescos() && !migrada) {
        migrada = true;
        datos.actualizarUsuario(yo.id, { apariencia: aparienciaActual() }, null);
      }
    } else if (fresco) aplicarAcento(fresco.acento);
    // Su color puede llegar con los datos (o cambiar mientras estoy en su perfil).
    fijarAcentoDeRuta();
    if (firmaBarra() !== barraPintada) repintarBarra();
    pintarContadorAvisos();
    // "Mientras no estabas": al abrir la app (en la pantalla que sea) y al volver tras un rato.
    if (datos.datosFrescos()) import('./avisos.js').then((m) => m.revisarResumen());
  });
  // Sincronizaciones automáticas: en segundo plano y con datos del servidor (no de la caché).
  datos.cuandoFrescos(revisarPlataformas);
  // "Aquí hay alguien activo" (antiengaño de los enlaces de reanimar y proponer).
  latido(true);
  enCalma(() => escuchar(usuarioActual()?.id), 2500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') latido(); });
  datos.iniciar();
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------
iniciarApariencia();
iniciarInstalacion();
pintarBarra();
iniciarSeleccionTexto();
aplicarAcento(usuarioActual()?.acento);
window.addEventListener('hashchange', navegar);
// "Reconectar" PlayStation (aviso de Inicio): Ajustes abierta en el asistente.
// Sin el menú de pulsación larga del navegador (guardar imagen, abrir enlace...) salvo en
// campos de texto. Las pulsaciones largas propias (menú de la biblioteca) siguen: escuchan
// el mismo evento antes de que llegue aquí.
document.addEventListener('contextmenu', (e) => {
  if (!e.target.closest?.(`input, textarea, select, [contenteditable="true"], ${SELECCIONABLE}`)) e.preventDefault();
});
// Mi avatar de la cabecera de Inicio: SIEMPRE lleva a mi perfil y a Ajustes (aunque Perfil no
// esté en la barra: que nadie se quede sin acceso).
let menuYo = null;
const cerrarMenuYo = () => { menuYo?.remove(); menuYo = null; };
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-menu-yo]');
  const op = e.target.closest('[data-menu-yo-ir]');
  if (op) {
    cerrarMenuYo();
    if (op.dataset.menuYoIr === 'perfil') location.hash = '#perfil';
    else abrirAjustes(alSalir);
    return;
  }
  if (!b) { if (menuYo && !e.target.closest('.menu-yo')) cerrarMenuYo(); return; }
  if (menuYo) { cerrarMenuYo(); return; }
  const r = b.getBoundingClientRect();
  menuYo = document.createElement('div');
  menuYo.className = 'menu-yo';
  menuYo.setAttribute('role', 'menu');
  menuYo.innerHTML = `
    <button type="button" role="menuitem" data-menu-yo-ir="perfil">${icono('perfil', { tam: 20 })}<span>Mi perfil</span></button>
    <button type="button" role="menuitem" data-menu-yo-ir="ajustes">${icono('ajustes', { tam: 20 })}<span>Ajustes</span></button>`;
  menuYo.style.top = `${r.bottom + 8}px`;
  menuYo.style.right = `${Math.max(8, window.innerWidth - r.right)}px`;
  document.body.appendChild(menuYo);
});
window.addEventListener('hashchange', cerrarMenuYo);
window.addEventListener('scroll', cerrarMenuYo, { passive: true });
// "Reintentar" de lo que esperaba a los datos y no han llegado (ui.esperaDatos), en toda la app.
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-reintentar-datos]');
  if (!b) return;
  b.disabled = true;
  datos.reintentarCarga();
});
// "Poner / cambiar foto" (Ajustes, o el perfil de otro si soy admin).
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-foto]');
  const u = b && datos.usuario(b.dataset.foto);
  if (u) import('./foto-perfil.js').then((m) => m.abrirEditorFoto(u));
});
window.addEventListener('cvj:psn-asistente', () => { if (usuarioActual()) abrirAjustes(alSalir, { psn: true }); });
// "Conectar PlayStation, Xbox o Steam" (bienvenida de Inicio): Ajustes en Plataformas.
window.addEventListener('cvj:ajustes-plataformas', () => { if (usuarioActual()) abrirAjustes(alSalir, { plataformas: true }); });
window.addEventListener('cvj:ajustes', () => { if (usuarioActual()) abrirAjustes(alSalir); });
window.addEventListener('cvj:ajustes-cp', () => { if (usuarioActual()) abrirAjustes(alSalir, { cp: true }); });
// Vuelta del inicio de sesión de Steam (?steam=vuelta&openid.…): validar y enseñar el resultado en Ajustes.
if (/[?&]steam=vuelta/.test(location.search)) import('./steam.js').then((m) => m.revisarVuelta()?.then(() => { if (usuarioActual()) abrirAjustes(alSalir, { steam: true }); }));
// Refresco en segundo plano: al volver a la app y cada minuto mientras se ve.
// Si no ha cambiado nada, datos.js no repinta.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && usuarioActual()) {
    if (!datos.estado.cargadoEn) { datos.refrescar(); return; }
    alDia(); // el móvil corta el canal en segundo plano
    if (datosIniciados) escuchar(usuarioActual().id);
  }
});
setInterval(() => {
  if (document.visibilityState === 'visible' && usuarioActual() && datosIniciados) datos.refrescar();
}, REFRESCO_MS);
// La caché se lee mientras llega el resto de la app: se pinta ya con datos, sin esqueleto.
// Sin ruta: la pestaña elegida para abrir la app (Ajustes → Barra de navegación).
// "Pestaña al abrir la app": al ABRIRLA (no al recargar ni al volver atrás) sin un enlace
// concreto. La app instalada abría siempre start_url "./#inicio" (y en iOS la que se guardó al
// instalarla), así que "#inicio" también cuenta como "sin enlace". La configuración ya está:
// la copia de la cuenta en IndexedDB (alArrancar) o la de este dispositivo ("cvj.barra").
function alAbrirSinEnlace() {
  const tipo = performance.getEntriesByType?.('navigation')?.[0]?.type ?? 'navigate';
  if (tipo === 'reload' || tipo === 'back_forward') return false;
  const ruta = location.hash.replace(/^#\/?/, '');
  return !ruta || ruta === 'inicio';
}
const abrirSinEnlace = alAbrirSinEnlace();
(usuarioActual() ? datos.alArrancar() : Promise.resolve()).then(() => {
  if (usuarioActual() && abrirSinEnlace) {
    const ini = cfgBarra.config().inicio;
    if (ini && ini !== 'inicio') corregirRuta(`#${ini}`);
  }
  navegar();
});
