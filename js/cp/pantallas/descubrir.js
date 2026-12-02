// Descubrir (#cp/descubrir, cp-diseno-v2 03): Ponerse al día y las filas de TMDB (js/cp/descubrir.js),
// filtradas por Todo, Películas o Series. "Más" abre la fila entera (#cp/fila/{clave}).
import { pintarHtml, conservarScroll } from '../../ui.js';
import * as cvj from '../../datos.js';
import * as datos from '../datos.js';
import * as prefs from '../preferencias.js';
import { cabeceraRaiz, lineaTmdb } from '../piezas.js';
import { porRevisar } from '../grupo.js';
import * as desc from '../descubrir.js';
import { poster } from '../ui.js';

let tipo = 'todo';

export function render(el, { yo }) {
  let vigia = null;
  const pintar = () => {
    const pend = porRevisar(yo.id);
    const orden = prefs.de().descubrir;
    conservarScroll(el, () => pintarHtml(el, `
      ${cabeceraRaiz('Descubrir')}
      <div class="cp-descubrir">
        <a class="cp-desc-aldia" href="#cp/aldia">
          <span class="cp-desc-aldia-pila" aria-hidden="true">${[1, 2, 0].map((i) => `<i class="p${i}">${pend[i] ? poster(pend[i], { ancho: 84 }) : ''}</i>`).join('')}</span>
          <span class="cp-desc-aldia-texto"><span><strong>Ponerse al día</strong><small>Desliza: lo has visto, no, o lo quieres ver.</small></span><b>${pend.length ? `${pend.length} por revisar` : 'Empezar'}</b></span>
        </a>
        <div class="cp-chips" role="tablist" aria-label="Qué enseñar">
          ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="cp-chip${tipo === v ? ' activo' : ''}" aria-selected="${tipo === v}" data-desc-tipo="${v}">${t}</button>`).join('')}
        </div>
        ${orden.map((id) => desc.htmlSeccion(id, tipo)).join('')}
        ${orden.includes('d_mas') ? desc.htmlMas(!orden.includes('d_porque'), tipo) : ''}
        ${lineaTmdb}
      </div>`));
    vigia?.mirar();
  };
  const clic = (e) => {
    const b = e.target.closest('[data-desc-tipo]');
    if (b) { tipo = b.dataset.descTipo; pintar(); }
  };
  el.addEventListener('click', clic);
  pintar();
  vigia = desc.observar(el, pintar);
  vigia.mirar();
  const quitar = [datos.suscribir(pintar), cvj.suscribir(pintar)];
  return () => { vigia.quitar(); for (const q of quitar) q(); el.removeEventListener('click', clic); };
}
