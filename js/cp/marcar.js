// Marcar de un toque, en cualquier lista de pósters de CP (Buscar, Cartelera, salas...): dos
// botones pequeños, "Vista" (ojo) y "Quiero verla" (marcador). Sin abrir la ficha ni Valorar,
// con "Deshacer" unos segundos. Tras marcar "Vista" (y si no tenía nota), en el mismo sitio y
// durante unos segundos, una fila de letras S-F para ponerle nota de un toque (opcional).
// Se ve al momento: si el medio aún no está en la tabla, se guarda por detrás (js/cp/datos.js).
import { icono } from '../icons.js';
import { usuarioActual } from '../sesion.js';
import { aviso, avisoAccion, avisoDeshacer } from '../ui.js';
import { LETRAS, letraANota } from '../notas.js';
import * as datos from './datos.js';
import { esc } from './ui.js';
import { htmlMatiz, cambiosMatiz, textoMatiz } from './matiz.js';
import './tmdb.js'; // registra cómo asegurar el medio antes de guardar

const SEG_LETRAS = 6000;

/** Los dos botones (en un enlace: son <span role="button"> y los atiende el delegado de abajo). */
export function marcas(m, { clase = '' } = {}) {
  const yo = usuarioActual()?.id;
  const v = yo ? datos.miValoracion(yo, m.id) : null;
  const vista = v && ['vista', 'viendo', 'dejada'].includes(v.estado);
  const quiero = v?.estado === 'quiero';
  const b = (accion, on, ic, texto) => `<span role="button" tabindex="0" class="cp-marca${on ? ' activa' : ''}" data-cp-marcar="${accion}" data-medio="${esc(m.id)}" aria-pressed="${on}" aria-label="${texto}">${icono(ic, { tam: 18, color: 'currentColor', trazo: 'transparent' })}</span>`;
  return `<span class="cp-marcas ${clase}">${b('vista', vista, 'vista', vista ? 'Vista (quitar)' : 'La he visto')}${b('quiero', quiero, 'quiero', quiero ? 'En Quiero ver (quitar)' : 'Quiero verla')}</span>`;
}

/** Solo "Vista", con su texto (las películas de una saga que no he visto). */
export const botonVista = (id) => `<span role="button" tabindex="0" class="cp-vista-boton" data-cp-marcar="vista" data-medio="${esc(id)}" aria-label="La he visto">${icono('vista', { tam: 18, color: 'currentColor' })}Vista</span>`;

const copia = (v) => (v ? { estado: v.estado, favorita: v.favorita, nota: v.nota, resena: v.resena, temporada: v.temporada, cuenta_ranking: v.cuenta_ranking, matiz: v.matiz ?? null } : null);

/** Volver a como estaba (antes = copia o null si no había nada). */
export function restaurar(medioId, antes) {
  const yo = usuarioActual();
  if (!yo) return;
  if (antes) datos.guardarValoracion(yo.id, medioId, antes, aviso);
  else datos.borrarValoracion(yo.id, medioId, aviso);
}

/**
 * Marca o desmarca de un toque. accion: 'vista' | 'hace' (vista hace mucho) | 'quiero' | 'no' (quitar).
 * → { antes, ahora } (para deshacer) o null.
 */
export function marcar(medioId, accion, { conDeshacer = true } = {}) {
  const yo = usuarioActual();
  if (!yo) return null;
  const v = datos.miValoracion(yo.id, medioId);
  const antes = copia(v);
  const visto = v && ['vista', 'viendo', 'dejada'].includes(v.estado);
  let cambios;
  if (accion === 'vista') cambios = visto ? { estado: null, nota: null, favorita: false } : { estado: 'vista', temporada: null };
  else if (accion === 'hace') cambios = { estado: 'vista', temporada: null, ...cambiosMatiz('hace') };
  else if (accion === 'quiero') cambios = v?.estado === 'quiero' ? { estado: null } : { estado: 'quiero', nota: null, favorita: false, resena: null };
  else cambios = { estado: null, nota: null, favorita: false };
  datos.guardarValoracion(yo.id, medioId, cambios, aviso);
  const ahora = cambios.estado;
  if (conDeshacer) {
    const titulo = datos.medio(medioId)?.titulo ?? '';
    const texto = ahora === 'vista' ? `«${titulo}», vista` : ahora === 'quiero' ? `«${titulo}», en Quiero ver` : `«${titulo}», quitada`;
    avisoDeshacer(texto, () => restaurar(medioId, antes));
  }
  try { if (navigator.userActivation?.hasBeenActive) navigator.vibrate?.(8); } catch { /* nada */ }
  return { antes, ahora };
}

// ---------------------------------------------------------------------------
// La fila de letras S-F (unos segundos, en el mismo sitio)
// ---------------------------------------------------------------------------
let fila = null;
let reloj = null;
export function cerrarLetras() { clearTimeout(reloj); fila?.remove(); fila = null; }

/** Enseña las letras junto a `ancla` (un elemento o un rectángulo) para ponerle nota a medioId. */
export function mostrarLetras(ancla, medioId, { alElegir = null, segundos = SEG_LETRAS } = {}) {
  cerrarLetras();
  if (datos.miValoracion(usuarioActual()?.id, medioId)?.matiz === 'hace') return; // hace mucho: no pide nota
  const r = ancla.getBoundingClientRect ? ancla.getBoundingClientRect() : ancla;
  fila = document.createElement('div');
  fila.className = 'cp-letras-rapidas';
  fila.dataset.medio = medioId;
  fila.setAttribute('role', 'group');
  fila.setAttribute('aria-label', 'Ponle nota (opcional)');
  fila.innerHTML = `<div class="cp-letras-fila"><span class="cp-letras-texto">Nota</span>${LETRAS.map((l) => `<button type="button" class="letra" data-tier="${l}" data-cp-letra="${l}">${l}</button>`).join('')}</div>${htmlMatiz(datos.miValoracion(usuarioActual()?.id, medioId)?.matiz, { serie: medioId[0] === 's' })}<i class="cp-letras-tiempo" style="animation-duration:${segundos}ms"></i>`;
  document.body.appendChild(fila);
  // Encima del botón (o debajo si no cabe), dentro de la pantalla.
  const ancho = fila.offsetWidth;
  const alto = fila.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - ancho / 2), window.innerWidth - ancho - 8);
  const top = r.top - alto - 8 >= 8 ? r.top - alto - 8 : Math.min(window.innerHeight - alto - 8, r.bottom + 8);
  Object.assign(fila.style, { left: `${left}px`, top: `${top}px` });
  requestAnimationFrame(() => fila?.classList.add('visible'));
  const esta = fila;
  esta.addEventListener('click', (e) => {
    const mz = e.target.closest('[data-matiz]');
    if (mz) {
      // La nota sigue siendo opcional: la fila se queda un poco más por si se quiere poner.
      e.stopPropagation();
      const uid = usuarioActual()?.id;
      if (uid) datos.guardarValoracion(uid, medioId, cambiosMatiz(mz.dataset.matiz), aviso);
      if (mz.dataset.matiz === 'hace') { cerrarLetras(); aviso('Vista: hace mucho', 1400); return; } // no pide nota
      esta.querySelector('.cp-matiz').outerHTML = htmlMatiz(mz.dataset.matiz || null, { serie: medioId[0] === 's' });
      clearTimeout(reloj);
      reloj = setTimeout(cerrarLetras, segundos);
      aviso(`Vista: ${textoMatiz(mz.dataset.matiz).toLowerCase()}`, 1400);
      return;
    }
    const b = e.target.closest('[data-cp-letra]');
    if (!b) return;
    e.stopPropagation();
    const yo = usuarioActual();
    const nota = letraANota(b.dataset.cpLetra);
    if (yo) datos.guardarValoracion(yo.id, medioId, { nota }, aviso);
    alElegir?.(b.dataset.cpLetra);
    cerrarLetras();
    aviso(`Nota: ${b.dataset.cpLetra}`, 1400);
  });
  reloj = setTimeout(cerrarLetras, segundos);
}
window.addEventListener('hashchange', cerrarLetras);
document.addEventListener('pointerdown', (e) => { if (fila && !fila.contains(e.target) && !e.target.closest?.('[data-cp-marcar]')) cerrarLetras(); }, true);

// Series largas: marcadas "A ratos" sin preguntar (js/cp/datos.js). Varias a la vez: tras el "Deshacer".
window.addEventListener('cvj:cp-ratos', (e) => {
  const ids = e.detail ?? [];
  setTimeout(() => {
    const uid = usuarioActual()?.id;
    const de = () => ids.filter((id) => { const v = datos.miValoracion(uid, id); return v?.estado === 'vista' && v.matiz === 'ratos'; });
    const hay = de();
    if (!uid || !hay.length) return;
    const abierto = ids.length === 1 && fila?.dataset.medio === ids[0] ? fila.querySelector('.cp-matiz') : null;
    if (abierto) abierto.outerHTML = htmlMatiz('ratos', { serie: true });
    avisoAccion(hay.length === 1 ? 'Marcada como vista a ratos' : `${hay.length} series marcadas como vistas a ratos`, 'Cambiar', () => {
      const cambiar = de();
      if (cambiar.length) datos.guardarEnLote(uid, new Map(cambiar.map((id) => [id, cambiosMatiz(null)])), aviso);
      const f = cambiar.includes(fila?.dataset.medio) ? fila.querySelector('.cp-matiz') : null;
      if (f) f.outerHTML = htmlMatiz(null, { serie: true });
      aviso(cambiar.length > 1 ? 'Vistas: enteras' : 'Vista: entera', 1400);
    });
  }, ids.length > 1 ? 6200 : 30);
});

// Delegado: los botones de marcar (dentro de enlaces: no navegan).
function alPulsar(e) {
  const b = e.target.closest?.('[data-cp-marcar]');
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  const id = b.dataset.medio;
  const rect = b.getBoundingClientRect(); // antes de marcar: la lista se repinta y el botón cambia
  const r = marcar(id, b.dataset.cpMarcar);
  const v = datos.miValoracion(usuarioActual()?.id, id);
  if (r?.ahora === 'vista' && v?.nota == null) mostrarLetras(rect, id);
}
document.addEventListener('click', alPulsar, true);
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('[data-cp-marcar]')) alPulsar(e); }, true);
