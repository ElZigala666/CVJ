// Ficha de película o serie (cp-diseno 05 y, en escritorio, 11): póster y fondo, datos, nota del
// grupo, favoritas y quién quiere verla, botones de estado (un toque) y Valorar, y "Quién la ha
// visto" con la nota y la reseña de cada uno (con reacciones).
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { pintarHtml, chipLetra, aviso, avatar } from '../../ui.js';
import { volver } from '../../navegacion.js';
import { activarDeslizar } from '../../galeria.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import { botonCvj, entrada } from '../piezas.js';
import { esc, poster, chipTipo, metaMedio, tituloSeccion, ESTADOS, estadosDe, visto, idDeRuta, nombres } from '../ui.js';
import { abrirValorar } from '../valorar.js';
import '../recomendaciones.js';
import * as soyese from '../../soyese.js';
import { htmlEnFicha } from '../../recomendar.js';
import { sigo, seguir } from './sagas.js';
import { botonVista } from '../marcar.js';
import { htmlMatiz, cambiosMatiz } from '../matiz.js';
import { htmlTemporadas, abrirTemporada } from '../temporadas.js';

const VIEJA = 7 * 86400000; // la ficha guardada se actualiza en segundo plano pasada una semana

export function render(el, { sub, params, yo }) {
  const id = idDeRuta(sub, params[1]);
  let pidiendo = null;
  let error = null;
  let refrescada = false; // una vez por visita: si falla, no se insiste

  const pedir = () => {
    error = null;
    refrescada = true;
    pidiendo = tmdb.ficha(id).catch((e) => { error = e?.estado === 404 ? 'No existe' : 'No se ha podido cargar la ficha.'; }).finally(() => { pidiendo = null; pintar(); });
    pintar();
  };

  // La saga: la guardada y, si no está o es de hace una semana, se pide (una vez por visita).
  let sagaPedida = false;
  let sagaFallo = false;
  const pedirSaga = (sid) => {
    sagaPedida = true;
    sagaFallo = false;
    tmdb.saga(sid).catch(() => { sagaFallo = true; pintar(); });
  };

  const pintar = () => {
    const m = datos.medio(id);
    if (!m) {
      el.innerHTML = `
        <div class="cp-ficha-barra">${botonAtras()}${botonCvj('flotante')}</div>
        <div class="cp-vacio">${error ? `<p>${esc(error)}</p>${error === 'No existe' ? '' : '<button type="button" class="cp-boton-acento" data-cp-reintentar>Reintentar</button>'}` : '<p class="cp-cargando">Cargando…</p>'}</div>`;
      if (!pidiendo && !error) pedir();
      return;
    }
    if (!el.hidden) document.title = `CP · ${m.titulo}`;
    const vs = datos.valoracionesDe(id).filter((v) => datos.cpActivo(v.usuario_id));
    const vistos = vs.filter(visto).sort((a, b) => (b.nota != null) - (a.nota != null) || String(b.estado_en).localeCompare(String(a.estado_en)));
    const g = mediaGrupo(vistos);
    const favs = vs.filter((v) => v.favorita).map((v) => v.usuario_id);
    const quieren = vs.filter((v) => v.estado === 'quiero').map((v) => v.usuario_id);
    const mia = datos.miValoracion(yo.id, id);
    const fondo = tmdb.urlFondo(m.fondo, window.innerWidth >= 768 ? 1280 : 780);
    const serie = m.tipo === 'serie';
    const quierenTexto = quieren.length ? `${nombres(quieren, yo.id)} ${quieren.length === 1 ? (quieren[0] === yo.id ? 'quieres' : 'quiere') : (quieren.includes(yo.id) ? 'queréis' : 'quieren')} verla` : '';
    pintarHtml(el, `
      <div class="cp-ficha${serie ? ' es-serie' : ''}">
        <div class="cp-ficha-fondo" aria-hidden="true">${fondo ? `<img src="${esc(fondo)}" alt="" decoding="async" onload="this.classList.add('ok')">` : ''}</div>
        <div class="cp-ficha-barra">${botonAtras()}<a class="cp-ficha-logo" href="#cp" aria-label="CP, cartelera">${'<span class="cp-marquesina cp-marquesina-sm" aria-hidden="true"><i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i><b>CP</b></span>'}</a>${botonCvj('flotante')}</div>
        <div class="cp-ficha-cuerpo">
          <div class="cp-ficha-principal">
            <section class="cp-ficha-cab">
              ${poster(m, { ancho: 132, clase: 'cp-poster-ficha', franja: true, prioridad: true })}
              <div class="cp-ficha-datos">
                ${chipTipo(m)}
                <h1>${esc(m.titulo)}</h1>
                ${m.titulo_original && m.titulo_original !== m.titulo ? `<span class="cp-ficha-original">${esc(m.titulo_original)}</span>` : ''}
                <span class="cp-ficha-meta">${esc(metaMedio(m, { episodios: serie }))}</span>
                ${m.direccion ? `<span class="cp-ficha-meta">${serie ? 'Creada por' : 'Dirección:'} <strong>${esc(m.direccion)}</strong></span>` : ''}
              </div>
            </section>
            <section class="cp-ficha-grupo">
              <div class="cp-ficha-nota">
                ${g.media != null ? `
                  <span class="cp-etiqueta">Nota del grupo</span>
                  <span class="cp-ficha-nota-num"><b>${formatearNota(g.media)}</b>${chipLetra(notaALetra(g.media), 'xl')}</span>
                  <small>Media de ${g.votos} ${g.votos === 1 ? 'nota' : 'notas'}</small>` : `
                  <span class="cp-etiqueta">Nota del grupo</span>
                  <span class="cp-ficha-nota-num vacia"><b>—</b></span>
                  <small>${vistos.length ? 'Aún sin notas' : 'Nadie del grupo la ha visto'}</small>`}
              </div>
              <div class="cp-ficha-gente">
                ${favs.length ? `<span class="cp-ficha-fav">${icono('favorita', { tam: 14, color: 'var(--cp-bombilla)' })}${esc(textoFavorita(favs, yo.id))}</span>` : ''}
                ${quieren.length ? `<span class="cp-ficha-quieren">${quieren.slice(0, 3).map((u) => avatar(datos.usuario(u), 20)).join('')}<span>${esc(quierenTexto)}</span></span>` : ''}
              </div>
            </section>
            <section class="cp-ficha-acciones${serie ? ' serie' : ''}">
              ${estadosDe(m).map((e) => `
                <button type="button" class="cp-ficha-estado${mia?.estado === e ? ' activo' : ''}" data-cp-estado="${e}" aria-pressed="${mia?.estado === e}">
                  ${icono(ESTADOS[e].icono, { tam: 20, color: 'currentColor', trazo: mia?.estado === e ? 'var(--cp-papel)' : 'var(--cp-sala)' })}<span>${ESTADOS[e].texto}</span>
                </button>`).join('')}
              <button type="button" class="cp-ficha-fav-btn${mia?.favorita ? ' activo' : ''}" data-cp-favorita aria-pressed="${!!mia?.favorita}" aria-label="${mia?.favorita ? 'Quitar de favoritas' : 'Favorita'}">${icono('favorita', { tam: 22, color: 'var(--cp-bombilla)' })}</button>
              <button type="button" class="cp-ficha-valorar" data-cp-valorar>${icono('mas', { tam: 20, color: 'currentColor' })}<span>${mia?.nota != null || mia?.resena ? 'Editar mi entrada' : 'Valorar'}</span></button>
            </section>
            ${mia?.estado === 'vista' ? htmlMatiz(mia.matiz, { clase: 'en-ficha', serie }) : ''}
            <div class="cp-ficha-rec" data-k="rec">${htmlEnFicha('cp', id, 'cp-rec-boton')}</div>
            ${m.sinopsis ? `<p class="cp-ficha-sinopsis">${esc(m.sinopsis)}</p>` : ''}
            ${m.generos?.length ? `<p class="cp-ficha-generos">${m.generos.map((x) => `<span>${esc(x)}</span>`).join('')}</p>` : ''}
          </div>
          <section class="cp-seccion cp-ficha-vistos">
            ${tituloSeccion('Quién la ha visto', { extra: vistos.length ? String(vistos.length) : '' })}
            ${vistos.length ? vistos.map((v) => entrada(v, { yoId: yo.id, modo: 'ficha' })).join('') : `<p class="cp-pista">Nadie del grupo la ha visto todavía.${mia?.estado === 'quiero' ? ' Cuando la veas, serás la primera entrada.' : ''}</p>`}
          </section>
          ${htmlTemporadas(m, yo.id)}
          ${!m.parcial ? `<div class="cp-seccion cp-se" data-k="se">${soyese.htmlEnFicha([serie ? id : m.saga?.id ? `c${m.saga.id}` : id], (t) => tituloSeccion(t))}</div>` : ''}
          ${htmlSaga(m, yo.id, sagaFallo)}
        </div>
      </div>`);
    const sid = m.saga?.id;
    if (sid && !sagaPedida && Date.now() - new Date(datos.saga(sid)?.actualizado_en || 0).getTime() > VIEJA) pedirSaga(sid);
    // Ficha guardada hace tiempo (o solo lo de la búsqueda): se actualiza sin esperar.
    if (!pidiendo && !refrescada && (!datos.enTabla(id) || m.parcial || (serie ? !m.temporadas_info : !m.saga) || Date.now() - new Date(m.actualizado_en || 0).getTime() > VIEJA)) pedir();
  };

  const clic = (e) => {
    if (e.target.closest('[data-cp-atras]')) { volver('#cp'); return; }
    if (e.target.closest('[data-cp-reintentar]')) { pedir(); return; }
    if (e.target.closest('[data-cp-saga-otra]')) { pedirSaga(datos.medio(id)?.saga?.id); pintar(); return; }
    const sg = e.target.closest('[data-cp-seguir]');
    if (sg) { const n = Number(sg.dataset.cpSeguir); seguir(n, !sigo(n)); pintar(); return; }
    const t = e.target.closest('[data-cp-temporada]');
    if (t) { abrirTemporada(datos.medio(id), Number(t.dataset.cpTemporada)); return; }
    if (e.target.closest('[data-cp-valorar]')) { abrirValorar(id); return; }
    const mz = e.target.closest('[data-matiz]');
    if (mz) { datos.guardarValoracion(yo.id, id, cambiosMatiz(mz.dataset.matiz), aviso); return; }
    const est = e.target.closest('[data-cp-estado]');
    const fav = e.target.closest('[data-cp-favorita]');
    if (!est && !fav) return;
    const mia = datos.miValoracion(yo.id, id);
    const cambios = {};
    if (est) {
      const e2 = est.dataset.cpEstado;
      cambios.estado = mia?.estado === e2 ? null : e2;
      if (cambios.estado === 'quiero') Object.assign(cambios, { nota: null, favorita: false, resena: null });
      if (cambios.estado === 'vista') cambios.temporada = null;
    } else {
      cambios.favorita = !mia?.favorita;
      // Favorita = vista (si no estaba vista, viéndose o dejada).
      if (cambios.favorita && (!mia?.estado || mia.estado === 'quiero')) cambios.estado = 'vista';
    }
    const guardar = () => datos.guardarValoracion(yo.id, id, cambios, aviso);
    if (navigator.userActivation?.hasBeenActive) try { navigator.vibrate?.(8); } catch { /* nada */ }
    if (datos.enTabla(id)) guardar();
    else tmdb.asegurar(id).then(guardar).catch(() => aviso('No se ha podido guardar. Revisa la conexión.'));
  };
  el.addEventListener('click', clic);
  pintar();
  const quitarCp = datos.suscribir(pintar);
  const quitarSe = soyese.suscribir(pintar);
  const quitar = () => { quitarCp(); quitarSe(); };
  // Abierta desde una lista: deslizar a la anterior o la siguiente (js/galeria.js).
  const quitarGaleria = activarDeslizar(el.closest('.cp') ?? el, id, el);
  return () => { quitar(); quitarGaleria(); el.removeEventListener('click', clic); };
}

const botonAtras = () => `<button type="button" class="cp-ficha-atras" data-cp-atras aria-label="Volver">${icono('atras', { tam: 20, color: 'currentColor' })}<span>Cartelera</span></button>`;

/** "Favorita de Dani", "Tu favorita", "Favorita tuya y de Dani". */
function textoFavorita(ids, yoId) {
  const otros = ids.filter((x) => x !== yoId);
  const mia = ids.includes(yoId);
  if (!otros.length) return 'Tu favorita';
  const n = nombres(otros, yoId);
  return mia ? `Favorita tuya y de ${n}` : `Favorita de ${n}`;
}

/** "Parte de la saga …": sus películas en orden de estreno, con mi estado, mi nota y la del grupo. */
function htmlSaga(m, yoId, fallo) {
  if (!m.saga?.id) return '';
  const g = datos.saga(m.saga.id);
  const titulo = tituloSeccion(`Parte de la saga ${g?.nombre ?? m.saga.nombre ?? ''}`, { extra: g ? String(g.partes.length) : '' });
  if (!g) return `<section class="cp-seccion cp-saga">${titulo}<p class="cp-pista">${fallo ? 'No se ha podido cargar la saga. <button type="button" class="enlace-discreto" data-cp-saga-otra>Reintentar</button>' : 'Cargando…'}</p></section>`;
  const hoy = new Date().toISOString().slice(0, 10);
  return `
    <section class="cp-seccion cp-saga" data-k="saga">
      ${titulo}
      ${g.partes.length > 1 ? `<div class="cp-saga-seguir"><button type="button" class="cp-boton-dorado" data-cp-seguir="${g.id}" aria-pressed="${sigo(g.id)}">${sigo(g.id) ? 'Siguiendo · Dejar de seguir' : 'Seguir esta saga'}</button><a href="#cp/sagas">Sagas que sigo</a></div>` : ''}
      <ol class="cp-saga-lista" data-lista>${g.partes.map((p) => {
        // Lo mínimo para poder marcarla aunque nadie la haya abierto todavía.
        const base = { ...p, tipo: 'pelicula', tmdb_id: Number(p.id.slice(1)), parcial: true };
        if (!datos.medio(p.id)) datos.recordarMedio(base);
        const v = datos.miValoracion(yoId, p.id);
        const vista = visto(v);
        const grupo = mediaGrupo(datos.valoracionesDe(p.id).filter((x) => datos.cpActivo(x.usuario_id) && visto(x)));
        const estrenada = p.fecha && p.fecha <= hoy;
        const mia = vista
          ? `<span>${v.nota != null ? `Tú <b>${formatearNota(v.nota)}</b>${chipLetra(notaALetra(v.nota), 'mini')}` : 'Vista, sin nota'}</span>`
          : v?.estado === 'quiero' ? '<span>Quieres verla</span>' : estrenada ? '<span>Sin ver</span>' : '<span>Aún sin estrenar</span>';
        return `
          <li class="cp-saga-parte${vista ? '' : ' sin-ver'}${p.id === m.id ? ' esta' : ''}" data-k="sp-${esc(p.id)}" data-sel="${esc(p.id)}" data-sel-tipo="fila">
            <a href="#cp/pelicula/${base.tmdb_id}"${p.id === m.id ? ' aria-current="page"' : ''}>
              ${poster(base, { ancho: 52, clase: 'cp-poster-fila' })}
              <span class="cp-saga-texto"><strong>${esc(p.titulo)}</strong><small>${p.anio ?? ''}</small><span class="cp-saga-notas">${mia}${grupo.media != null ? `<span>Grupo <b>${formatearNota(grupo.media)}</b>${chipLetra(notaALetra(grupo.media), 'mini')}</span>` : ''}</span></span>
            </a>
            ${!vista && estrenada ? botonVista(p.id) : ''}
          </li>`;
      }).join('')}</ol>
    </section>`;
}
