// La tier list de CP con el componente de CVJ (js/vistas-perfil.js): vistas compacta y completa,
// orden manual (usuarios.cp_tiers_orden) con "Ordenar por…" y compartir como imagen. Películas
// y series juntas; la franja dorada marca las series. Lista: 'cp:{usuario}:{todo|pelicula|serie}'.
// Solo lo que cuenta (cp_valoraciones.cuenta_ranking, por defecto sí). En MI tier list:
//  · la bandeja "Vistas sin nota": arrastrar un póster a un rango le pone esa letra (su nota
//    equivalente) y lo coloca ahí (pulsación larga en táctil; con ratón, arrastrar sin más);
//  · en Ordenar, llevar un póster a otro rango cambia su nota, con confirmación (solo en CP).
import { usuarioActual } from '../sesion.js';
import { aviso } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { LETRAS, notaALetra, formatearNota, letraANota } from '../notas.js';
import { registrarFuenteTiers, htmlTiersFuente } from '../vistas-perfil.js';
import * as datos from './datos.js';
import { urlPoster } from './tmdb.js';
import { esc, rutaMedio, colorBloque } from './ui.js';

const partir = (lista) => { const [, uid, filtro = 'todo'] = String(lista).split(':'); return { uid, filtro }; };
const UNIDAD = { todo: ['título', 'títulos'], pelicula: ['película', 'películas'], serie: ['serie', 'series'] };

function datosCp(lista) {
  const { uid, filtro } = partir(lista);
  const orden = datos.usuario(uid)?.cp_tiers_orden ?? {};
  const filas = Object.fromEntries(LETRAS.map((l) => [l, []]));
  let total = 0;
  const vs = datos.valoracionesDeUsuario(uid).filter((v) => v.nota != null && v.estado !== 'quiero' && v.cuenta_ranking !== false);
  vs.forEach((v, i) => {
    const m = datos.medio(v.medio_id);
    if (!m || (filtro !== 'todo' && m.tipo !== filtro)) return;
    const l = notaALetra(v.nota);
    filas[l].push({
      clave: m.id, juego: { nombre: m.titulo, anio: m.anio }, esColeccion: false, medio: m, v, i,
      nota: Number(v.nota), horas: null, imagen: urlPoster(m.poster, 342), franja: m.tipo === 'serie',
    });
    total++;
  });
  const pos = (x) => (Number.isFinite(orden[x.clave]) ? orden[x.clave] : Infinity);
  for (const l of LETRAS) filas[l].sort((a, b) => pos(a) - pos(b) || b.nota - a.nota || a.i - b.i);
  return { total, solos: 0, filas };
}

function item(x, { prioridad, orden, ancho }) {
  const m = x.medio;
  const url = urlPoster(m.poster, ancho);
  return `
    <a class="tier-item cp-tier-item"${orden ? ` data-orden="${esc(x.clave)}"` : ` data-sel="${esc(m.id)}"`} href="${rutaMedio(m)}" aria-label="${esc(m.titulo)}${m.tipo === 'serie' ? ' (serie)' : ''}, ${formatearNota(x.nota)}" draggable="false">
      <div class="portada portada-tier" style="--bloque:${colorBloque(m.id)}">
        ${url ? `<img src="${esc(url)}" alt="" loading="${prioridad ? 'eager' : 'lazy'}" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : `<span class="portada-titulo portada-titulo-arriba">${esc(m.titulo)}</span>`}
        ${m.tipo === 'serie' ? '<i class="cp-franja" aria-hidden="true"></i>' : ''}
      </div>
      <span class="tier-nota">${formatearNota(x.nota)}</span>
    </a>`;
}

function guardarOrden(porRango) {
  const yo = usuarioActual();
  if (!yo) return;
  const orden = { ...(datos.usuario(yo.id)?.cp_tiers_orden ?? {}) };
  for (const claves of Object.values(porRango)) claves.forEach((k, i) => { orden[k] = i; });
  datos.guardarOrden(yo.id, orden, aviso);
}

/** Cambiar de rango arrastrando (modo Ordenar): cambia la nota, con confirmación. */
function cambiarRango({ clave, de, a, claves, clavesDe, deshacer }) {
  const yo = usuarioActual();
  const m = datos.medio(clave);
  const v = yo && datos.miValoracion(yo.id, clave);
  if (!m || !v) { deshacer(); return; }
  const nueva = letraANota(a);
  let hecho = false;
  abrirHoja({
    titulo: `¿Pasar a ${a}?`,
    antetitulo: m.titulo,
    html: `
      <p class="ajustes-nota">Su nota cambia de <strong>${formatearNota(v.nota)} (${de})</strong> a <strong>${formatearNota(nueva)} (${a})</strong>. Luego puedes afinarla en Valorar.</p>
      <div class="fila-botones"><button type="button" class="boton-secundario neutro" data-r="no">Cancelar</button><button type="button" class="boton-principal" data-r="si">Cambiar la nota</button></div>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-r]');
        if (!b) return;
        hecho = true;
        if (b.dataset.r === 'si') {
          datos.guardarValoracion(yo.id, clave, { nota: nueva, cuenta_ranking: true }, aviso);
          guardarOrden({ [a]: claves, [de]: clavesDe });
        } else deshacer();
        cerrar();
      });
    },
    alCerrar() { if (!hecho) deshacer(); },
  });
}

registrarFuenteTiers('cp', {
  datos: datosCp,
  esMia: (lista) => partir(lista).uid === usuarioActual()?.id,
  item,
  sub: null,
  vacio: 'Todavía no hay notas para la tier list.',
  vacioRango: '—',
  unidad: ['título', 'títulos'],
  guardarOrden,
  entreRangos: true,
  cambiarRango,
  criterios: [
    ['nota', 'Nota', 'De más a menos'],
    ['nombre', 'Título', 'De la A a la Z'],
    ['salida', 'Año de estreno', 'Del más antiguo al más nuevo'],
    ['jugado', 'Cuándo la vi', 'Lo más reciente primero'],
  ],
  cuando: (x) => new Date(x.v?.estado_en || x.v?.creado_en || 0).getTime(),
  autor: (lista) => datos.usuario(partir(lista).uid),
  titulo(lista) {
    const { uid, filtro } = partir(lista);
    const n = datos.usuario(uid)?.nombre ?? '';
    return `${filtro === 'serie' ? 'Series' : filtro === 'pelicula' ? 'Películas' : 'Pelis y series'} de ${n}`;
  },
  repintar: () => datos.repintar(),
});

/** La tier list de CP de alguien (con su filtro). */
export const htmlTiersCp = (uid, filtro = 'todo') => htmlTiersFuente(`cp:${uid}:${filtro}`);
export const unidadDe = (filtro) => UNIDAD[filtro] ?? UNIDAD.todo;

// ---------------------------------------------------------------------------
// La bandeja "Vistas sin nota" (mi tier list)
// ---------------------------------------------------------------------------
let bandejaAbierta = false;

/** Lo visto (o dejado o viendo) sin nota que cuenta en la tier list. */
export const sinNota = (uid) => datos.valoracionesDeUsuario(uid)
  .filter((v) => v.nota == null && ['vista', 'dejada', 'viendo'].includes(v.estado) && v.cuenta_ranking !== false && datos.medio(v.medio_id))
  .sort((a, b) => String(b.estado_en).localeCompare(String(a.estado_en)));

/** Lo de cada rango: { S: [{ medio, … }], … }. */
export const rangosDe = (uid) => datosCp(`cp:${uid}:todo`).filas;

/** "Colocar": una a una, la letra de cada vista sin nota (o saltarla). */
export function abrirColocar(tipo = 'todo') {
  const yo = usuarioActual()?.id;
  const cola = sinNota(yo).filter((v) => tipo === 'todo' || datos.medio(v.medio_id).tipo === tipo).map((v) => v.medio_id);
  const hechas = [];
  let i = 0;
  abrirHoja({
    titulo: 'Colocar',
    html: '<div class="cp-colocar-hoja" data-ref="c"></div>',
    alMontar(cuerpo, cerrar) {
      const cont = cuerpo.querySelector('[data-ref="c"]');
      const pintar = () => {
        const m = datos.medio(cola[i]);
        if (!m) {
          cont.innerHTML = `<p class="ajustes-nota">${hechas.length ? `${hechas.length} ${hechas.length === 1 ? 'colocada' : 'colocadas'}. No queda ninguna.` : 'No queda ninguna.'}</p><button type="button" class="boton-principal" data-c="fin">Listo</button>`;
          return;
        }
        const url = urlPoster(m.poster, 180);
        cont.innerHTML = `
          <small class="ajustes-nota">${i + 1} de ${cola.length}</small>
          <div class="cp-colocar-poster" style="--bloque:${colorBloque(m.id)}">${url ? `<img src="${esc(url)}" alt="">` : ''}</div>
          <strong>${esc(m.titulo)}</strong><small class="ajustes-nota">${m.anio ?? ''}</small>
          <div class="cp-colocar-letras">${LETRAS.map((l) => `<button type="button" class="letra" data-tier="${l}" data-c-letra="${l}">${l}</button>`).join('')}</div>
          <div class="fila-botones"><button type="button" class="boton-secundario neutro" data-c="atras"${i ? '' : ' disabled'}>Anterior</button><button type="button" class="boton-secundario neutro" data-c="saltar">Saltar</button></div>`;
      };
      cont.addEventListener('click', (e) => {
        const l = e.target.closest('[data-c-letra]');
        if (l) {
          datos.guardarValoracion(yo, cola[i], { nota: letraANota(l.dataset.cLetra), cuenta_ranking: true }, aviso);
          if (!hechas.includes(cola[i])) hechas.push(cola[i]);
          i++;
          pintar();
          return;
        }
        const b = e.target.closest('[data-c]')?.dataset.c;
        if (b === 'saltar') { i++; pintar(); } else if (b === 'atras' && i) { i--; pintar(); } else if (b === 'fin') cerrar();
      });
      pintar();
    },
  });
}

export function bandeja(uid) {
  const lista = sinNota(uid);
  if (!lista.length) return '';
  return `
    <details class="cp-bandeja" data-cp-bandeja${bandejaAbierta ? ' open' : ''}>
      <summary><span>Arrastrar a mano <b>${lista.length}</b></span><small>Arrastra cada una a su rango</small></summary>
      <div class="cp-bandeja-lista">${lista.map((v) => {
        const m = datos.medio(v.medio_id);
        const url = urlPoster(m.poster, 72);
        return `
          <a class="tier-item cp-bandeja-item" href="${rutaMedio(m)}" data-bandeja="${esc(m.id)}" draggable="false" aria-label="${esc(m.titulo)}, sin nota">
            <div class="portada portada-tier" style="--bloque:${colorBloque(m.id)}">
              ${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : `<span class="portada-titulo portada-titulo-arriba">${esc(m.titulo)}</span>`}
              ${m.tipo === 'serie' ? '<i class="cp-franja" aria-hidden="true"></i>' : ''}
            </div>
          </a>`;
      }).join('')}</div>
    </details>`;
}
document.addEventListener('toggle', (e) => { if (e.target.matches?.('[data-cp-bandeja]')) bandejaAbierta = e.target.open; }, true);

// Arrastrar de la bandeja a un rango: el póster se levanta y sigue al dedo; en el rango, un
// hueco donde caerá (los demás se apartan). Táctil: pulsación larga (para poder deslizar la
// bandeja); ratón: en cuanto se mueve.
const ESPERA_TACTIL = 260;
let arr = null;
let recienSoltado = 0;

function hueco() {
  const h = document.createElement('span');
  h.className = 'cp-hueco';
  return h;
}

function empezar() {
  const { it, x, y } = arr;
  const r = it.getBoundingClientRect();
  const clon = it.cloneNode(true);
  clon.classList.add('cp-arrastrado');
  Object.assign(clon.style, { width: `${r.width}px`, left: `${r.left}px`, top: `${r.top}px` });
  document.body.appendChild(clon);
  it.classList.add('cp-levantado');
  arr.clon = clon;
  arr.dx = x - r.left;
  arr.dy = y - r.top;
  arr.activo = true;
  document.body.classList.add('cp-arrastrando');
  try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(12); } catch { /* nada */ }
}

function mover(x, y) {
  const { clon, h } = arr;
  clon.style.transform = `translate(${x - arr.dx - parseFloat(clon.style.left)}px, ${y - arr.dy - parseFloat(clon.style.top)}px) rotate(-3deg) scale(1.08)`;
  // ¿Sobre qué rango está el dedo?
  const caja = [...document.querySelectorAll('.cp-tiers .tier-juegos[data-rango]')].find((c) => {
    const r = c.getBoundingClientRect();
    return y >= r.top - 4 && y <= r.bottom + 4 && x >= r.left - 60 && x <= r.right + 4;
  });
  if (!caja) { h.remove(); arr.caja = null; return; }
  arr.caja = caja;
  const otros = [...caja.querySelectorAll(':scope > .tier-item')];
  const antesDe = otros.find((o) => { const r = o.getBoundingClientRect(); return y < r.bottom && (y < r.top || x < r.left + r.width / 2); });
  if (antesDe) { if (antesDe.previousElementSibling !== h) caja.insertBefore(h, antesDe); }
  else {
    const mas = caja.querySelector(':scope > .tier-mas');
    if (mas) { if (mas.previousElementSibling !== h) caja.insertBefore(h, mas); } else if (caja.lastElementChild !== h) caja.appendChild(h);
  }
}

function terminar(soltar) {
  const a = arr;
  arr = null;
  clearTimeout(a?.reloj);
  if (!a?.activo) return;
  document.body.classList.remove('cp-arrastrando');
  recienSoltado = Date.now();
  const caja = a.h.parentElement;
  const rango = caja?.dataset.rango;
  const id = a.it.dataset.bandeja;
  if (soltar && rango) {
    const claves = [...caja.querySelectorAll(':scope > .tier-item, :scope > .cp-hueco')].map((x) => (x === a.h ? id : x.dataset.orden || datosClave(x))).filter(Boolean);
    const yo = usuarioActual();
    a.clon.remove();
    a.h.remove();
    if (yo) {
      datos.guardarValoracion(yo.id, id, { nota: letraANota(rango), cuenta_ranking: true }, aviso);
      guardarOrden({ [rango]: claves });
      aviso(`«${datos.medio(id)?.titulo ?? ''}»: ${rango}`, 1600);
    }
    return;
  }
  a.h.remove();
  a.it.classList.remove('cp-levantado');
  a.clon.style.transition = 'transform 160ms ease';
  a.clon.style.transform = '';
  setTimeout(() => a.clon.remove(), 170);
}
// Clave de un póster de la tier list (fuera del modo Ordenar no llevan data-orden): su ficha.
const datosClave = (el) => { const m = (el.getAttribute('href') || '').match(/#cp\/(pelicula|serie)\/(\d+)/); return m ? `${m[1] === 'serie' ? 's' : 'p'}${m[2]}` : null; };

document.addEventListener('pointerdown', (e) => {
  const it = e.target.closest?.('.cp-bandeja-item');
  if (!it || (e.pointerType === 'mouse' && e.button !== 0)) return;
  arr = { it, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, id: e.pointerId, tactil: e.pointerType !== 'mouse', h: hueco(), activo: false };
  if (arr.tactil) arr.reloj = setTimeout(() => { if (arr && !arr.activo) empezar(); }, ESPERA_TACTIL);
  else e.preventDefault();
});
document.addEventListener('pointermove', (e) => {
  if (!arr || e.pointerId !== arr.id) return;
  arr.x = e.clientX;
  arr.y = e.clientY;
  const lejos = Math.hypot(e.clientX - arr.x0, e.clientY - arr.y0) > 8;
  if (!arr.activo) {
    if (!lejos) return;
    if (arr.tactil) { clearTimeout(arr.reloj); arr = null; return; } // estaba deslizando la bandeja
    empezar();
  }
  mover(e.clientX, e.clientY);
});
document.addEventListener('pointerup', (e) => { if (arr && e.pointerId === arr.id) terminar(true); });
document.addEventListener('pointercancel', (e) => { if (arr && e.pointerId === arr.id) terminar(false); });
// Mientras se arrastra, la página no se desplaza (y el toque no termina en "cancelar").
document.addEventListener('touchmove', (e) => { if (arr?.activo) e.preventDefault(); }, { passive: false });
// Soltar no abre la ficha.
document.addEventListener('click', (e) => { if (Date.now() - recienSoltado < 400 && e.target.closest?.('.cp-bandeja-item, .cp-tiers')) { e.preventDefault(); e.stopPropagation(); } }, true);
