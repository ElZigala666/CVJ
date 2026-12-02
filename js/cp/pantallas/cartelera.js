// Cartelera (Inicio de CP, cp-diseno 03 y 10). Secciones (orden y cuáles, en Ajustes de CP):
//   ahora   "Ahora en el grupo": lo último visto, siempre al día (entradas troqueladas, "Ver más")
//   mejores "Mejor valoradas" por el grupo (con 2 notas o más; si casi no hay, con 1)
//   vistas  "Más vistas" en el grupo
//   quiero  "Las que más queremos ver" (avatares y cuántos quieren)
//   d_…     "Descubrir": filas de TMDB (js/cp/descubrir.js), con más al bajar
//   juntos  "Quieren ver lo mismo que tú": quién tiene en Quiero ver lo mismo que yo
// En escritorio: la marquesina de la sala arriba y las secciones a lo ancho.
import { icono } from '../../icons.js';
import { pintarHtml, avatar, chipLetra, conservarScroll } from '../../ui.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import * as datos from '../datos.js';
import * as cvj from '../../datos.js';
import * as prefs from '../preferencias.js';
import { cabecera, entrada, tarjetaQuiero } from '../piezas.js';
import { rutaPerfil, tituloSeccion, marquesina, visto, esc, poster, rutaMedio, avatares } from '../ui.js';
import { marcas } from '../marcar.js';
import '../recomendaciones.js';
import * as soyese from '../../soyese.js';
import * as desc from '../descubrir.js';
import { htmlMejorRecomendador } from '../../recomendar.js';

const paso = () => (window.matchMedia?.('(min-width: 768px)').matches ? 9 : 4);
let cuantas = 0; // "Ver más" de Ahora en el grupo (las de más), mientras la app está abierta

const activas = () => datos.todas().filter((v) => datos.medio(v.medio_id) && datos.cpActivo(v.usuario_id));

/** Lo último visto (o dejado) por el grupo, lo más reciente primero. */
export function ultimas() {
  return activas().filter(visto).sort((a, b) => String(b.estado_en).localeCompare(String(a.estado_en)));
}

function porMedio(filtro) {
  const por = new Map();
  for (const v of activas()) {
    if (!filtro(v)) continue;
    if (!por.has(v.medio_id)) por.set(v.medio_id, []);
    por.get(v.medio_id).push(v);
  }
  return por;
}
const ultimaDe = (vs) => vs.reduce((m, v) => (String(v.estado_en) > m ? String(v.estado_en) : m), '');

/** Lo que más queremos ver: [{ medio, quienes }], de más a menos. */
export function queremosVer(n = 12) {
  return [...porMedio((v) => v.estado === 'quiero').entries()].map(([id, vs]) => ({
    medio: datos.medio(id),
    quienes: vs.sort((a, b) => String(a.estado_en).localeCompare(String(b.estado_en))).map((v) => datos.usuario(v.usuario_id)).filter(Boolean),
    ultima: ultimaDe(vs),
  })).sort((a, b) => b.quienes.length - a.quienes.length || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Mejor valoradas: media del grupo (2 notas o más; si hay muy pocas así, desde 1). */
function mejores(n = 15) {
  const lista = [...porMedio((v) => visto(v) && v.nota != null).entries()].map(([id, vs]) => ({ medio: datos.medio(id), g: mediaGrupo(vs), ultima: ultimaDe(vs) }));
  const dos = lista.filter((x) => x.g.votos >= 2);
  return (dos.length >= 4 ? dos : lista).sort((a, b) => b.g.media - a.g.media || b.g.votos - a.g.votos || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Más vistas: cuántos del grupo la han visto (o la están viendo). */
function masVistas(n = 15) {
  return [...porMedio(visto).entries()].map(([id, vs]) => ({ medio: datos.medio(id), quienes: vs.map((v) => datos.usuario(v.usuario_id)).filter(Boolean), g: mediaGrupo(vs), ultima: ultimaDe(vs) }))
    .sort((a, b) => b.quienes.length - a.quienes.length || (b.g.media ?? 0) - (a.g.media ?? 0) || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Quién quiere ver lo mismo que yo: [{ usuario, medios }], de más a menos en común. */
function juntos(yoId) {
  const mias = new Set(datos.valoracionesDeUsuario(yoId).filter((v) => v.estado === 'quiero').map((v) => v.medio_id));
  if (!mias.size) return { mias: 0, lista: [] };
  const lista = datos.activos().filter((u) => u.id !== yoId).map((u) => ({
    usuario: u,
    medios: datos.valoracionesDeUsuario(u.id).filter((v) => v.estado === 'quiero' && mias.has(v.medio_id)).map((v) => datos.medio(v.medio_id)).filter(Boolean),
  })).filter((x) => x.medios.length).sort((a, b) => b.medios.length - a.medios.length || a.usuario.nombre.localeCompare(b.usuario.nombre, 'es'));
  return { mias: mias.size, lista };
}

// ---------------------------------------------------------------------------
// Piezas de cada sección
// ---------------------------------------------------------------------------
const cartel = (m, pie, { clave, extra = '' } = {}) => `
  <a class="cp-quiero cp-cartel" href="${rutaMedio(m)}" data-k="${esc(clave)}-${esc(m.id)}" data-sel="${esc(m.id)}">
    ${poster(m, { ancho: 128, clase: 'cp-poster-quiero', franja: true })}
    ${marcas(m, { clase: 'en-poster' })}
    ${extra}
    <span class="cp-quiero-pie">${pie}</span>
  </a>`;

function seccion(id, yoId) {
  if (id === 'ahora') {
    const lista = ultimas();
    if (!lista.length) return '';
    const ver = lista.slice(0, paso() + cuantas);
    // Con los pactos de "Soy ese" de esos días (o los dos últimos), por fecha.
    const hasta = ver.length ? String(ver[ver.length - 1].estado_en) : '';
    const mezcla = [...ver.map((v) => ({ f: String(v.estado_en), h: entrada(v, { yoId }) })),
      ...soyese.eventosActividad('cp').filter((x) => x.fecha >= hasta).map((x) => ({ f: x.fecha, h: soyese.filaActividad(x) }))]
      .sort((a, b) => b.f.localeCompare(a.f));
    return `
      <section class="cp-seccion cp-ahora" data-k="s-ahora">
        ${tituloSeccion('Ahora en el grupo')}
        <div class="cp-entradas" data-lista>${mezcla.map((x) => x.h).join('')}</div>
        ${lista.length > ver.length ? `<button type="button" class="cp-ver-mas" data-cp-mas>Ver más<small>${lista.length - ver.length} más</small></button>` : ''}
      </section>`;
  }
  if (id === 'mejores') {
    const lista = mejores();
    if (!lista.length) return '';
    return `
      <section class="cp-seccion cp-fila-carteles" data-k="s-mejores">
        ${tituloSeccion('Mejor valoradas', { icono: 'favorita' })}
        <div class="cp-carrusel" data-scroll="cp-mejores" data-lista>${lista.map((x, i) => cartel(x.medio,
          `<b class="cp-cartel-nota">${formatearNota(x.g.media)}</b>${chipLetra(notaALetra(x.g.media), 'md2')}<small>${x.g.votos} ${x.g.votos === 1 ? 'nota' : 'notas'}</small>`,
          { clave: 'mv', extra: `<span class="cp-puesto">${i + 1}</span>` })).join('')}</div>
      </section>`;
  }
  if (id === 'vistas') {
    const lista = masVistas();
    if (!lista.length) return '';
    return `
      <section class="cp-seccion cp-fila-carteles" data-k="s-vistas">
        ${tituloSeccion('Más vistas', { icono: 'vista' })}
        <div class="cp-carrusel" data-scroll="cp-vistas" data-lista>${lista.map((x) => cartel(x.medio,
          `${icono('vista', { tam: 16, color: 'var(--cp-texto-2)' })}<small>${x.quienes.length} ${x.quienes.length === 1 ? 'la ha visto' : 'la han visto'}</small>`, { clave: 'mt' })).join('')}</div>
      </section>`;
  }
  if (id === 'quiero') {
    const lista = queremosVer();
    if (!lista.length) return '';
    return `
      <section class="cp-seccion cp-fila-carteles cp-queremos" data-k="s-quiero">
        ${tituloSeccion('Las que más queremos ver', { icono: 'quiero' })}
        <div class="cp-carrusel" data-scroll="cp-quiero" data-lista>${lista.map((x) => tarjetaQuiero(x)).join('')}</div>
      </section>`;
  }
  if (id === 'juntos') {
    const j = juntos(yoId);
    return `
      <section class="cp-seccion cp-juntos" data-k="s-juntos">
        ${tituloSeccion('Quieren ver lo mismo que tú', { icono: 'perfil' })}
        ${!j.mias ? '<p class="cp-pista">Guarda algo con «Quiero verla» y aquí saldrá quién quiere verlo también, para verlo juntos.</p>'
          : !j.lista.length ? '<p class="cp-pista">Nadie más tiene en Quiero ver lo mismo que tú. Todavía.</p>'
          : `<div class="cp-juntos-lista" data-scroll="cp-juntos">${j.lista.map((x) => `
            <a class="cp-juntos-tarjeta" href="#cp/perfil/${esc(x.usuario.id)}" data-k="j-${esc(x.usuario.id)}">
              <span class="cp-juntos-quien">${avatar(x.usuario, 40)}<span><strong>${esc(x.usuario.nombre)}</strong><small>${x.medios.length} en común</small></span></span>
              <span class="cp-juntos-posters">${x.medios.slice(0, 4).map((m) => poster(m, { ancho: 48, clase: 'cp-poster-juntos' })).join('')}${x.medios.length > 4 ? `<b>+${x.medios.length - 4}</b>` : ''}</span>
            </a>`).join('')}</div>`}
      </section>`;
  }
  return '';
}

/** Quien tiene CP activado (yo el primero): tocar uno abre su sala. */
function gente(yoId) {
  const lista = [...datos.activos()].sort((a, b) => (a.id === yoId ? -1 : b.id === yoId ? 1 : a.nombre.localeCompare(b.nombre, 'es')));
  if (lista.length < 2) return '';
  return `
    <section class="el-grupo cp-gente" aria-label="Quién está en CP" data-k="gente">
      <div class="el-grupo-fila" data-scroll="cp-gente">
        ${lista.map((u) => `<a class="el-grupo-persona" href="${rutaPerfil(u.id, yoId)}" data-k="g-${esc(u.id)}">${avatar(u, 52)}<span>${u.id === yoId ? 'Tú' : esc(u.nombre)}</span></a>`).join('')}
        ${soyese.acceso('cp')}
      </div>
    </section>`;
}

export function render(el, { yo }) {
  const pintar = () => {
    const orden = prefs.de().cartelera;
    const vistos = activas().filter(visto);
    const personas = new Set(activas().map((v) => v.usuario_id)).size;
    const vacio = !activas().length;
    // Mejor recomendador va tras lo del grupo; "Descubrir" empieza en su primera fila.
    const primera = orden.findIndex(desc.ES_DESCUBRIR);
    const mejor = vacio ? '' : htmlMejorRecomendador('cp', (t) => tituloSeccion(t, { icono: 'compartir' }));
    const cabDesc = '<h2 class="cp-desc-cab" data-k="desc-t">Descubrir</h2>';
    const trozos = orden.map((id, i) => `${i === primera ? `${mejor}${cabDesc}` : ''}${desc.ES_DESCUBRIR(id) ? desc.htmlSeccion(id) : vacio ? '' : seccion(id, yo?.id)}`);
    const cuerpo = `${trozos.join('')}${primera < 0 ? mejor : ''}${orden.includes('d_mas') ? desc.htmlMas(!orden.includes('d_porque')) : ''}`;
    conservarScroll(el, () => pintarHtml(el, `
      ${cabecera()}
      <div class="cp-cartelera">
        ${gente(yo?.id)}
        <div class="cp-semana"${vacio ? ' hidden' : ''}>
          <i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i>
          <div><small>Sala del grupo</small><h1>Cartelera</h1></div>
          <dl><div><dt>${vistos.length}</dt><dd>${vistos.length === 1 ? 'entrada' : 'entradas'}</dd></div><div><dt>${personas}</dt><dd>${personas === 1 ? 'persona' : 'personas'} en la sala</dd></div></dl>
        </div>
        <a class="cp-aldia-entrada" href="#cp/aldia">
          ${icono('vista', { tam: 22, color: 'currentColor' })}
          <span><strong>Ponerse al día</strong><small>Marca de un vistazo lo que ya has visto</small></span>
          ${icono('adelante', { tam: 18, color: 'currentColor' })}
        </a>
        ${vacio ? `
          <div class="cp-vacio">
            ${marquesina('xl')}
            <h1>La sala está vacía</h1>
            <p>Aquí saldrá lo que vea el grupo. Empieza buscando una película o una serie que hayas visto, o una que quieras ver.</p>
            <a class="cp-boton-acento" href="#cp/buscar">${icono('buscar', { tam: 20, color: 'currentColor' })}<span>Buscar</span></a>
          </div>` : ''}
        ${cuerpo}
        ${datos.estadoCarga() === 'fallo' && vacio ? '<p class="cp-error">No se ha podido cargar la sala. <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>' : ''}
        <p class="cp-tmdb-linea">Datos e imágenes de <a href="https://www.themoviedb.org/" target="_blank" rel="noopener">TMDB</a>. This product uses the TMDB API but is not endorsed or certified by TMDB.</p>
      </div>`));
    vigia?.mirar();
  };
  let vigia = null;
  pintar();
  vigia = desc.observar(el, pintar);
  vigia.mirar();
  const quitarDatos = datos.suscribir(pintar);
  const quitarSe = soyese.suscribir(pintar);
  const quitar = () => { quitarDatos(); quitarSe(); };
  const quitarCvj = cvj.suscribir(pintar); // el orden de las secciones va en la cuenta
  const clic = (e) => {
    if (e.target.closest('[data-cp-reintentar]')) datos.refrescar();
    if (e.target.closest('[data-cp-mas]')) { cuantas += paso(); pintar(); }
  };
  el.addEventListener('click', clic);
  return () => { vigia.quitar(); quitar(); quitarCvj(); el.removeEventListener('click', clic); };
}
