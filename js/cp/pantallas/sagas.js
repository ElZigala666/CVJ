// "Sagas que sigo" (#cp/sagas): las sagas de las que he visto algo (o que he decidido seguir), con
// lo que llevo, la siguiente que toca y todas sus películas. Dejar de seguir: aquí o en la ficha.
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { pintarHtml, conservarScroll, aviso, avisoDeshacer } from '../../ui.js';
import { formatearNota } from '../../notas.js';
import * as cvj from '../../datos.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import * as prefs from '../preferencias.js';
import { cabeceraDentro, pestanasSala } from '../piezas.js';
import { tutorialPrimeraVez, enlaceTutorial } from '../../tutorial.js';
import { marcas } from '../marcar.js';
import { esc, poster, rutaMedio, tituloSeccion, visto } from '../ui.js';

const VIEJA = 7 * 86400000;
const sagaDe = (v) => datos.medio(v.medio_id)?.saga?.id ?? null;
const misVistas = () => datos.valoracionesDeUsuario(usuarioActual()?.id).filter(visto);

/** Los ids de las sagas que sigo. */
export function seguidas() {
  const { si, no } = prefs.de().sagas;
  const ids = new Set([...si, ...misVistas().map(sagaDe).filter(Boolean)]);
  for (const n of no) ids.delete(n);
  return [...ids];
}
export const sigo = (id) => seguidas().includes(Number(id));
export function seguir(id, quiero) {
  const { si, no } = prefs.de().sagas;
  const sin = (l) => l.filter((x) => x !== id);
  prefs.guardar({ sagas: quiero ? { si: [...sin(si), id], no: sin(no) } : { si: sin(si), no: [...sin(no), id] } }, aviso);
}

/** Una saga con lo que llevo: { id, g, partes, ultima, siguiente, vistas, proxima } o null. */
function datosDe(id, uid = usuarioActual()?.id) {
  const hoy = new Date().toISOString().slice(0, 10);
  const g = datos.saga(id);
  if (!g || g.partes.length < 2) return null;
  const partes = g.partes.map((p) => {
    // Lo mínimo para poder marcarla aunque nadie la haya abierto todavía.
    if (!datos.medio(p.id)) datos.recordarMedio({ ...p, tipo: 'pelicula', tmdb_id: Number(p.id.slice(1)), parcial: true });
    const v = datos.miValoracion(uid, p.id);
    return { p, m: datos.medio(p.id), v, vista: !!visto(v), fuera: !p.fecha || p.fecha > hoy };
  });
  const ultima = partes.reduce((x, { v, vista }) => (vista && String(v.estado_en) > x ? String(v.estado_en) : x), '');
  const siguiente = partes.find((x) => !x.vista && !x.fuera) ?? null;
  return { id, g, partes, ultima, siguiente, vistas: partes.filter((x) => x.vista).length, proxima: partes.find((x) => x.fuera) ?? null };
}
/** Las sagas que sigo con algo por ver, la última tocada primero (Cartelera y Mi sala). */
export const tocan = () => seguidas().map((id) => datosDe(id)).filter((s) => s?.siguiente && s.vistas).sort((a, b) => b.ultima.localeCompare(a.ultima));

export function render(el) {
  const pedidas = new Set();
  let fallos = 0;
  let vivo = true;

  // Lo que falta por saber: sagas sin datos (o de hace una semana) y películas vistas sin mirar.
  const completar = () => {
    const pedir = (clave, fn) => {
      if (pedidas.has(clave) || pedidas.size >= 60) return;
      pedidas.add(clave);
      fn().catch((e) => { if (clave[0] !== 'c' || e?.estado === 404) return; fallos++; if (vivo) pintar(); });
    };
    for (const id of seguidas()) if (Date.now() - new Date(datos.saga(id)?.actualizado_en || 0).getTime() > VIEJA) pedir(`c${id}`, () => tmdb.saga(id));
    for (const v of misVistas()) {
      const m = datos.medio(v.medio_id);
      if (m?.tipo === 'pelicula' && !m.saga) pedir(m.id, () => tmdb.ficha(m.id));
    }
  };

  const tarjeta = (s) => `
    <article data-k="sg-${s.id}">
      <div class="cp-sagas-cab">
        <span><strong>${esc(s.g.nombre)}</strong><small>${s.vistas} de ${s.partes.length} vistas</small></span>
        <button type="button" data-cp-dejar="${s.id}" aria-label="Dejar de seguir ${esc(s.g.nombre)}">${icono('cerrar', { tam: 18, color: 'currentColor' })}</button>
      </div>
      <i class="cp-afin-barra"><i style="width:${Math.round((s.vistas / s.partes.length) * 100)}%"></i></i>
      ${s.siguiente ? `<div class="cp-sagas-sig"><span>${s.vistas ? 'Te toca' : 'Empieza por'} <strong>${esc(s.siguiente.p.titulo)}</strong></span>${marcas(s.siguiente.m)}</div>`
        : s.proxima ? `<div class="cp-sagas-sig"><span>Por estrenar: <strong>${esc(s.proxima.p.titulo)}</strong>${s.proxima.p.anio ? ` (${s.proxima.p.anio})` : ''}</span></div>` : ''}
      <div class="cp-carrusel" data-scroll="sg-${s.id}" data-lista>${s.partes.map((x) => `
        <a class="cp-mini${x.vista ? '' : ' sin-ver'}" href="${rutaMedio(x.m)}" data-sel="${esc(x.p.id)}" data-k="${esc(x.p.id)}">
          ${poster(x.m, { ancho: 76, clase: 'cp-poster-mini' })}
          <span class="cp-mini-pie">${x.vista ? (x.v.nota != null ? formatearNota(x.v.nota) : 'Vista') : x.fuera ? 'Sin estrenar' : x.v?.estado === 'quiero' ? 'Quieres verla' : 'Sin ver'}</span>
        </a>`).join('')}</div>
    </article>`;

  function pintar() {
    const ids = seguidas();
    const lista = ids.map((id) => datosDe(id)).filter(Boolean).sort((a, b) => b.ultima.localeCompare(a.ultima) || a.g.nombre.localeCompare(b.g.nombre, 'es'));
    const esperando = ids.some((id) => !datos.saga(id)) && !fallos;
    const grupos = [
      ['Por terminar', lista.filter((s) => s.siguiente)],
      ['Esperando estreno', lista.filter((s) => !s.siguiente && s.proxima)],
      ['Completas', lista.filter((s) => !s.siguiente && !s.proxima)],
    ].filter(([, l]) => l.length);
    const nada = datos.estadoCarga() === 'cargando' && !datos.hayDatos() ? 'Cargando…'
      : esperando ? 'Buscando tus sagas…'
      : 'Aquí salen las sagas de las películas que has visto. También puedes seguir una desde la ficha de cualquiera de sus películas.';
    conservarScroll(el, () => pintarHtml(el, `
      ${cabeceraDentro('Sagas que sigo', 'Mi sala')}
      ${pestanasSala('sagas')}
      <div class="cp-sagas">
        ${enlaceTutorial('sagas')}
        ${fallos ? '<p class="cp-error">No se han podido cargar todas. <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>' : ''}
        ${grupos.map(([t, l]) => `<section class="cp-seccion" data-k="${esc(t)}">${tituloSeccion(t, { extra: String(l.length) })}${l.map(tarjeta).join('')}</section>`).join('') || `<p class="cp-pista">${nada}</p>`}
      </div>`));
    if (datos.estadoCarga() === 'frescos') completar();
  }

  const clic = (e) => {
    if (e.target.closest('[data-cp-reintentar]')) { fallos = 0; pedidas.clear(); pintar(); return; }
    const b = e.target.closest('[data-cp-dejar]');
    if (!b) return;
    const id = Number(b.dataset.cpDejar);
    const antes = prefs.de().sagas;
    seguir(id, false);
    avisoDeshacer(`Ya no sigues «${datos.saga(id)?.nombre ?? ''}»`, () => prefs.guardar({ sagas: antes }, aviso));
  };
  tutorialPrimeraVez('sagas');
  el.addEventListener('click', clic);
  pintar();
  const quitar = datos.suscribir(pintar);
  const quitarCvj = cvj.suscribir(pintar); // las que sigo van en la cuenta
  return () => { vivo = false; quitar(); quitarCvj(); el.removeEventListener('click', clic); };
}
