// Sincronizar al menos una plataforma (migración 077). Quien no tiene ninguna cuenta de PlayStation,
// Xbox o Steam (ni está eximido por el admin) tiene algunas cosas cerradas hasta que conecte una:
// estadísticas (CVJ y CP), exportar tier lists, más de 3 personajes en Soy ese, reanimar, proponer,
// recomendar y el icono de la app. En cuanto conecta una, todo se abre (datos.sincroniza()).
// Lo que escribe lo vuelve a comprobar el servidor (exigir_sincronizar()).
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';
import { icono } from './icons.js';
import { esc } from './ui.js';
import { abrirHoja } from './hoja.js';

export const MAX_PERSONAJES = 3;
export const TITULO = 'Conecta una plataforma para desbloquear todo';

/** ¿Tiene esto cerrado? Mientras no se sepa (sin cuentas cargadas todavía), no. */
export function bloqueado(uid = usuarioActual()?.id) {
  if (!uid || datos.sincroniza(uid)) return false;
  return datos.datosFrescos() || (datos.estado.cuentas ?? []).length > 0;
}

const boton = (clase) => `<button type="button" class="${clase}" data-sinc-conectar>${icono('jugando', { tam: 18, color: 'currentColor', trazo: 'transparent' })}<span>Conectar</span></button>`;

/** En lugar de lo bloqueado: candado, por qué y "Conectar". */
export const htmlCandado = (por) => `
  <div class="sinc-candado" data-k="sinc-candado">
    <span class="sinc-candado-icono">${icono('candado', { tam: 26, color: 'currentColor' })}</span>
    <strong>${esc(TITULO)}</strong>
    <p>${esc(por)}</p>
    ${boton('boton-principal boton-pequeno con-icono')}
  </div>`;

/** Una línea junto a lo bloqueado (botón deshabilitado, límite...). */
export const htmlLinea = (por) => `<p class="sinc-linea" data-k="sinc-linea">${icono('candado', { tam: 16, color: 'currentColor' })}<span>${esc(por)}</span>${boton('enlace-discreto')}</p>`;

/** El aviso fijo de Inicio (no se cierra). */
export const htmlAvisoInicio = () => `
  <div class="sinc-aviso" data-k="sinc-aviso" role="status">
    ${icono('candado', { tam: 20, color: 'currentColor' })}
    <span>${esc(TITULO)}<small>Sin PlayStation, Xbox o Steam conectado, algunas cosas están cerradas.</small></span>
    ${boton('boton-principal boton-pequeno')}
  </div>`;

/** Hoja corta con el porqué y "Conectar" (al intentar algo cerrado). */
export function pedirConectar(por) {
  abrirHoja({ titulo: 'Cerrado por ahora', html: htmlCandado(por) });
}

/** Guarda de una acción: true si puede; si no, explica por qué y no deja seguir. */
export function puede(por) {
  if (!bloqueado()) return true;
  pedirConectar(por);
  return false;
}

// "Conectar": Ajustes → Plataformas (cierra antes la hoja en la que esté).
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-sinc-conectar]');
  if (!b) return;
  e.preventDefault();
  e.stopPropagation();
  const hoja = b.closest('.hoja');
  if (hoja) hoja.closest('.capa-hoja')?.querySelector('.hoja-fondo')?.click();
  setTimeout(() => window.dispatchEvent(new Event('cvj:ajustes-plataformas')), hoja ? 260 : 0);
}, true);

export const POR = {
  estadisticas: 'Las estadísticas, las tuyas y las de los demás, se ven con una plataforma conectada.',
  tiers: 'Exportar y compartir tier lists necesita una plataforma conectada.',
  soyese: `Sin una plataforma conectada, como mucho ${MAX_PERSONAJES} personajes en Soy ese.`,
  reanimar: 'Reanimar a alguien necesita una plataforma conectada.',
  proponer: 'Proponer nuevos miembros necesita una plataforma conectada.',
  recomendar: 'Recomendar necesita una plataforma conectada (recibirlas y responderlas, no).',
  icono: 'Cambiar el icono de la app necesita una plataforma conectada.',
};
