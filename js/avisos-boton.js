// La campana de la cabecera con su contador: aparte, para que Inicio se pinte sin esperar al
// resto de los avisos (js/avisos.js).
import * as datos from './datos.js';
import { icono } from './icons.js';
import { usuarioActual } from './sesion.js';

export const misAvisos = () => {
  const yo = usuarioActual()?.id;
  return datos.notificaciones().filter((n) => n.usuario_id === yo);
};
export const sinLeer = () => misAvisos().filter((n) => !n.leida).length;

/** Botón de la cabecera de Inicio (con el contador de no leídas). */
export function botonCabecera() {
  const n = sinLeer();
  return `
    <a class="cabecera-avisos" href="#avisos" aria-label="Avisos${n ? `: ${n} sin leer` : ''}">
      ${icono('aviso', { tam: 26, color: 'currentColor' })}
      ${n ? `<b class="avisos-contador">${n > 99 ? '99+' : n}</b>` : ''}
    </a>`;
}
