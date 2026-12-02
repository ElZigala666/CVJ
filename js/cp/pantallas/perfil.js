// Perfil de CP, "Mi sala" (cp-diseno 08 y 09): cabecera de terciopelo con la marquesina, películas
// y series vistas y nota media; la tier list conjunta (Todo / Películas / Series) con el componente
// de CVJ; "Mis películas favoritas", "Mis series favoritas" y "Quiero ver". Pestañas: sala,
// Biblioteca y Afinidad (la mía) o Comparar (la de otro): js/cp/afinidad.js.
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import * as cvj from '../../datos.js';
import { pintarHtml, chipLetra, avatar, conservarScroll } from '../../ui.js';
import { volver, rutaInterna } from '../../navegacion.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import { clicTiers, cambioTiers } from '../../vistas-perfil.js';
import * as datos from '../datos.js';
import { botonCvj, botonHex, botonAvisos, botonLupa, botonLogo } from '../piezas.js';
import { htmlTiersCp } from '../tiers.js';
import { tocan } from './sagas.js';
import { porRevisar } from '../grupo.js';
import '../recomendaciones.js';
import * as soyese from '../../soyese.js';
import { htmlMisRecomendaciones, pendientes } from '../../recomendar.js';
import { htmlComparar } from '../afinidad.js';
import { montarBiblioteca } from '../biblioteca.js';
import * as prefs from '../preferencias.js';
import { urlFondo } from '../tmdb.js';
import { esc, poster, rutaMedio, tituloSeccion, visto } from '../ui.js';
import { marcas } from '../marcar.js';

let filtro = 'todo'; // de la tier list, mientras la app está abierta

function carrusel(ms, { clave, pie = null, franja = true, conMarcas = false } = {}) {
  return `<div class="cp-carrusel" data-scroll="${esc(clave)}" data-lista>${ms.map((m) => `
    <a class="cp-mini" href="${rutaMedio(m.medio ?? m)}" data-k="${esc(clave)}-${esc((m.medio ?? m).id)}" data-sel="${esc((m.medio ?? m).id)}">
      ${poster(m.medio ?? m, { ancho: 96, clase: 'cp-poster-mini', franja })}
      ${conMarcas ? marcas(m.medio ?? m, { clase: 'en-poster' }) : ''}
      ${pie ? `<span class="cp-mini-pie">${pie(m)}</span>` : ''}
    </a>`).join('')}</div>`;
}

export function render(el, { params }) {
  const yo = usuarioActual();
  const id = params[1] || yo.id;
  const esMio = id === yo.id;
  const pestanas = [['sala', 'Su sala'], ['biblioteca', 'Biblioteca'], ['comparar', 'Comparar']];
  let pestana = esMio ? 'sala' : params[2] === 'favoritas' ? 'biblioteca' : pestanas.some((x) => x[0] === params[2]) ? params[2] : 'sala';
  const bib = { caja: null, quitar: null };

  const pintar = () => {
    const u = datos.usuario(id);
    if (!u) {
      el.innerHTML = `<div class="cp-ficha-barra">${botonCvj()}</div><div class="cp-vacio"><p>${cvj.estadoCarga() === 'frescos' ? 'Esta sala no existe.' : 'Cargando…'}</p></div>`;
      return;
    }
    if (!esMio && !u.cp_activo) {
      el.innerHTML = `<div class="cp-ficha-barra"><button type="button" class="cp-ficha-atras" data-cp-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>${botonHex()}</div><div class="cp-vacio"><p>${esc(u.nombre)} no tiene CP activado.</p></div>`;
      return;
    }
    if (!el.hidden) document.title = esMio ? 'CP · Mi sala' : `CP · ${u.nombre}`;
    const mias = datos.valoracionesDeUsuario(id).filter((v) => datos.medio(v.medio_id));
    const conMedio = (v) => ({ v, medio: datos.medio(v.medio_id) });
    const vistas = mias.filter(visto);
    const pelis = vistas.filter((v) => datos.medio(v.medio_id).tipo === 'pelicula' && v.estado === 'vista').length;
    const series = vistas.filter((v) => datos.medio(v.medio_id).tipo === 'serie' && v.estado === 'vista').length;
    const g = mediaGrupo(vistas);
    const porFecha = (a, b) => String(b.v.estado_en).localeCompare(String(a.v.estado_en));
    const favPelis = mias.filter((v) => v.favorita && datos.medio(v.medio_id).tipo === 'pelicula').map(conMedio).sort(porFecha);
    const favSeries = mias.filter((v) => v.favorita && datos.medio(v.medio_id).tipo === 'serie').map(conMedio).sort(porFecha);
    const quiere = mias.filter((v) => v.estado === 'quiero').map(conMedio).sort(porFecha);
    const viendo = mias.filter((v) => v.estado === 'viendo').map(conMedio).sort(porFecha);
    const verTodo = (ruta, n) => (esMio && n ? `<a class="cp-mas" href="#cp/biblioteca/${ruta}">${n} ›</a>` : String(n));
    const sus = esMio ? 'Mis' : 'Sus';

    conservarScroll(el, () => pintarHtml(el, `
      <div class="cp-perfil">
        ${cabeceraSala(u)}
        <div class="cp-ficha-barra">
          ${esMio ? '' : `<button type="button" class="cp-ficha-atras" data-cp-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>`}
          ${esMio ? botonCvj() : botonHex()}
          ${esMio ? `${botonLogo()}${botonLupa('en-sala')}${botonAvisos('en-sala')}<button type="button" class="cp-ficha-atras" data-cp-ajustes aria-label="Ajustes de CP">${icono('ajustes', { tam: 20, color: 'currentColor' })}</button>` : ''}
        </div>
        <section class="cp-perfil-cab">
          <div class="cp-perfil-marquesina">
            <i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i>
            ${avatar(u, 58)}
            <span><small>${esMio ? 'Mi sala' : 'En cartel'}</small><strong>${esc(u.nombre)}</strong></span>
          </div>
          <div class="cp-perfil-datos">
            <div><b>${pelis}</b><small>${pelis === 1 ? 'Película vista' : 'Películas vistas'}</small></div>
            <div><b>${series}</b><small>${series === 1 ? 'Serie vista' : 'Series vistas'}</small></div>
            <div>${g.media != null ? `<b>${formatearNota(g.media)}${chipLetra(notaALetra(g.media), 'md2')}</b>` : '<b>—</b>'}<small>Nota media</small></div>
          </div>
        </section>
        ${esMio ? `<a class="cp-boton-acento cp-sala-aldia" href="#cp/aldia">Ponerse al día${porRevisar(id).length ? ` · ${porRevisar(id).length} por revisar` : ''}</a>${enlacesSala(mias)}` : `
        <div class="cp-perfil-pestanas">
          <div class="cp-segmentado" role="tablist" aria-label="Sala">
            ${pestanas.map(([v, t]) => `<button type="button" role="tab" class="${pestana === v ? 'activo' : ''}" aria-selected="${pestana === v}" data-cp-ppestana="${v}">${t}</button>`).join('')}
          </div>
        </div>`}
        ${pestana === 'biblioteca' ? '<div class="cp-biblioteca" data-propio data-k="bib"></div>'
          : pestana === 'comparar' ? htmlComparar(cvj.usuario(yo.id) ?? yo, u)
          : `<div class="cp-perfil-cuerpo">
          <div class="cp-perfil-col">
            ${esMio ? '' : soyese.htmlVitrina(id, 'cp', (t) => tituloSeccion(t)).replace('class="se-vitrina"', 'class="se-vitrina cp-seccion"')}
            ${esMio ? '' : `<section class="cp-seccion cp-perfil-tiers" id="cp-tiers">
              ${tituloSeccion('Su tier list')}
              <div class="cp-segmentado" role="tablist" aria-label="Qué enseñar">
                ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="${filtro === v ? 'activo' : ''}" aria-selected="${filtro === v}" data-cp-tfiltro="${v}">${t}</button>`).join('')}
              </div>
              <div class="cp-tiers">${htmlTiersCp(id, filtro)}</div>
              <p class="cp-leyenda"><i class="cp-leyenda-franja"></i>La franja dorada marca las series</p>
            </section>`}
          </div>
          <div class="cp-perfil-col">
            ${viendo.length ? `<section class="cp-seccion" id="cp-viendo">${tituloSeccion(esMio ? 'Viendo ahora' : 'Está viendo', { icono: 'viendo', extra: verTodo('viendo', viendo.length) })}${carrusel(viendo, { clave: 'cp-viendo', conMarcas: !esMio, pie: (x) => (x.v.temporada ? `T${x.v.temporada}` : '') })}</section>` : ''}
            <section class="cp-seccion">
              ${tituloSeccion(`${sus} películas favoritas`, { icono: 'favorita', extra: verTodo('favoritas', favPelis.length) })}
              ${favPelis.length ? carrusel(favPelis, { clave: 'cp-fp', conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Marca la estrella en una película para tenerla aquí.' : 'Ninguna todavía.'}</p>`}
            </section>
            <section class="cp-seccion">
              ${tituloSeccion(`${sus} series favoritas`, { icono: 'favorita', extra: verTodo('favoritas', favSeries.length) })}
              ${favSeries.length ? carrusel(favSeries, { clave: 'cp-fs', franja: false, conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Marca la estrella en una serie para tenerla aquí.' : 'Ninguna todavía.'}</p>`}
            </section>
            <section class="cp-seccion" id="cp-quiere">
              ${tituloSeccion(esMio ? 'Quiero ver' : 'Quiere ver', { icono: 'quiero', extra: verTodo('quiero', quiere.length) })}
              ${quiere.length ? carrusel(quiere, { clave: 'cp-quiere', conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Lo que guardes con «Quiero verla» sale aquí.' : 'Nada por ahora.'}</p>`}
            </section>
            ${esMio ? '' : htmlMisRecomendaciones('cp', id, (t) => tituloSeccion(t, { icono: 'compartir' }))}
          </div>
        </div>`}
      </div>`));
    // Biblioteca: la pinta js/cp/biblioteca.js (con su buscador y filtros).
    const caja = el.querySelector('.cp-biblioteca');
    if (caja && caja !== bib.caja) { bib.quitar?.(); bib.caja = caja; bib.quitar = montarBiblioteca(caja, id, params[2] === 'favoritas' ? 'favoritas' : null); }
    if (!caja && bib.caja) { bib.quitar?.(); bib.caja = null; bib.quitar = null; }
  };

  const clic = (e) => {
    if (e.target.closest('[data-cp-atras]')) { volver('#cp'); return; }
    if (e.target.closest('[data-cp-ajustes]')) { import('../ajustes.js').then((m) => m.abrirAjustesCp()); return; }
    const pp = e.target.closest('[data-cp-ppestana]');
    if (pp) { pestana = pp.dataset.cpPpestana; rutaInterna(`#cp/perfil/${id}${pestana === 'sala' ? '' : `/${pestana}`}`); pintar(); return; }
    const f = e.target.closest('[data-cp-tfiltro]');
    if (f) { filtro = f.dataset.cpTfiltro; pintar(); return; }
    clicTiers(e);
  };
  const cambio = (e) => cambioTiers(e);
  el.addEventListener('click', clic);
  el.addEventListener('change', cambio);
  pintar();
  const quitarCp = datos.suscribir(pintar);
  const quitarSe = soyese.suscribir(pintar);
  const quitar = () => { quitarCp(); quitarSe(); };
  const quitarCvj = cvj.suscribir(pintar);
  return () => { quitar(); quitarCvj(); bib.quitar?.(); el.removeEventListener('click', clic); el.removeEventListener('change', cambio); };
}

/** Mi sala resume: cada sección lleva a su pantalla. */
function enlacesSala(mias) {
  const yo = usuarioActual().id;
  const n = (f) => mias.filter(f).length;
  const sagas = tocan();
  const recs = pendientes('cp', yo).length;
  const sinColocar = n((v) => v.estado === 'vista' && v.nota == null);
  const suyos = soyese.asignaciones('cp').filter((a) => a.usuario_id === yo).length;
  const t = (ruta, titulo, sub, cuenta = 0) => `<a class="cp-tarjeta cp-sala-enlace" href="#cp/${ruta}" data-k="se-${ruta}"><strong>${titulo}${cuenta ? `<b class="cp-contador">${cuenta}</b>` : icono('adelante', { tam: 16, color: 'currentColor' })}</strong><small>${esc(sub)}</small></a>`;
  return `<nav class="cp-sala-enlaces" aria-label="Secciones de Mi sala">
    ${t('biblioteca', 'Biblioteca', `${n((v) => v.estado === 'vista')} vistas · ${n((v) => v.estado === 'quiero')} por ver`)}
    ${t('tiers', 'Tier list', sinColocar ? `${sinColocar} sin colocar` : 'Todo colocado')}
    ${t('sagas', 'Sagas', sagas.length ? `Te toca ${sagas[0].siguiente.p.titulo}` : 'Las que sigo')}
    ${t('soyese', 'Soy ese', suyos ? `${suyos} ${suyos === 1 ? 'personaje' : 'personajes'}` : 'Elige quién eres', soyese.pendientesPara(yo, 'cp').length)}
    ${t('afinidad', 'Afinidad', 'Con quién coincides')}
    ${t('recomendaciones', 'Recomendaciones', recs ? `${recs} sin responder` : 'Las tuyas y las suyas', recs)}
  </nav>`;
}

/** La cabecera de la sala: el telón (por defecto), el fondo de una película o serie, o lisa. */
function cabeceraSala(u) {
  const c = prefs.de(u.id).cabecera;
  const m = c.tipo === 'arte' && c.medio ? datos.medio(c.medio) : null;
  const url = m?.fondo ? urlFondo(m.fondo, window.innerWidth >= 768 ? 1280 : 780) : null;
  if (url) return `<div class="cp-perfil-telon arte" aria-hidden="true"><img src="${esc(url)}" alt="" decoding="async" onload="this.classList.add('ok')"></div>`;
  if (c.tipo === 'liso') return '<div class="cp-perfil-telon liso" aria-hidden="true"></div>';
  return '<div class="cp-perfil-telon" aria-hidden="true"></div>';
}
