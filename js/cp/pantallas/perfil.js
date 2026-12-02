// Perfil de CP, "Mi sala" (cp-diseno 08 y 09): cabecera de terciopelo con la marquesina, películas
// y series vistas y nota media; la tier list conjunta (Todo / Películas / Series) con el componente
// de CVJ; "Mis películas favoritas", "Mis series favoritas" y "Quiero ver". En la de otro, además:
// lo que habéis visto los dos (con las dos notas) y lo que queréis ver los dos.
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import * as cvj from '../../datos.js';
import { pintarHtml, chipLetra, avatar, conservarScroll } from '../../ui.js';
import { volver } from '../../navegacion.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import { clicTiers, cambioTiers } from '../../vistas-perfil.js';
import * as datos from '../datos.js';
import { botonCvj, botonAvisos } from '../piezas.js';
import { htmlTiersCp, bandeja } from '../tiers.js';
import { montarBiblioteca } from '../biblioteca.js';
import * as prefs from '../preferencias.js';
import { urlFondo } from '../tmdb.js';
import { esc, poster, rutaMedio, tituloSeccion, visto } from '../ui.js';
import { marcas } from '../marcar.js';

let filtro = 'todo'; // de la tier list, mientras la app está abierta

const inicialDe = (u) => esc(u?.inicial || u?.nombre?.[0] || '?');

function carrusel(ms, { clave, pie = null, franja = true, conMarcas = false } = {}) {
  return `<div class="cp-carrusel" data-scroll="${esc(clave)}">${ms.map((m) => `
    <a class="cp-mini" href="${rutaMedio(m.medio ?? m)}" data-k="${esc(clave)}-${esc((m.medio ?? m).id)}">
      ${poster(m.medio ?? m, { ancho: 96, clase: 'cp-poster-mini', franja })}
      ${conMarcas ? marcas(m.medio ?? m, { clase: 'en-poster' }) : ''}
      ${pie ? `<span class="cp-mini-pie">${pie(m)}</span>` : ''}
    </a>`).join('')}</div>`;
}

export function render(el, { params }) {
  const yo = usuarioActual();
  const id = params[1] && !['tiers', 'quiero', 'viendo', 'biblioteca', 'favoritas'].includes(params[1]) ? params[1] : yo.id;
  const esMio = id === yo.id;
  let primera = true;
  let pestana = ['biblioteca', 'favoritas'].includes(params[2]) ? 'biblioteca' : 'sala';
  const bib = { caja: null, quitar: null };

  const pintar = () => {
    const u = datos.usuario(id);
    if (!u) {
      el.innerHTML = `<div class="cp-ficha-barra">${botonCvj()}</div><div class="cp-vacio"><p>${cvj.estadoCarga() === 'frescos' ? 'Esta sala no existe.' : 'Cargando…'}</p></div>`;
      return;
    }
    if (!esMio && !u.cp_activo) {
      el.innerHTML = `<div class="cp-ficha-barra"><button type="button" class="cp-ficha-atras" data-cp-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>${botonCvj('flotante')}</div><div class="cp-vacio"><p>${esc(u.nombre)} no tiene CP activado.</p></div>`;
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
    const sus = esMio ? 'Mis' : 'Sus';

    // Con otro: lo de los dos.
    let comunes = '';
    if (!esMio) {
      const mio = new Map(datos.valoracionesDeUsuario(yo.id).map((v) => [v.medio_id, v]));
      const ambos = vistas.filter((v) => visto(mio.get(v.medio_id))).map((v) => ({ v, yo: mio.get(v.medio_id), medio: datos.medio(v.medio_id) }))
        .sort((a, b) => ((b.v.nota != null && b.yo.nota != null) - (a.v.nota != null && a.yo.nota != null)) || porFecha(a, b));
      const querer = quiere.filter((x) => mio.get(x.v.medio_id)?.estado === 'quiero');
      const ini = inicialDe(u);
      comunes = `
        ${ambos.length ? `
          <section class="cp-seccion">
            ${tituloSeccion(`Visto por ti y por ${u.nombre}`, { extra: String(ambos.length) })}
            <div class="cp-carrusel cp-comunes" data-scroll="cp-comunes">${ambos.map((x) => `
              <a class="cp-mini grande" href="${rutaMedio(x.medio)}" data-k="c-${esc(x.medio.id)}">
                ${poster(x.medio, { ancho: 104, clase: 'cp-poster-comun', franja: true })}
                <span class="cp-dos-notas"><span>Tú <b>${x.yo.nota != null ? formatearNota(x.yo.nota) : '—'}</b></span><span>${ini} <b>${x.v.nota != null ? formatearNota(x.v.nota) : '—'}</b></span></span>
              </a>`).join('')}</div>
          </section>` : ''}
        ${querer.length ? `
          <section class="cp-seccion">
            ${tituloSeccion(`Queréis ver tú y ${u.nombre}`, { extra: String(querer.length) })}
            ${carrusel(querer, { clave: 'cp-querer' })}
          </section>` : ''}`;
    }

    conservarScroll(el, () => pintarHtml(el, `
      <div class="cp-perfil">
        ${cabeceraSala(u)}
        <div class="cp-ficha-barra">
          ${esMio ? '' : `<button type="button" class="cp-ficha-atras" data-cp-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}</button>`}
          ${botonCvj(esMio ? '' : 'flotante')}
          ${esMio ? `${botonAvisos('en-sala')}<button type="button" class="cp-ficha-atras" data-cp-ajustes aria-label="Ajustes de CP">${icono('ajustes', { tam: 20, color: 'currentColor' })}</button>` : ''}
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
        <div class="cp-perfil-pestanas">
          <div class="cp-segmentado" role="tablist" aria-label="Sala">
            ${[['sala', esMio ? 'Mi sala' : 'Su sala'], ['biblioteca', 'Biblioteca']].map(([v, t]) => `<button type="button" role="tab" class="${pestana === v ? 'activo' : ''}" aria-selected="${pestana === v}" data-cp-ppestana="${v}">${t}</button>`).join('')}
          </div>
          ${esMio ? `<a class="cp-aldia-atajo" href="#cp/aldia">${icono('vista', { tam: 18, color: 'currentColor' })}<span>Ponerse al día</span></a>` : ''}
        </div>
        ${pestana === 'biblioteca' ? '<div class="cp-biblioteca" data-propio data-k="bib"></div>' : `<div class="cp-perfil-cuerpo">
          <div class="cp-perfil-col">
            ${comunes}
            <section class="cp-seccion cp-perfil-tiers" id="cp-tiers">
              ${tituloSeccion(esMio ? 'Mi tier list' : 'Su tier list')}
              ${esMio ? bandeja(id) : ''}
              <div class="cp-segmentado" role="tablist" aria-label="Qué enseñar">
                ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="${filtro === v ? 'activo' : ''}" aria-selected="${filtro === v}" data-cp-tfiltro="${v}">${t}</button>`).join('')}
              </div>
              <div class="cp-tiers">${htmlTiersCp(id, filtro)}</div>
              <p class="cp-leyenda"><i class="cp-leyenda-franja"></i>La franja dorada marca las series</p>
            </section>
          </div>
          <div class="cp-perfil-col">
            ${viendo.length ? `<section class="cp-seccion" id="cp-viendo">${tituloSeccion(esMio ? 'Viendo ahora' : 'Está viendo', { icono: 'viendo', extra: String(viendo.length) })}${carrusel(viendo, { clave: 'cp-viendo', conMarcas: !esMio, pie: (x) => (x.v.temporada ? `T${x.v.temporada}` : '') })}</section>` : ''}
            <section class="cp-seccion">
              ${tituloSeccion(`${sus} películas favoritas`, { icono: 'favorita', extra: String(favPelis.length) })}
              ${favPelis.length ? carrusel(favPelis, { clave: 'cp-fp', conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Marca la estrella en una película para tenerla aquí.' : 'Ninguna todavía.'}</p>`}
            </section>
            <section class="cp-seccion">
              ${tituloSeccion(`${sus} series favoritas`, { icono: 'favorita', extra: String(favSeries.length) })}
              ${favSeries.length ? carrusel(favSeries, { clave: 'cp-fs', franja: false, conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Marca la estrella en una serie para tenerla aquí.' : 'Ninguna todavía.'}</p>`}
            </section>
            <section class="cp-seccion" id="cp-quiere">
              ${tituloSeccion(esMio ? 'Quiero ver' : 'Quiere ver', { icono: 'quiero', extra: String(quiere.length) })}
              ${quiere.length ? carrusel(quiere, { clave: 'cp-quiere', conMarcas: !esMio }) : `<p class="cp-pista">${esMio ? 'Lo que guardes con «Quiero verla» sale aquí.' : 'Nada por ahora.'}</p>`}
            </section>
          </div>
        </div>`}
      </div>`));
    // Biblioteca: la pinta js/cp/biblioteca.js (con su buscador y filtros).
    const caja = el.querySelector('.cp-biblioteca');
    if (caja && caja !== bib.caja) { bib.quitar?.(); bib.caja = caja; bib.quitar = montarBiblioteca(caja, id, params[2] === 'favoritas' ? 'favoritas' : null); }
    if (!caja && bib.caja) { bib.quitar?.(); bib.caja = null; bib.quitar = null; }
    // #cp/perfil/{id}/tiers: directamente en su tier list.
    const ancla = { tiers: '#cp-tiers', quiero: '#cp-quiere', viendo: '#cp-viendo' }[params[2]];
    if (primera && ancla) requestAnimationFrame(() => el.querySelector(ancla)?.scrollIntoView({ block: 'start' }));
    primera = false;
  };

  const clic = (e) => {
    if (e.target.closest('[data-cp-atras]')) { volver('#cp'); return; }
    if (e.target.closest('[data-cp-ajustes]')) { import('../ajustes.js').then((m) => m.abrirAjustesCp()); return; }
    const pp = e.target.closest('[data-cp-ppestana]');
    if (pp) { pestana = pp.dataset.cpPpestana; pintar(); return; }
    const f = e.target.closest('[data-cp-tfiltro]');
    if (f) { filtro = f.dataset.cpTfiltro; pintar(); return; }
    clicTiers(e);
  };
  const cambio = (e) => cambioTiers(e);
  el.addEventListener('click', clic);
  el.addEventListener('change', cambio);
  pintar();
  const quitar = datos.suscribir(pintar);
  const quitarCvj = cvj.suscribir(pintar);
  return () => { quitar(); quitarCvj(); bib.quitar?.(); el.removeEventListener('click', clic); el.removeEventListener('change', cambio); };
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
