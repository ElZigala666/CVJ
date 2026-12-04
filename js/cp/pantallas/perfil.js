// Mi sala (#cp/perfil, cp-diseno-v2 06 y 17) y la sala de otro (#cp/perfil/{id}, 07): un resumen. Cada
// bloque lleva a su pantalla: las mías (#cp/biblioteca, #cp/tiers…) o las suyas (#cp/perfil/{id}/…).
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import * as cvj from '../../datos.js';
import { pintarHtml, chipLetra, avatar, conservarScroll, miles } from '../../ui.js';
import { formatearNota, notaALetra, mediaGrupo, LETRAS } from '../../notas.js';
import * as datos from '../datos.js';
import { botonCvj, botonHex, botonAvisos, botonLupa } from '../piezas.js';
import { sinNota, rangosDe } from '../tiers.js';
import { tocan } from './sagas.js';
import { porRevisar } from '../grupo.js';
import '../recomendaciones.js';
import * as soyese from '../../soyese.js';
import { htmlMisRecomendaciones, pendientes } from '../../recomendar.js';
import { comparar, afines } from '../afinidad.js';
import { elegirParaRecomendar } from '../recomendar-a.js';
import * as prefs from '../preferencias.js';
import { urlFondo } from '../tmdb.js';
import { esc, poster, rutaMedio, tituloSeccion, visto } from '../ui.js';
import { marcas } from '../marcar.js';

let favTipo = 'pelicula';
// Escritorio e iPad (≥ 768 px): la sala en varias columnas, con la tier list y las favoritas grandes.
const MQ = '(min-width: 768px)';
const ancha = () => !!window.matchMedia?.(MQ).matches;
const mas = (ruta, t) => `<a class="cp-mas" href="${ruta}">${t} ›</a>`;
const MES = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

/** Horas vistas: lo que dura cada película; las series, por sus episodios (≈ 40 min si no se sabe). */
function horas(vistas) {
  let min = 0;
  let aprox = false;
  for (const v of vistas) {
    const m = datos.medio(v.medio_id);
    if (m.tipo === 'pelicula') { if (v.estado === 'vista') min += Number(m.duracion) || 0; continue; }
    const parte = v.estado === 'vista' || !m.temporadas ? (v.estado === 'vista' ? 1 : 0) : Math.min(1, (Number(v.temporada) || 0) / m.temporadas);
    min += (Number(m.episodios) || 0) * 40 * parte;
    if (parte) aprox = true;
  }
  return { n: Math.round(min / 60), aprox };
}

const minis = (ms) => `<span class="cp-tile-minis">${ms.filter(Boolean).slice(0, 4).map((m) => poster(m, { ancho: 34 })).join('')}</span>`;

/** Un bloque del resumen. movil = html; der, texto y fotos = la versión de escritorio. */
const tile = ({ ruta, titulo, movil, der = '', texto = '', fotos = '', cuenta = 0, aviso = false }) => `
  <a class="cp-tile${aviso ? ' aviso' : ''}" href="${ruta}" data-k="t-${esc(titulo)}">
    <h3>${titulo}${cuenta ? `<b class="cp-contador">${cuenta}</b>` : `<i class="solo-movil">${icono('adelante', { tam: 14, color: 'currentColor' })}</i>`}<small class="solo-esc">${esc(der)}</small></h3>
    <div class="solo-movil">${movil}</div>
    <p class="solo-esc">${esc(texto)}</p>${fotos ? `<div class="solo-esc">${fotos}</div>` : ''}
  </a>`;

function tiles(uid, esMio, mias, sinTier = false) {
  const r = (x) => (esMio ? `#cp/${x}` : `#cp/perfil/${esc(uid)}/${x}`);
  const n = (e) => mias.filter((v) => v.estado === e).length;
  const recientes = [...mias].filter(visto).sort((a, b) => String(b.estado_en).localeCompare(String(a.estado_en))).map((v) => datos.medio(v.medio_id));
  const rangos = rangosDe(uid);
  const max = Math.max(1, ...LETRAS.map((l) => rangos[l].length));
  const sin = esMio ? sinNota(uid).length : 0;
  const sagas = tocan(uid);
  const se = soyese.asignaciones('cp').filter((a) => a.usuario_id === uid).sort((a, b) => soyese.porImportancia(a.personaje, b.personaje));
  const yo = usuarioActual().id;
  const disputas = se.filter((a) => soyese.enDisputa(a.personaje_id) && (esMio || soyese.dePersonaje(a.personaje_id).some((x) => x.usuario_id === yo)));
  const props = esMio ? soyese.pendientesPara(uid, 'cp').length : 0;
  const rivales = disputas[0] ? soyese.dePersonaje(disputas[0].personaje_id).filter((x) => x.usuario_id !== uid).map((x) => (x.usuario_id === yo ? 'ti' : datos.usuario(x.usuario_id)?.nombre)).join(' y ') : '';
  const textoSe = [plural(se.length, 'personaje', 'personajes'), disputas.length ? (esMio ? plural(disputas.length, 'disputa', 'disputas') : `${disputas.length} en disputa contigo`) : '', props ? plural(props, 'propuesta', 'propuestas') : ''].filter(Boolean).join(' · ');
  const salida = [
    tile({
      ruta: r('biblioteca'), titulo: 'Biblioteca', der: String(mias.length), fotos: minis(recientes),
      texto: `${n('vista')} vistas · ${n('viendo')} viendo · ${n('quiero')} quiero ver · ${n('dejada')} dejadas`,
      movil: `<dl class="cp-tile-datos"><dt>Vistas</dt><dd>${n('vista')}</dd><dt>Viendo</dt><dd>${n('viendo')}</dd><dt>Quiero ver</dt><dd>${n('quiero')}</dd><dt>${esMio ? 'La dejé' : 'La dejó'}</dt><dd>${n('dejada')}</dd></dl>`,
    }),
    sinTier ? '' : tile({
      ruta: r('tiers'), titulo: 'Tier list', der: sin ? `${sin} sin colocar` : '',
      texto: LETRAS.slice(0, 3).map((l) => `${rangos[l].length} en ${l}`).join(' · '), fotos: minis(LETRAS.flatMap((l) => rangos[l]).map((x) => x.medio)),
      movil: `<span class="cp-tile-barras">${LETRAS.map((l) => `<span><i data-tier="${l}" style="height:${Math.max(2, Math.round((rangos[l].length / max) * 42))}px"></i>${l}</span>`).join('')}</span>${sin ? `<em>${sin} sin colocar</em>` : ''}`,
    }),
    tile({
      ruta: r('sagas'), titulo: 'Sagas', der: sagas.length ? `${sagas.length} por terminar` : '',
      texto: sagas.length ? `Le toca ${sagas[0].siguiente.p.titulo}`.replace('Le', esMio ? 'Te' : 'Le') : 'Nada pendiente', fotos: sagas.length ? minis(sagas[0].partes.map((x) => x.m)) : '',
      movil: sagas.length ? `<span class="cp-tile-saga">${poster(sagas[0].siguiente.m, { ancho: 34 })}<span><small>${esMio ? 'Te toca' : 'Le toca'}</small><strong>${esc(sagas[0].siguiente.p.titulo)}</strong></span></span><small>${sagas.length} por terminar</small>` : `<small>${esMio ? 'Las sagas que sigues' : 'Nada por terminar'}</small>`,
    }),
    tile({
      ruta: r('soyese'), titulo: 'Soy ese', der: props ? plural(props, 'propuesta', 'propuestas') : '', aviso: props > 0,
      texto: disputas.length ? `${plural(se.length, 'personaje', 'personajes')} · disputa por ${disputas[0].personaje.nombre} con ${rivales}` : se.length ? plural(se.length, 'personaje', 'personajes') : 'Sin personajes todavía',
      fotos: se.length ? `<span class="cp-tile-minis">${se.slice(0, 4).map((a) => soyese.foto(a.personaje, 40)).join('')}</span>` : '',
      movil: `${se.length ? `<span class="cp-tile-se">${se.slice(0, 3).map((a) => soyese.foto(a.personaje, 44)).join('')}</span>` : ''}<small>${se.length || props ? esc(textoSe) : esMio ? 'Elige quién eres' : 'Sin personajes todavía'}</small>`,
    }),
  ];
  if (esMio) {
    const af = afines(uid);
    const con = af.filter((x) => x.c.afinidad != null);
    const recs = pendientes('cp', uid);
    const t = (x) => datos.medio(x.medio_id)?.titulo ?? '';
    salida.push(tile({
      ruta: '#cp/afinidad', titulo: 'Afinidad', der: con[0] ? `${con[0].u.nombre} ${con[0].c.afinidad}%` : '',
      texto: con.length > 1 ? con.slice(1, 3).map((x) => `${x.u.nombre} ${x.c.afinidad}%`).join(' · ') : 'Con quién coincides', fotos: con.length ? `<span class="cp-tile-minis">${con.slice(0, 4).map((x) => avatar(x.u, 40)).join('')}</span>` : '',
      movil: con.length ? con.slice(0, 2).map((x) => `<span class="cp-tile-afin">${avatar(x.u, 22)}<span>${esc(x.u.nombre)}</span><b>${x.c.afinidad}%</b></span>`).join('') : '<small>Aparece con 3 títulos puntuados en común</small>',
    }), tile({
      ruta: '#cp/recomendaciones', titulo: 'Recomendaciones', cuenta: recs.length, aviso: recs.length > 0, der: recs.length ? `${recs.length} sin responder` : '',
      texto: recs.length ? recs.slice(0, 2).map((x) => `${datos.usuario(x.de)?.nombre}: ${t(x)}`).join(' · ') : 'Nada por responder', fotos: recs.length ? minis(recs.map((x) => datos.medio(x.medio_id))) : '',
      movil: recs.length ? `<small>${esc(datos.usuario(recs[0].de)?.nombre ?? '')} te recomienda</small><strong>${esc(t(recs[0]))}</strong><small>${recs.length} sin responder</small>` : '<small>Nada por responder</small>',
    }));
  }
  return `<section class="cp-tiles${esMio ? '' : ' de-otro'}">${salida.join('')}</section>`;
}

/** Escritorio e iPad: la tier list a la vista (cada rango con sus pósters; "+N" si no caben). */
function tierSala(uid, esMio) {
  const r = esMio ? '#cp/tiers' : `#cp/perfil/${esc(uid)}/tiers`;
  const rangos = rangosDe(uid);
  const llenos = LETRAS.filter((l) => rangos[l]?.length);
  const sin = esMio ? sinNota(uid).length : 0;
  const MAX = 9;
  const filas = llenos.map((l) => {
    const xs = rangos[l];
    const resto = xs.length - MAX;
    return `<div class="cp-st-fila"><b class="cp-st-letra" data-tier="${l}">${l}</b><span class="cp-st-posters">${xs.slice(0, resto > 0 ? MAX - 1 : MAX).map((x) => `<a href="${rutaMedio(x.medio)}" data-k="st-${esc(x.medio.id)}" aria-label="${esc(x.medio.titulo)}" title="${esc(x.medio.titulo)}">${poster(x.medio, { ancho: 56, franja: true })}</a>`).join('')}${resto > 0 ? `<a class="cp-st-mas" href="${r}">+${resto + 1}</a>` : ''}</span></div>`;
  }).join('');
  return `
    <section class="cp-seccion cp-sala-tier" data-k="tier">
      ${tituloSeccion('Tier list', { extra: mas(r, sin ? `${sin} sin colocar` : 'Entera') })}
      ${filas ? `<div class="cp-st">${filas}</div>` : `<p class="cp-pista">${esMio ? 'Ponle nota a lo que veas y se colocará aquí.' : 'Nada puntuado todavía.'}</p>`}
    </section>`;
}

const carrusel = (ms, clave, ancho, conMarcas) => `<div class="cp-carrusel cp-sala-fila" data-scroll="${clave}" data-lista style="--w:${ancho}px">${ms.map((m) => `
  <a class="cp-mini" href="${rutaMedio(m)}" data-k="${clave}-${esc(m.id)}" data-sel="${esc(m.id)}" aria-label="${esc(m.titulo)}">${poster(m, { ancho, clase: 'cp-poster-mini', franja: true })}${conMarcas ? marcas(m, { clase: 'en-poster' }) : ''}</a>`).join('')}</div>`;

export function render(el, { params }) {
  const yo = usuarioActual();
  const id = params[1] || yo.id;
  const esMio = id === yo.id;
  const barraOtro = `<div class="cp-ficha-barra"><button type="button" class="cp-cuadrado" data-cp-volver aria-label="Atrás">${icono('atras', { tam: 20, color: 'currentColor' })}</button>${botonHex()}</div>`;

  const pintar = () => {
    const u = datos.usuario(id);
    if (!u || (!esMio && !u.cp_activo)) {
      el.innerHTML = `${barraOtro}<div class="cp-vacio"><p>${u ? `${esc(u.nombre)} no tiene CP activado.` : cvj.estadoCarga() === 'frescos' ? 'Esta sala no existe.' : 'Cargando…'}</p></div>`;
      return;
    }
    if (!el.hidden) document.title = esMio ? 'CP · Mi sala' : `CP · ${u.nombre}`;
    const mias = datos.valoracionesDeUsuario(id).filter((v) => datos.medio(v.medio_id));
    const vistas = mias.filter(visto);
    const de = (tipo) => vistas.filter((v) => v.estado === 'vista' && datos.medio(v.medio_id).tipo === tipo).length;
    const g = mediaGrupo(vistas);
    const h = horas(vistas);
    const porFecha = (a, b) => String(b.estado_en).localeCompare(String(a.estado_en));
    const lista = (f) => mias.filter(f).sort(porFecha).map((v) => datos.medio(v.medio_id));
    const viendo = mias.filter((v) => v.estado === 'viendo').sort(porFecha)[0];
    const favs = { pelicula: lista((v) => v.favorita && datos.medio(v.medio_id).tipo === 'pelicula'), serie: lista((v) => v.favorita && datos.medio(v.medio_id).tipo === 'serie') };
    let quiere = lista((v) => v.estado === 'quiero');
    const pend = esMio ? porRevisar(id).length : 0;
    const c = esMio ? null : comparar(yo.id, id);
    const comunes = new Set(c?.querer.map((x) => x.medio.id));
    if (!esMio) quiere = [...quiere].sort((a, b) => comunes.has(b.id) - comunes.has(a.id)); // los de los dos, primero
    const rutaBib = (x) => (esMio ? `#cp/biblioteca/${x}` : `#cp/perfil/${esc(id)}/${x}`);
    const textoViendo = viendo ? `${esc(datos.medio(viendo.medio_id).titulo)}${viendo.temporada ? `, T${viendo.temporada}` : ''}` : '';
    if (!favs[favTipo].length && favs.pelicula.length + favs.serie.length) favTipo = favs.pelicula.length ? 'pelicula' : 'serie';
    const datosTexto = `<span><strong>${miles(de('pelicula'))}</strong> <small>${de('pelicula') === 1 ? 'película' : 'películas'}</small></span><span><strong>${miles(de('serie'))}</strong> <small>${de('serie') === 1 ? 'serie' : 'series'}</small></span>${h.n ? `<span><strong>${h.aprox ? '≈ ' : ''}${miles(h.n)}</strong> <small>horas</small></span>` : ''}`;

    const favoritas = !favs.pelicula.length && !favs.serie.length
      ? `<section class="cp-seccion">${tituloSeccion('Favoritas')}<p class="cp-pista">${esMio ? 'Marca la estrella en una película o serie para tenerla aquí.' : 'Ninguna todavía.'}</p></section>` : `
      <section class="cp-seccion" data-k="favs">
        ${tituloSeccion('Favoritas', { extra: mas(rutaBib('favoritas'), 'Todas') })}
        ${ancha() ? `<div class="cp-sala-favs">${[['pelicula', 'Películas'], ['serie', 'Series']].filter(([t]) => favs[t].length).map(([t, n]) => `<div><span class="cp-sala-sub">${n}</span>${carrusel(favs[t].slice(0, 8), `fav-${t}`, 130, false)}</div>`).join('')}</div>` : `
          <div class="cp-chips" role="tablist" aria-label="Favoritas">${[['pelicula', 'Películas'], ['serie', 'Series']].map(([t, n]) => `<button type="button" role="tab" class="cp-chip${favTipo === t ? ' activo' : ''}" aria-selected="${favTipo === t}" data-fav="${t}"${favs[t].length ? '' : ' disabled'}>${n}</button>`).join('')}</div>
          ${carrusel(favs[favTipo], `fav-${favTipo}`, 96, !esMio)}`}
      </section>`;
    const querer = `
      <section class="cp-seccion" data-k="quiere">
        ${tituloSeccion(esMio ? 'Quiero ver' : comunes.size ? 'Queréis ver' : 'Quiere ver', { extra: quiere.length ? (comunes.size ? mas(`#cp/perfil/${esc(id)}/comparar`, `${comunes.size} en común`) : mas(rutaBib('quiero'), String(quiere.length))) : '' })}
        ${quiere.length ? carrusel(ancha() ? quiere.slice(0, 16) : quiere.slice(0, 20), 'quiere', ancha() ? 100 : 80, !esMio) : `<p class="cp-pista">${esMio ? 'Lo que guardes con «Quiero verla» sale aquí.' : 'Nada por ahora.'}</p>`}
      </section>`;

    conservarScroll(el, () => pintarHtml(el, `
      <div class="cp-sala">
        ${cabeceraSala(u)}
        ${esMio ? `<div class="cp-ficha-barra">${botonCvj()}<span class="cp-sala-der">${botonLupa('cuadrada')}${botonAvisos('cuadrada punto')}<button type="button" class="cp-cuadrado" data-cp-ajustes aria-label="Ajustes de CP">${icono('ajustes', { tam: 20, color: 'currentColor' })}</button></span></div>` : barraOtro}
        <section class="cp-sala-cab">
          <div class="cp-revista" aria-hidden="true"><span>Nº ${de('pelicula')}</span><span>${esc(MES.format(new Date()))}</span><span>${plural(de('serie'), 'serie', 'series')}</span></div>
          <div class="cp-sala-quien">
            ${avatar(u, ancha() ? 112 : 84)}
            <div><small>${esMio ? 'Mi sala' : 'Sala de'}</small><h1>${esc(u.nombre)}</h1><span class="cp-sala-datos solo-esc">${datosTexto}${textoViendo ? `<span><em>Viendo</em> ${textoViendo}</span>` : ''}</span></div>
            ${g.media != null ? `<span class="cp-sala-nota"><b>${formatearNota(g.media)}</b>${chipLetra(notaALetra(g.media), 'sm')}<small class="solo-esc">nota media</small></span>` : ''}
            ${esMio ? `<a class="cp-boton-acento solo-esc" href="#cp/aldia">Ponerse al día${pend ? ` · ${pend}` : ''}</a>` : ''}
          </div>
          <div class="cp-tablero" aria-hidden="true">${[...`${de('pelicula')} PELIS ${de('serie')} SERIES`].map((x) => (x === ' ' ? '<i class="hueco"></i>' : `<i>${x}</i>`)).join('')}</div>
          <div class="cp-sala-datos solo-movil">${datosTexto}</div>
          ${textoViendo ? `<p class="cp-sala-viendo solo-movil"><em>Viendo ahora</em> · ${textoViendo}</p>` : ''}
          ${esMio ? `<a class="cp-boton-acento solo-movil" href="#cp/aldia">Ponerse al día${pend ? ` · ${pend} por revisar` : ''}</a>` : `
            <a class="cp-sala-afin" href="#cp/perfil/${esc(id)}/comparar">
              <b>${c.afinidad == null ? '—' : `${c.afinidad}%`}</b>
              <span><strong>Afinidad contigo</strong><small>${c.afinidad == null ? `${plural(c.comunes, 'título puntuado', 'títulos puntuados')} por los dos (hacen falta 3)` : `${c.comunes} en común${comunes.size ? ` · queréis ver ${comunes.size} a la vez` : ''}`}</small></span>
              ${icono('adelante', { tam: 16, color: 'currentColor' })}
            </a>
            <div class="cp-sala-botones"><a class="cp-boton-acento" href="#cp/perfil/${esc(id)}/comparar">Comparar</a><button type="button" class="cp-boton-linea" data-cp-recomendarle>Recomendarle</button></div>`}
        </section>
        ${ancha() ? `
        <div class="cp-sala-cuerpo ancho">
          ${tierSala(id, esMio)}
          <div class="cp-sala-col">${favoritas}</div>
          ${tiles(id, esMio, mias, true)}
          <div class="cp-sala-ancho">${querer}${esMio ? '' : htmlMisRecomendaciones('cp', id, (t) => tituloSeccion(t))}</div>
        </div>` : `
        <div class="cp-sala-cuerpo">
          ${tiles(id, esMio, mias)}
          <div class="cp-sala-lado">${favoritas}${querer}${esMio ? '' : htmlMisRecomendaciones('cp', id, (t) => tituloSeccion(t))}</div>
        </div>`}
      </div>`));
  };

  const clic = (e) => {
    if (e.target.closest('[data-cp-ajustes]')) { import('../ajustes.js').then((m) => m.abrirAjustesCp()); return; }
    if (e.target.closest('[data-cp-recomendarle]')) { elegirParaRecomendar(id); return; }
    const f = e.target.closest('[data-fav]');
    if (f) { favTipo = f.dataset.fav; pintar(); }
  };
  el.addEventListener('click', clic);
  pintar();
  const mq = window.matchMedia(MQ);
  mq.addEventListener('change', pintar);
  const quitar = [datos.suscribir(pintar), soyese.suscribir(pintar), cvj.suscribir(pintar)];
  return () => { for (const q of quitar) q(); mq.removeEventListener('change', pintar); el.removeEventListener('click', clic); };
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
