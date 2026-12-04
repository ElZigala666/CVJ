// "Descubrir" de la Cartelera: filas de pósters de TMDB, como en una plataforma de streaming.
//  · Cada fila se pide cuando está a punto de verse (observar) y, al llegar a su final, sigue con la
//    página siguiente. Debajo, "Más por descubrir": filas por género que van saliendo al bajar.
//  · Las respuestas se guardan unas horas: en el servidor (cp_cache) y en este dispositivo.
import { icono } from '../icons.js';
import { avatar, chipLetra } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import { usuarioActual } from '../sesion.js';
import * as datos from './datos.js';
import * as tmdb from './tmdb.js';
import { marcas } from './marcar.js';
import { vestir } from './titulos.js';
import { esc, poster, rutaMedio, tituloSeccion, visto, ESTADOS } from './ui.js';

const CLAVE = 'cvj.cp.filas.v1';
const HORAS = 4 * 3600000;
const MAX_GUARDADAS = 24;
const MAX_PAGINAS = 6;
const TANDA = 3; // filas de género que se añaden cada vez

export const ES_DESCUBRIR = (id) => id.startsWith('d_');
const FIJAS = {
  d_tendencias: ['Tendencias esta semana', { fila: 'tendencias' }],
  d_cines: ['En cines', { fila: 'cines' }],
  d_series: ['Series del momento', { fila: 'series' }],
  d_estrenos: ['Próximos estrenos', { fila: 'estrenos' }],
  d_mejores: ['Mejor valoradas de siempre', { fila: 'mejores' }],
};

// clave → { lista, pagina, paginas, en, cargando, error }
const filas = new Map();
try {
  for (const [k, v] of Object.entries(JSON.parse(localStorage.getItem(CLAVE) || '{}'))) if (Date.now() - v.en < HORAS) filas.set(k, v);
} catch { /* nada */ }
const vestirFilas = () => { for (const f of filas.values()) for (const m of f.lista ?? []) vestir(m); };
vestirFilas();
window.addEventListener('cvj:cp-titulos', () => { vestirFilas(); avisar(); });
function guardar() {
  try {
    // Solo la primera página de cada fila: lo justo para pintar al abrir.
    const l = [...filas].filter(([, f]) => f.lista.length && f.en).slice(-MAX_GUARDADAS)
      .map(([k, f]) => [k, { lista: f.lista.slice(0, 20), pagina: 1, paginas: f.paginas, en: f.en }]);
    localStorage.setItem(CLAVE, JSON.stringify(Object.fromEntries(l)));
  } catch { /* sin sitio: da igual */ }
}

let avisar = () => {};
const claveDe = (op) => Object.values(op).join(':');

async function cargar(op, masPaginas = false) {
  const k = claveDe(op);
  let f = filas.get(k);
  if (f?.cargando || (f?.en && Date.now() - f.en < HORAS && !masPaginas)) return;
  if (masPaginas && (!f?.en || f.pagina >= Math.min(f.paginas, MAX_PAGINAS))) return;
  // Caducada: se enseña lo que había mientras llega lo nuevo.
  f = { ...(f ?? { lista: [], pagina: 0, paginas: 1, en: 0 }), cargando: true, error: false };
  filas.set(k, f);
  avisar();
  try {
    const pagina = masPaginas ? f.pagina + 1 : 1;
    const r = await tmdb.fila({ ...op, pagina });
    const ya = new Set(masPaginas ? f.lista.map((m) => m.id) : []);
    const nuevas = r.resultados.filter((m) => !ya.has(m.id) && ya.add(m.id)).map(({ sinopsis, ...m }) => m);
    filas.set(k, { lista: masPaginas ? [...f.lista, ...nuevas] : nuevas, pagina, paginas: r.paginas, en: Date.now() });
    if (!masPaginas) guardar();
  } catch {
    // Con algo que enseñar, se vuelve a probar a los 5 minutos.
    filas.set(k, { ...f, cargando: false, error: !f.lista.length, en: f.lista.length ? Date.now() - HORAS + 300000 : 0 });
  }
  avisar();
}

// ---------------------------------------------------------------------------
// "Porque viste…": de lo que más me ha gustado, distinto cada día
// ---------------------------------------------------------------------------
function gustadas() {
  const uid = usuarioActual()?.id;
  const l = datos.valoracionesDeUsuario(uid).filter((v) => visto(v) && (v.favorita || Number(v.nota ?? 0) >= 7.5) && datos.medio(v.medio_id))
    .sort((a, b) => (b.favorita - a.favorita) || Number(b.nota ?? 0) - Number(a.nota ?? 0) || a.medio_id.localeCompare(b.medio_id)).slice(0, 15);
  const giro = l.length ? Math.floor(Date.now() / 86400000) % l.length : 0;
  return [...l.slice(giro), ...l.slice(0, giro)].map((v) => datos.medio(v.medio_id));
}
// Elegidas una vez por visita a la app (que no cambien al marcar cosas) y sin lo que ya había visto.
let elegidas = null;
let vistasAntes = null;
function porque(n) {
  if (!elegidas?.length) {
    if (datos.estadoCarga() !== 'frescos' && !datos.hayDatos()) return null;
    elegidas = gustadas().map((m) => ({ id: m.id, titulo: m.titulo }));
    vistasAntes = new Set(datos.valoracionesDeUsuario(usuarioActual()?.id).filter(visto).map((v) => v.medio_id));
  }
  return elegidas[n] ?? null;
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------
const LARGO = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const DIA = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });

function textoFecha(m, fila) {
  if (!m.fecha) return m.anio ?? '';
  const d = new Date(`${m.fecha}T12:00:00`);
  const dias = (d - Date.now()) / 86400000;
  if (fila === 'estrenos') return dias > 45 ? LARGO.format(d).replace(' de ', ' ').replace(/^./, (c) => c.toUpperCase()) : DIA.format(d);
  return dias > 0 ? DIA.format(d) : `Desde el ${DIA.format(d)}`;
}

function cartel(m, k, op, ancho = 100) {
  if (!datos.medio(m.id)) datos.recordarMedio(m);
  const yo = usuarioActual()?.id;
  const x = datos.medio(m.id) ?? m;
  const mia = datos.miValoracion(yo, m.id);
  const otros = datos.valoracionesDe(m.id).filter((v) => v.usuario_id !== yo && visto(v) && datos.cpActivo(v.usuario_id));
  const tengo = mia?.estado ? `<span class="cp-desc-tengo">${icono(ESTADOS[mia.estado].icono, { tam: 13, color: 'currentColor' })}${mia.nota != null ? `${formatearNota(mia.nota)} ${chipLetra(notaALetra(mia.nota), 'mini')}` : ESTADOS[mia.estado].texto}</span>` : '';
  const u = otros.length ? datos.usuario(otros[0].usuario_id) : null;
  const grupo = u ? `<span class="cp-desc-grupo" aria-label="${otros.length === 1 ? `La ha visto ${esc(u.nombre)}` : `La han visto ${otros.length} del grupo`}">${avatar(u, 16)}<b>${otros.length > 1 ? `+${otros.length - 1}` : esc(u.nombre)}</b></span>` : '';
  const pie = ['cines', 'estrenos'].includes(op.fila) ? textoFecha(m, op.fila) : '';
  return `
    <a class="cp-quiero cp-cartel cp-desc" href="${rutaMedio(x)}" data-k="${esc(k)}-${esc(m.id)}" data-sel="${esc(m.id)}" style="--w:${ancho}px" aria-label="${esc(x.titulo)}">
      ${poster(x, { ancho, clase: 'cp-poster-quiero', franja: true })}
      ${marcas(x, { clase: 'en-poster' })}
      ${grupo}
      ${tengo || pie ? `<span class="cp-quiero-pie">${tengo || `<small>${pie}</small>`}</span>` : ''}
    </a>`;
}

const HUECOS = `<span class="cp-quiero cp-desc-hueco" aria-hidden="true"></span>`.repeat(5);

const DE_TIPO = { cines: 'pelicula', series: 'serie' };
function htmlFila(titulo, op, tipo = 'todo', { ancho = op.fila === 'porque' ? 128 : 100, extra = null, sub = '' } = {}) {
  const suyo = op.tipo ?? DE_TIPO[op.fila];
  if (tipo !== 'todo' && suyo && suyo !== tipo) return '';
  const k = claveDe(op);
  const f = filas.get(k);
  const lista = (f?.lista ?? []).filter((m) => op.fila !== 'porque' || (m.id !== op.id && !vistasAntes?.has(m.id))).filter((m) => tipo === 'todo' || m.tipo === tipo);
  if (f?.en && !f.cargando && !lista.length) return ''; // no hay nada que enseñar
  return `
    <section class="cp-seccion cp-fila-carteles cp-desc-fila" data-k="desc-${esc(k)}" data-desc="${esc(JSON.stringify(op))}">
      ${tituloSeccion(titulo, { extra: extra ?? `<a class="cp-mas" href="#cp/fila/${encodeURIComponent(k)}">Más ›</a>` })}
      ${sub ? `<p class="cp-desc-sub">${sub}</p>` : ''}
      ${f?.error ? `<p class="cp-pista">No se ha podido cargar. <button type="button" class="enlace-discreto" data-desc-otra="${esc(k)}">Reintentar</button></p>`
        : `<div class="cp-carrusel" data-scroll="desc-${esc(k)}" data-lista>${lista.length ? lista.map((m) => cartel(m, k, op, ancho)).join('') + (f.cargando ? HUECOS : '') : HUECOS}</div>`}
    </section>`;
}

/** Una de las filas que se ordenan en Ajustes de CP. */
export function htmlSeccion(id, tipo = 'todo') {
  if (id === 'd_porque') {
    const p = porque(0);
    return p ? htmlFila(`Porque viste ${p.titulo}`, { fila: 'porque', id: p.id }, tipo, { sub: 'A partir de lo que tú has puntuado alto' }) : '';
  }
  return FIJAS[id] ? htmlFila(...FIJAS[id], tipo) : '';
}

/** "Fuera del grupo" (Cartelera): las tendencias, con el paso a Descubrir. */
export const htmlFuera = (extra) => htmlFila('Fuera del grupo', { fila: 'tendencias' }, 'todo', { ancho: 96, extra, sub: '' });

// "Más": una fila entera (#cp/fila/{clave}), con más páginas al bajar.
function opDe(k) {
  const [fila, a, b] = String(k).split(':');
  if (fila === 'porque' && /^[ps]\d+$/.test(a ?? '')) return { fila, id: a };
  if (fila === 'genero' && ['pelicula', 'serie'].includes(a) && /^\d+$/.test(b ?? '')) return { fila, tipo: a, genero: Number(b) };
  return Object.values(FIJAS).find(([, op]) => op.fila === fila)?.[1] ?? null;
}
export function tituloDe(k) {
  const op = opDe(k);
  if (!op) return 'Descubrir';
  if (op.fila === 'porque') return `Porque viste ${datos.medio(op.id)?.titulo ?? '…'}`;
  if (op.fila === 'genero') return `${op.tipo === 'serie' ? 'Series' : 'Cine'}${generos ? `: ${generos[op.tipo].find((g) => g.id === op.genero)?.nombre ?? ''}` : ''}`;
  return Object.values(FIJAS).find(([, x]) => x.fila === op.fila)[0];
}
export function htmlRejilla(clave) {
  const op = opDe(clave);
  if (!op) return '<p class="cp-pista cp-hueco-texto">Esta fila no existe.</p>';
  const k = claveDe(op);
  const f = filas.get(k);
  const lista = f?.lista ?? [];
  const fin = f?.en && f.pagina >= Math.min(f.paginas, MAX_PAGINAS);
  return `
    <section class="cp-desc-rejilla" data-desc="${esc(JSON.stringify(op))}" data-k="rej-${esc(k)}">
      <div class="cp-rejilla-v2" data-lista>${lista.length ? lista.map((m) => cartel(m, k, op, 110)).join('') : f?.error || f?.en ? '' : HUECOS}</div>
    </section>
    ${f?.error ? `<p class="cp-pista cp-desc-fin">No se ha podido cargar. <button type="button" class="enlace-discreto" data-rej-otra="${esc(k)}">Reintentar</button></p>`
      : f?.en && !lista.length ? '<p class="cp-pista cp-desc-fin">Nada por aquí.</p>'
      : !fin && lista.length ? `<p class="cp-pista cp-desc-fin" data-rej-mas="${esc(k)}" data-k="rej-mas">Cargando más…</p>` : ''}`;
}

// Más por descubrir: las filas de género, de las que más veo a las que menos, y otros "Porque viste".
let generos = null;
let cuantas = 0;
let fallo = false;
function filasDeMas(sinPorque) {
  if (!generos) return [];
  const uid = usuarioActual()?.id;
  const veo = new Map();
  for (const v of datos.valoracionesDeUsuario(uid)) for (const g of datos.medio(v.medio_id)?.generos ?? []) veo.set(g, (veo.get(g) ?? 0) + 1);
  const l = [...generos.pelicula.map((g) => ({ g, tipo: 'pelicula', t: `Cine: ${g.nombre}` })), ...generos.serie.map((g) => ({ g, tipo: 'serie', t: `Series: ${g.nombre}` }))]
    .sort((a, b) => (veo.get(b.g.nombre) ?? 0) - (veo.get(a.g.nombre) ?? 0))
    .map((x) => [x.t, { fila: 'genero', tipo: x.tipo, genero: x.g.id }]);
  // Cada cuatro, otro título que me gustó.
  if (!sinPorque) for (let n = 1; n <= 4; n++) { const p = porque(n); if (p) l.splice(n * 4 - 1, 0, [`Porque viste ${p.titulo}`, { fila: 'porque', id: p.id }]); }
  return l;
}
let ordenMas = null; // fijo mientras la app está abierta
export function htmlMas(sinPorque, tipo = 'todo') {
  if (generos && !ordenMas) ordenMas = filasDeMas(sinPorque);
  const l = ordenMas ?? [];
  const quedan = !generos || cuantas < l.length;
  return `
    ${cuantas ? `<h2 class="cp-desc-cab" data-k="desc-mas-t">Más por descubrir</h2>` : ''}
    ${l.slice(0, cuantas).map((x) => htmlFila(...x, tipo)).join('')}
    ${fallo ? '<p class="cp-pista cp-desc-fin">No se ha podido cargar más. <button type="button" class="enlace-discreto" data-desc-mas>Reintentar</button></p>'
      : quedan ? '<p class="cp-pista cp-desc-fin" data-desc-fin data-k="desc-fin">Cargando más…</p>' : '<p class="cp-pista cp-desc-fin" data-k="desc-fin">Eso es todo. Vete a ver algo.</p>'}`;
}
function masFilas() {
  if (!generos) {
    tmdb.generos().then((g) => { generos = g; cuantas = TANDA; fallo = false; avisar(); }).catch(() => { fallo = true; avisar(); });
    return;
  }
  cuantas += TANDA;
  avisar();
}

/**
 * Vigila la Cartelera: pide cada fila al acercarse, sigue las que llegan a su final y añade más al
 * bajar. repintar: volver a pintar. → { mirar (tras cada pintado), quitar }
 */
export function observar(el, repintar) {
  avisar = repintar;
  const io = new IntersectionObserver((es) => {
    for (const e of es) {
      if (!e.isIntersecting || !e.target.isConnected) continue;
      io.unobserve(e.target);
      if (e.target.matches('[data-desc-fin]')) masFilas();
      else if (e.target.dataset.rejMas) cargar(opDe(e.target.dataset.rejMas), true);
      else if (e.target.dataset.desc) cargar(JSON.parse(e.target.dataset.desc));
    }
  }, { rootMargin: '500px 0px' });
  const alDeslizar = (e) => {
    const c = e.target;
    const s = c.closest?.('[data-desc]');
    if (s && c.scrollLeft + c.clientWidth > c.scrollWidth - 500) cargar(JSON.parse(s.dataset.desc), true);
  };
  const clic = (e) => {
    if (e.target.closest('[data-desc-mas]')) { fallo = false; masFilas(); repintar(); return; }
    const r = e.target.closest('[data-rej-otra]');
    if (r) { cargar(opDe(r.dataset.rejOtra)); return; }
    const b = e.target.closest('[data-desc-otra]');
    if (b) cargar(JSON.parse(b.closest('[data-desc]').dataset.desc));
  };
  el.addEventListener('scroll', alDeslizar, true);
  el.addEventListener('click', clic);
  return {
    mirar() {
      io.disconnect();
      for (const x of el.querySelectorAll('[data-rej-mas]')) if (!filas.get(x.dataset.rejMas)?.cargando) io.observe(x);
      for (const x of el.querySelectorAll('[data-desc], [data-desc-fin]')) {
        const f = x.dataset.desc ? filas.get(claveDe(JSON.parse(x.dataset.desc))) : null;
        if (!x.dataset.desc || !f || (!f.cargando && !f.error && Date.now() - f.en >= HORAS)) io.observe(x);
      }
    },
    quitar() { io.disconnect(); avisar = () => {}; el.removeEventListener('scroll', alDeslizar, true); el.removeEventListener('click', clic); },
  };
}
