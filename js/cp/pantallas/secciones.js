// Las pantallas propias de CP (cp-diseno-v2): cada sección, la suya. Con "‹ Atrás" y el hexágono de CVJ:
//   #cp/tiers  #cp/afinidad  #cp/recomendaciones (cuelgan de Mi sala, con sus pestañas arriba)
//   #cp/actividad  #cp/deseado (de la Cartelera) · #cp/fila/{clave} (una fila de Descubrir, entera)
// Biblioteca (#cp/biblioteca[/{estado}]) es pantalla raíz: "‹ CVJ".
// Y las de otro (#cp/perfil/{id}/biblioteca|quiero|favoritas|viendo|tiers|soyese|comparar): uid = esa persona.
import { icono } from '../../icons.js';
import { pintarHtml, conservarScroll } from '../../ui.js';
import { clicTiers, cambioTiers, ordenandoTiers } from '../../vistas-perfil.js';
import { htmlResponder, htmlRecibidas, htmlEnviadas, htmlMejorRecomendador, pendientes } from '../../recomendar.js';
import * as cvj from '../../datos.js';
import * as datos from '../datos.js';
import * as soyese from '../../soyese.js';
import '../recomendaciones.js';
import { elegirParaRecomendar } from '../recomendar-a.js';
import { cabeceraDentro, cabeceraRaiz, pestanasSala, tarjetaQuiero } from '../piezas.js';
import { htmlTiersCp, bandeja, sinNota, abrirColocar } from '../tiers.js';
import { htmlAfinidad, htmlComparar, clicAfinidad } from '../afinidad.js';
import { montarBiblioteca } from '../biblioteca.js';
import { filas, htmlFilaActividad } from '../actividad.js';
import { queremosVer } from '../grupo.js';
import * as desc from '../descubrir.js';
import { esc, poster, tituloSeccion } from '../ui.js';

let filtroTiers = 'todo';
let recs = null; // responder | recibidas | enviadas (la primera vez, según haya)
const PASO = 30;
const BIB = { biblioteca: null, quiero: 'quiero', favoritas: 'favoritas', viendo: 'viendo' };
const lupa = `<button type="button" class="cp-cuadrado" data-bib-lupa aria-label="Buscar en la biblioteca">${icono('buscar', { tam: 20, color: 'currentColor' })}</button>`;

export function render(el, { sub, params, yo, uid = null }) {
  const de = uid ?? yo.id;
  const esMio = de === yo.id;
  let cuantas = PASO;
  let vigia = null;
  let opciones = false; // las de la tier list (≡)
  const titulo = { tiers: 'Tier list', afinidad: 'Afinidad', recomendaciones: 'Recomendaciones', actividad: 'Toda la actividad', deseado: 'Lo más deseado', fila: 'Descubrir', soyese: 'Soy ese', comparar: 'Comparar' }[sub];
  const salaDe = () => `Sala de ${datos.usuario(de)?.nombre ?? ''}`;

  if (sub in BIB) {
    const pedido = esMio ? (['vista', 'viendo', 'quiero', 'dejada', 'favoritas'].includes(params[1]) ? params[1] : null) : BIB[sub];
    const cab = () => (esMio ? cabeceraRaiz('Biblioteca').replace(/<a class="cp-campana[\s\S]*?<\/a>/, lupa) : cabeceraDentro('Biblioteca', salaDe(), lupa));
    el.innerHTML = `${cab()}<div class="cp-biblioteca" data-propio></div>`;
    const bib = montarBiblioteca(el.querySelector('.cp-biblioteca'), de, pedido);
    const clic = (e) => { if (e.target.closest('[data-bib-lupa]')) bib.buscar(); };
    el.addEventListener('click', clic);
    return () => { bib.quitar(); el.removeEventListener('click', clic); };
  }

  const cuerpo = () => {
    if (sub === 'tiers') {
      const sin = esMio ? sinNota(de).filter((v) => filtroTiers === 'todo' || datos.medio(v.medio_id).tipo === filtroTiers) : [];
      const orden = ordenandoTiers() === `cp:${de}:${filtroTiers}`;
      return `
        <section class="cp-tiers-v2${opciones || orden ? ' abierta' : ''}">
          ${sin.length && !orden ? `
            <button type="button" class="cp-colocar" data-colocar>
              <span class="cp-colocar-pila" aria-hidden="true">${sin.slice(0, 3).reverse().map((v, i) => `<i class="p${i}">${poster(datos.medio(v.medio_id), { ancho: 36 })}</i>`).join('')}</span>
              <span><strong>${sin.length === 1 ? '1 vista sin colocar' : `${sin.length} vistas sin colocar`}</strong><small>Una a una, en ${sin.length < 30 ? 'un minuto' : `unos ${Math.ceil(sin.length / 30)} minutos`}</small></span>
              <b>Colocar</b>
            </button>` : ''}
          <div class="cp-chips cp-tiers-chips" role="tablist" aria-label="Qué enseñar">
            ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="cp-chip${filtroTiers === v ? ' activo' : ''}" aria-selected="${filtroTiers === v}" data-cp-tfiltro="${v}">${t}</button>`).join('')}
            <button type="button" class="cp-cuadrado pequeno" data-tiers-opciones aria-expanded="${opciones}" aria-label="Vista y orden">${icono('arrastrar', { tam: 18, color: 'currentColor' })}</button>
          </div>
          <div class="cp-tiers">${htmlTiersCp(de, filtroTiers)}</div>
          ${esMio ? bandeja(de) : ''}
          <p class="cp-leyenda"><i class="cp-leyenda-franja"></i>La franja dorada marca las series</p>
        </section>`;
    }
    if (sub === 'afinidad') return htmlAfinidad(yo);
    if (sub === 'comparar') { const u = datos.usuario(de); return u ? htmlComparar(cvj.usuario(yo.id) ?? yo, u) : '<p class="cp-pista cp-hueco-texto">Cargando…</p>'; }
    if (sub === 'soyese') return soyese.htmlPersonajesDe(de, 'cp') || '<p class="cp-pista cp-hueco-texto">Sin personajes todavía.</p>';
    if (sub === 'recomendaciones') {
      const n = pendientes('cp', yo.id).length;
      recs ??= n ? 'responder' : 'recibidas';
      const h = { responder: htmlResponder, recibidas: htmlRecibidas, enviadas: htmlEnviadas }[recs]('cp');
      const vacio = { responder: 'Nada por responder.', recibidas: 'Nadie te ha recomendado nada todavía.', enviadas: 'Aún no has recomendado nada. Prueba con el botón «+».' }[recs];
      return `
        <div class="cp-segmentado cp-seg-v2" role="tablist" aria-label="Recomendaciones">${[['responder', `Responder${n ? ` ${n}` : ''}`], ['recibidas', 'Recibidas'], ['enviadas', 'Enviadas']].map(([v, t]) => `<button type="button" role="tab" class="${recs === v ? 'activo' : ''}" aria-selected="${recs === v}" data-recs="${v}">${t}</button>`).join('')}</div>
        <div class="cp-recs">${h || `<p class="cp-pista">${vacio}</p>`}</div>
        ${htmlMejorRecomendador('cp', (t) => tituloSeccion(t))}`;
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

  const cabecera = () => {
    if (!esMio) return cabeceraDentro(titulo, salaDe());
    if (sub === 'fila') return cabeceraDentro(desc.tituloDe(params[1] ?? ''), 'Descubrir');
    const deSala = ['tiers', 'afinidad', 'recomendaciones'].includes(sub);
    const c = cabeceraDentro(titulo, deSala ? 'Mi sala' : 'Cartelera', sub === 'recomendaciones' ? `<button type="button" class="cp-cuadrado acento" data-recomendar aria-label="Recomendar algo">${icono('mas', { tam: 20, color: 'currentColor' })}</button>` : '');
    return deSala ? c + pestanasSala(sub) : c;
  };
  const pintar = () => {
    conservarScroll(el, () => pintarHtml(el, `${cabecera()}<div class="cp-dentro" data-sub="${esc(sub)}">${cuerpo()}</div>`));
    vigia?.mirar();
  };
  const clic = (e) => {
    const f = e.target.closest('[data-cp-tfiltro]');
    if (f) { filtroTiers = f.dataset.cpTfiltro; pintar(); return; }
    if (e.target.closest('[data-tiers-opciones]')) { opciones = !opciones; pintar(); return; }
    if (e.target.closest('[data-colocar]')) { abrirColocar(filtroTiers); return; }
    if (e.target.closest('[data-recomendar]')) { elegirParaRecomendar(); return; }
    const r = e.target.closest('[data-recs]');
    if (r) { recs = r.dataset.recs; pintar(); return; }
    if (e.target.closest('[data-mas]')) { cuantas += PASO; pintar(); return; }
    if (sub === 'afinidad' && clicAfinidad(e)) { pintar(); return; }
    if (sub === 'tiers') clicTiers(e);
  };
  const cambio = (e) => { if (sub === 'tiers') cambioTiers(e); };
  el.addEventListener('click', clic);
  el.addEventListener('change', cambio);
  pintar();
  if (sub === 'fila') { vigia = desc.observar(el, pintar); vigia.mirar(); }
  const quitar = [datos.suscribir(pintar), cvj.suscribir(pintar), ...(['actividad', 'soyese'].includes(sub) ? [soyese.suscribir(pintar)] : [])];
  return () => { for (const q of quitar) q(); vigia?.quitar(); el.removeEventListener('click', clic); el.removeEventListener('change', cambio); };
}
