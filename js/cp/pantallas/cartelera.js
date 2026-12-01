// Cartelera (Inicio de CP, cp-diseno 03 y 10): "Ahora en el grupo" (lo último visto, con nota y
// reseña en entradas troqueladas) y "Lo que más queremos ver" (con avatares y cuántos quieren).
// En escritorio: la marquesina de la semana, las entradas en dos columnas y el ranking al lado.
import { icono } from '../../icons.js';
import { pintarHtml } from '../../ui.js';
import * as datos from '../datos.js';
import { cabecera, entrada, tarjetaQuiero, filaQuiero } from '../piezas.js';
import { tituloSeccion, marquesina, visto } from '../ui.js';

const SEMANA = 7 * 86400000;

/** Lo último visto (o dejado) por el grupo, lo más reciente primero. */
export function ultimas(n = 12) {
  return datos.todas().filter((v) => visto(v) && datos.medio(v.medio_id) && datos.cpActivo(v.usuario_id))
    .sort((a, b) => String(b.estado_en).localeCompare(String(a.estado_en))).slice(0, n);
}

/** Lo que más queremos ver: [{ medio, quienes: [usuarios] }], de más a menos. */
export function queremosVer(n = 12) {
  const por = new Map();
  for (const v of datos.todas()) {
    if (v.estado !== 'quiero' || !datos.cpActivo(v.usuario_id)) continue;
    if (!por.has(v.medio_id)) por.set(v.medio_id, []);
    por.get(v.medio_id).push(v);
  }
  return [...por.entries()].map(([id, vs]) => ({
    medio: datos.medio(id),
    quienes: vs.sort((a, b) => String(a.estado_en).localeCompare(String(b.estado_en))).map((v) => datos.usuario(v.usuario_id)).filter(Boolean),
    ultima: vs.reduce((m, v) => (String(v.estado_en) > m ? String(v.estado_en) : m), ''),
  })).filter((x) => x.medio).sort((a, b) => b.quienes.length - a.quienes.length || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

export function render(el, { yo }) {
  const pintar = () => {
    const lista = ultimas();
    const quiero = queremosVer();
    const ahora = Date.now();
    const nuevas = datos.todas().filter((v) => visto(v) && ahora - new Date(v.estado_en).getTime() < SEMANA).length;
    const favoritas = datos.todas().filter((v) => v.favorita && ahora - new Date(v.actualizado_en).getTime() < SEMANA).length;
    const vacio = !lista.length && !quiero.length;
    pintarHtml(el, `
      ${cabecera()}
      <div class="cp-cartelera">
        <div class="cp-semana" aria-hidden="${vacio}">
          <i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i>
          <div><small>Sala del grupo · esta semana</small><h1>Ahora en el grupo</h1></div>
          <dl><div><dt>${nuevas}</dt><dd>${nuevas === 1 ? 'entrada nueva' : 'entradas nuevas'}</dd></div><div><dt>${favoritas}</dt><dd>${favoritas === 1 ? 'favorita' : 'favoritas'}</dd></div></dl>
        </div>
        ${vacio ? `
          <div class="cp-vacio">
            ${marquesina('xl')}
            <h1>La sala está vacía</h1>
            <p>Aquí saldrá lo que vea el grupo. Empieza buscando una película o una serie que hayas visto, o una que quieras ver.</p>
            <a class="cp-boton-acento" href="#cp/buscar">${icono('buscar', { tam: 20, color: 'currentColor' })}<span>Buscar</span></a>
          </div>` : ''}
        ${lista.length ? `
          <section class="cp-seccion cp-ahora">
            ${tituloSeccion('Ahora en el grupo')}
            <div class="cp-entradas">
              ${lista.map((v) => entrada(v, { yoId: yo?.id })).join('')}
            </div>
          </section>` : ''}
        ${quiero.length ? `
          <section class="cp-seccion cp-queremos">
            ${tituloSeccion('Lo que más queremos ver')}
            <div class="cp-carrusel" data-scroll="cp-quiero">${quiero.map((x) => tarjetaQuiero(x)).join('')}</div>
            <ol class="cp-ranking-quiero">${quiero.slice(0, 8).map((x, i) => filaQuiero(x, i + 1)).join('')}</ol>
          </section>` : ''}
        ${datos.estadoCarga() === 'fallo' && vacio ? '<p class="cp-error">No se ha podido cargar la sala. <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>' : ''}
        <p class="cp-tmdb-linea">Datos e imágenes de <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </div>`);
  };
  pintar();
  const quitar = datos.suscribir(pintar);
  const clic = (e) => { if (e.target.closest('[data-cp-reintentar]')) datos.refrescar(); };
  el.addEventListener('click', clic);
  return () => { quitar(); el.removeEventListener('click', clic); };
}

