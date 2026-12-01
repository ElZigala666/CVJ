// La puerta de la sala (cp-diseno 01): transición al entrar en CP y al salir. Solo aquí hay
// animación; dentro de CP, navegar es instantáneo.
//  · Entrar (600 ms): 0-200 se apagan las luces (CVJ a negro) y las bombillas de la marquesina
//    se encienden en cadena; 200-550 se abre el telón (dos paños de terciopelo a los lados) y
//    deja ver la cartelera, que ya está pintada detrás. js/app.js monta CP a los 200 ms.
//  · Salir (250 ms): el telón se cierra rápido con el logo de CVJ y se funde sobre CVJ
//    (js/app.js monta CVJ a los 120 ms, con el telón ya cerrado).
//  · Con "reducir movimiento": un fundido corto (150 ms), sin telón.
import { icono } from '../icons.js';

export const reducido = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
/** Cuándo se puede cambiar la pantalla de debajo (ms desde que empieza). */
export const CAMBIO_ENTRAR = 200;
export const CAMBIO_SALIR = 120;
export const cambioEntrar = () => (reducido() ? 75 : CAMBIO_ENTRAR);
export const cambioSalir = () => (reducido() ? 75 : CAMBIO_SALIR);

let capa = null;
function limpiar() { capa?.remove(); capa = null; }

function crear(clase, dentro) {
  limpiar();
  capa = document.createElement('div');
  capa.className = `cp-telon ${clase}`;
  capa.setAttribute('aria-hidden', 'true');
  capa.innerHTML = dentro;
  document.body.appendChild(capa);
  return capa;
}

const panos = '<i class="cp-telon-pano izq"></i><i class="cp-telon-pano der"></i>';

/** Entrar en CP. listo: promesa de que CP ya está pintado (se espera, como mucho, 1,5 s). */
export function entrar(listo = Promise.resolve()) {
  if (navigator.userActivation?.hasBeenActive) try { navigator.vibrate?.(12); } catch { /* nada */ }
  if (reducido()) {
    const c = crear('fundido', '');
    requestAnimationFrame(() => c.classList.add('negro'));
    setTimeout(() => { c.classList.remove('negro'); setTimeout(() => { if (capa === c) limpiar(); }, 90); }, 75);
    return;
  }
  const c = crear('entrar', `
    <i class="cp-telon-negro"></i>
    ${panos}
    <span class="cp-telon-logo"><span class="cp-marquesina cp-marquesina-xl"><i class="cp-bombillas arriba apagadas"></i><i class="cp-bombillas abajo apagadas"></i><i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i><b>CP</b></span></span>`);
  requestAnimationFrame(() => c.classList.add('luces'));
  const abrir = () => { if (capa === c) c.classList.add('abrir'); setTimeout(() => { if (capa === c) limpiar(); }, 420); };
  const tope = new Promise((ok) => setTimeout(ok, 1500));
  Promise.all([new Promise((ok) => setTimeout(ok, CAMBIO_ENTRAR)), Promise.race([listo, tope])]).then(() => requestAnimationFrame(abrir));
}

/** Salir de CP (a CVJ). */
export function salir() {
  if (reducido()) {
    const c = crear('fundido sala', '');
    requestAnimationFrame(() => c.classList.add('negro'));
    setTimeout(() => { c.classList.remove('negro'); setTimeout(() => { if (capa === c) limpiar(); }, 90); }, 75);
    return;
  }
  const c = crear('salir', `${panos}<span class="cp-telon-cvj">${icono('logo', { tam: 56, color: 'var(--acento-base)' })}<b>CVJ</b></span>`);
  requestAnimationFrame(() => c.classList.add('cerrar'));
  setTimeout(() => { if (capa === c) c.classList.add('fuera'); }, CAMBIO_SALIR + 10);
  setTimeout(() => { if (capa === c) limpiar(); }, 260);
}
