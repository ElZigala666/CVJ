// Las pantallas propias de CP (cp-diseno-v2, 00): cada sección, la suya. Con "‹ Atrás" y el hexágono de CVJ:
//   #cp/tiers  #cp/afinidad  #cp/recomendaciones (cuelgan de Mi sala, con sus pestañas arriba)
//   #cp/actividad  #cp/deseado (de la Cartelera) · #cp/fila/{clave} (una fila de Descubrir, entera)
// y Biblioteca (#cp/biblioteca[/quiero|favoritas]), que es pantalla raíz: "‹ CVJ".
import { pintarHtml, conservarScroll } from '../../ui.js';
import { clicTiers, cambioTiers } from '../../vistas-perfil.js';
import { htmlTeRecomiendan, htmlMisRecomendaciones, htmlMejorRecomendador } from '../../recomendar.js';
import * as cvj from '../../datos.js';
import * as datos from '../datos.js';
import * as soyese from '../../soyese.js';
import '../recomendaciones.js';
import { cabeceraDentro, cabeceraRaiz, pestanasSala, tarjetaQuiero } from '../piezas.js';
import { htmlTiersCp, bandeja } from '../tiers.js';
import { htmlAfinidad } from '../afinidad.js';
import { montarBiblioteca } from '../biblioteca.js';
import { filas, htmlFilaActividad } from '../actividad.js';
import { queremosVer } from '../grupo.js';
import * as desc from '../descubrir.js';
import { esc, tituloSeccion } from '../ui.js';

let filtroTiers = 'todo';
const PASO = 30;

export function render(el, { sub, params, yo }) {
  let cuantas = PASO;
  let quitarBib = null;
  let vigia = null;
  const titulo = { tiers: 'Tier list', afinidad: 'Afinidad', recomendaciones: 'Recomendaciones', actividad: 'Toda la actividad', deseado: 'Lo más deseado', fila: 'Descubrir' }[sub];

  if (sub === 'biblioteca') {
    el.innerHTML = `${cabeceraRaiz('Biblioteca')}<div class="cp-biblioteca" data-propio></div>`;
    const estado = ['vista', 'viendo', 'quiero', 'dejada', 'favoritas'].includes(params[1]) ? params[1] : null;
    quitarBib = montarBiblioteca(el.querySelector('.cp-biblioteca'), yo.id, estado);
    return () => quitarBib();
  }

  const cuerpo = () => {
    if (sub === 'tiers') {
      return `
        <section class="cp-seccion cp-perfil-tiers">
          ${bandeja(yo.id)}
          <div class="cp-segmentado" role="tablist" aria-label="Qué enseñar">
            ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="${filtroTiers === v ? 'activo' : ''}" aria-selected="${filtroTiers === v}" data-cp-tfiltro="${v}">${t}</button>`).join('')}
          </div>
          <div class="cp-tiers">${htmlTiersCp(yo.id, filtroTiers)}</div>
          <p class="cp-leyenda"><i class="cp-leyenda-franja"></i>La franja dorada marca las series</p>
        </section>`;
    }
    if (sub === 'afinidad') return htmlAfinidad(yo);
    if (sub === 'recomendaciones') {
      const h = htmlTeRecomiendan('cp', (t) => tituloSeccion(t, { icono: 'quiero' })) + htmlMisRecomendaciones('cp', yo.id, (t) => tituloSeccion(t, { icono: 'compartir' }));
      return `${h || '<p class="cp-pista cp-hueco-texto">Nada todavía. En la ficha de cualquier película o serie, «Recomendar a…».</p>'}${htmlMejorRecomendador('cp', (t) => tituloSeccion(t, { icono: 'compartir' }))}`;
    }
    if (sub === 'actividad') {
      const l = filas({ pactos: true });
      const ver = l.slice(0, cuantas);
      return l.length ? `<div class="cp-tarjeta cp-act-lista">${ver.map((x) => htmlFilaActividad(x, yo.id)).join('')}</div>${l.length > ver.length ? `<button type="button" class="cp-ver-mas" data-mas>Ver más<small>${l.length - ver.length} más</small></button>` : ''}` : '<p class="cp-pista">Nada todavía.</p>';
    }
    if (sub === 'deseado') {
      const l = queremosVer(cuantas * 2);
      return l.length ? `<div class="cp-rejilla-v2" data-lista>${l.map(tarjetaQuiero).join('')}</div>` : '<p class="cp-pista">Nadie ha guardado nada con «Quiero verla».</p>';
    }
    return desc.htmlRejilla(params[1] ?? '');
  };

  const pintar = () => {
    const deSala = ['tiers', 'afinidad', 'recomendaciones'].includes(sub);
    conservarScroll(el, () => pintarHtml(el, `
      ${cabeceraDentro(sub === 'fila' ? desc.tituloDe(params[1] ?? '') : titulo, deSala ? 'Mi sala' : sub === 'fila' ? 'Descubrir' : 'Cartelera')}
      ${deSala ? pestanasSala(sub) : ''}
      <div class="cp-dentro" data-sub="${esc(sub)}">${cuerpo()}</div>`));
    vigia?.mirar();
  };
  const clic = (e) => {
    const f = e.target.closest('[data-cp-tfiltro]');
    if (f) { filtroTiers = f.dataset.cpTfiltro; pintar(); return; }
    if (e.target.closest('[data-mas]')) { cuantas += PASO; pintar(); return; }
    if (sub === 'tiers') clicTiers(e);
  };
  const cambio = (e) => { if (sub === 'tiers') cambioTiers(e); };
  el.addEventListener('click', clic);
  el.addEventListener('change', cambio);
  pintar();
  if (sub === 'fila') { vigia = desc.observar(el, pintar); vigia.mirar(); }
  const quitar = [datos.suscribir(pintar), cvj.suscribir(pintar), ...(sub === 'actividad' ? [soyese.suscribir(pintar)] : [])];
  return () => { for (const q of quitar) q(); vigia?.quitar(); el.removeEventListener('click', clic); el.removeEventListener('change', cambio); };
}
