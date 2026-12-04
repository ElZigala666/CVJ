// Recomendar a amigos (migración 059): lo común de CVJ (juegos, js/recomendaciones.js) y de CP
// (películas y series, js/cp/recomendaciones.js). Cada uno registra su fuente y nada se mezcla.
//  · "Recomendar a…" en la ficha; "X te recomienda…" con las respuestas en la ficha y en los avisos;
//  · "Te recomiendan" (pendientes de responder y aceptadas) y "Mis recomendaciones" en el perfil;
//  · "Mejor recomendador" del grupo.
// Estado de una recomendación: ya (ya la había visto o jugado: no cuenta como acertada) | hecha (la ha
// visto o jugado) | si | no | pendiente.
import { icono } from './icons.js';
import { esc, avatar, aviso, tiempoRelativo } from './ui.js';
import { abrirHoja } from './hoja.js';
import * as datosCvj from './datos.js';
import { usuarioActual } from './sesion.js';
import { formatearNota } from './notas.js';
import { enlaceTutorial, tutorialYa } from './tutorial.js';
import * as sinc from './sincronizar.js';

const MAX_MENSAJE = 200;
const A_LA_VISTA = 3;
const MIN_NOTAS = 2; // para "Mejor recomendador"
const fuentes = new Map();

/**
 * Fuente: { lista(), cosa(r) → id, titulo(id), imagen(id, ancho) html, ruta(id), usuario(id),
 *   personas() (a quién se puede), hecha(uid, id) → valoración | null, crear(filas), responder(r, resp),
 *   marca?(u) → texto discreto junto a esa persona ('Sin CP'), marcarYa(r, rect) (tras "Ya la había
 *   visto": marcarla y ofrecer la nota), aceptar, aceptada, yaVi, yaAntes, yaHecha, hizo, verbo } (textos)
 */
export function registrarFuente(id, f) { fuentes.set(id, { id, ...f }); }
const fuente = (id) => fuentes.get(id);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;

const estadoDe = (f, r) => (r.respuesta === 'ya' ? 'ya' : f.hecha(r.para, f.cosa(r)) ? 'hecha' : r.respuesta ?? 'pendiente');
const validas = (f) => f.lista().filter((r) => f.usuario(r.de) && f.usuario(r.para) && f.titulo(f.cosa(r)));
const recientes = (a, b) => String(b.creado_en).localeCompare(String(a.creado_en));
/** Las que alguien tiene sin responder (y aún no ha visto o jugado). */
export const pendientes = (id, uid) => { const f = fuente(id); return validas(f).filter((r) => r.para === uid && estadoDe(f, r) === 'pendiente').sort(recientes); };

/** Cuántas ha hecho, cuántas le han aceptado y la nota media que les ponen (sin las que ya
 * conocían: ni a favor ni en contra). */
function numeros(f, uid) {
  const suyas = validas(f).filter((r) => r.de === uid);
  const cuentan = suyas.filter((r) => r.respuesta !== 'ya');
  const notas = cuentan.map((r) => f.hecha(r.para, f.cosa(r))?.nota).filter((n) => n != null).map(Number);
  return {
    suyas, total: cuentan.length, notas: notas.length,
    aceptadas: cuentan.filter((r) => ['si', 'hecha'].includes(estadoDe(f, r))).length,
    media: notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null,
  };
}

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------
/** Las respuestas. Van dentro de enlaces (avisos): son <span role="button"> con su delegado. */
function botones(f, r) {
  const b = (resp, texto, clase) => `<span role="button" tabindex="0" class="rec-boton ${clase}" data-rec-resp="${resp}" data-rec="${esc(r.id)}" data-rec-fuente="${f.id}">${texto}</span>`;
  return `<span class="rec-botones">${b('si', f.aceptar, 'si')}${b('ya', f.yaVi, 'no')}${b('no', 'Ni de coña', 'no')}</span>`;
}

/** En un aviso: las respuestas si sigue pendiente, o qué respondí. */
export function respuestaEnAviso(id, recId) {
  const f = fuente(id);
  const r = f?.lista().find((x) => x.id === recId);
  if (!r || r.para !== usuarioActual()?.id) return '';
  const e = estadoDe(f, r);
  if (e === 'pendiente') return botones(f, r);
  return `<span class="rec-dicho">${e === 'si' ? `Respondiste: ${f.aceptar}` : e === 'no' ? 'Respondiste: Ni de coña' : e === 'ya' ? `Respondiste: ${f.yaVi}` : f.yaHecha}</span>`;
}

const mensaje = (r) => (r.mensaje ? `<span class="rec-mensaje">«${esc(r.mensaje)}»</span>` : '');

function filaRecibida(f, r) {
  const id = f.cosa(r);
  const u = f.usuario(r.de);
  return `
    <div class="rec-fila" data-k="rec-${esc(r.id)}" data-rec-fila>
      <a class="rec-enlace" href="${f.ruta(id)}">
        ${f.imagen(id, 52)}
        <span class="rec-texto"><strong>${esc(f.titulo(id))}</strong><small>${avatar(u, 18)}<span>${esc(u.nombre)}, ${esc(tiempoRelativo(r.creado_en).toLowerCase())}</span></small>${mensaje(r)}</span>
      </a>
      ${estadoDe(f, r) === 'pendiente' ? botones(f, r) : ''}
    </div>`;
}

const TEXTO_ESTADO = (f, r) => {
  const e = estadoDe(f, r);
  if (e === 'hecha') { const n = f.hecha(r.para, f.cosa(r)).nota; return n != null ? `le puso ${formatearNota(n)}` : f.hizo; }
  if (e === 'ya') return f.yaAntes;
  return e === 'si' ? `dijo «${f.aceptar}»` : e === 'no' ? 'dijo «Ni de coña»' : 'sin responder';
};
const filaEnviada = (f, r) => `
  <a class="rec-enlace rec-enviada" href="${f.ruta(f.cosa(r))}" data-k="env-${esc(r.id)}">
    ${f.imagen(f.cosa(r), 44)}
    <span class="rec-texto"><strong>${esc(f.titulo(f.cosa(r)))}</strong><small>${avatar(f.usuario(r.para), 18)}<span>${estadoDe(f, r) === 'pendiente' && f.marca?.(f.usuario(r.para)) ? `Pendiente: ${esc(f.usuario(r.para).nombre)} aún no ha activado CP` : `${esc(f.usuario(r.para).nombre)}: ${esc(TEXTO_ESTADO(f, r))}`}</span></small></span>
  </a>`;

const verTodas = (f, que, n) => (n > A_LA_VISTA ? `<button type="button" class="enlace-discreto" data-rec-todas="${que}" data-rec-fuente="${f.id}">Ver las ${n}</button>` : '');

/** "Te recomiendan" (mi perfil). '' si no hay nada. titulo(texto, extra) = el de cada pantalla. */
export function htmlTeRecomiendan(id, titulo) {
  const f = fuente(id);
  const yo = usuarioActual()?.id;
  const pend = pendientes(id, yo);
  const si = aceptadas(f, yo);
  if (!pend.length && !si.length) return '';
  return `
    <section class="rec-seccion" data-k="rec-recibidas" id="te-recomiendan">
      ${titulo('Te recomiendan', '')}
      ${enlaceTutorial('recs')}
      ${pend.length ? `<span class="rec-sub">Pendientes de responder <b class="rec-contador">${pend.length}</b></span>${pend.slice(0, A_LA_VISTA).map((r) => filaRecibida(f, r)).join('')}${verTodas(f, 'pendientes', pend.length)}` : ''}
      ${si.length ? `<span class="rec-sub">${f.aceptada} (${si.length})</span>${si.slice(0, A_LA_VISTA).map((r) => filaRecibida(f, r)).join('')}${verTodas(f, 'aceptadas', si.length)}` : ''}
    </section>`;
}
// La pantalla de Recomendaciones de CP (cp-diseno-v2 12): por responder, recibidas y enviadas.
export function htmlResponder(id) {
  const f = fuente(id);
  return pendientes(id, usuarioActual()?.id).map((r) => {
    const c = f.cosa(r);
    const u = f.usuario(r.de);
    return `
      <article class="rec-carta" data-k="rc-${esc(r.id)}">
        <a href="${f.ruta(c)}">${f.imagen(c, 64)}<span><small>${avatar(u, 22)}<span>${esc(u.nombre)} te ${f.verbo} · ${esc(tiempoRelativo(r.creado_en).toLowerCase())}</span></small><strong>${esc(f.titulo(c))}</strong>${r.mensaje ? `<span class="rec-carta-texto">«${esc(r.mensaje)}»</span>` : ''}</span></a>
        ${botones(f, r)}
      </article>`;
  }).join('');
}
const MIO = (f, r) => ({ hecha: f.yaHecha.replace(/^Ya l[ao] ha /, (t) => t.replace('ha', 'has')), si: `Dijiste «${f.aceptar}»`, ya: `Dijiste «${f.yaVi}»`, no: 'Dijiste «Ni de coña»', pendiente: 'Sin responder' }[estadoDe(f, r)]);
export function htmlRecibidas(id) {
  const f = fuente(id);
  return validas(f).filter((r) => r.para === usuarioActual()?.id).sort(recientes).map((r) => {
    const c = f.cosa(r);
    return `<a class="rec-enlace rec-enviada" href="${f.ruta(c)}" data-k="rr-${esc(r.id)}">${f.imagen(c, 44)}<span class="rec-texto"><strong>${esc(f.titulo(c))}</strong><small>${avatar(f.usuario(r.de), 18)}<span>${esc(f.usuario(r.de).nombre)} · ${esc(MIO(f, r))}</span></small></span></a>`;
  }).join('');
}
export function htmlEnviadas(id) {
  const f = fuente(id);
  const n = numeros(f, usuarioActual()?.id);
  if (!n.total) return '';
  return `<div class="rec-cifras"><div><b>${n.total}</b><small>Hechas</small></div><div><b>${n.aceptadas}</b><small>Aceptadas</small></div><div><b>${n.media != null ? formatearNota(n.media) : '—'}</b><small>Nota media</small></div></div>${[...n.suyas].sort(recientes).map((r) => filaEnviada(f, r)).join('')}`;
}
const aceptadas = (f, uid) => validas(f).filter((r) => r.para === uid && estadoDe(f, r) === 'si').sort(recientes);

/** "Mis recomendaciones" (o "Sus recomendaciones", solo los números). */
export function htmlMisRecomendaciones(id, uid, titulo) {
  const f = fuente(id);
  const mia = uid === usuarioActual()?.id;
  const n = numeros(f, uid);
  if (!n.total) return '';
  return `
    <section class="rec-seccion" data-k="rec-enviadas">
      ${titulo(mia ? 'Mis recomendaciones' : 'Sus recomendaciones', '')}
      <div class="rec-cifras">
        <div><b>${n.total}</b><small>Hechas</small></div>
        <div><b>${n.aceptadas}</b><small>Aceptadas</small></div>
        <div><b>${n.media != null ? formatearNota(n.media) : '—'}</b><small>Nota media</small></div>
      </div>
      ${mia ? `${[...n.suyas].sort(recientes).slice(0, A_LA_VISTA).map((r) => filaEnviada(f, r)).join('')}${verTodas(f, 'enviadas', n.total)}` : ''}
    </section>`;
}

/** "Mejor recomendador" del grupo: la nota media que ponen a lo que recomienda (2 notas o más). */
export function htmlMejorRecomendador(id, titulo) {
  if (sinc.bloqueado()) return `<section class="rec-seccion rec-mejor" data-k="rec-mejor">${titulo('Mejor recomendador', '')}${sinc.htmlCandado(sinc.POR.estadisticas)}</section>`; // es una estadística
  const f = fuente(id);
  const lista = [...new Set(validas(f).map((r) => r.de))].map((uid) => ({ u: f.usuario(uid), ...numeros(f, uid) }))
    .filter((x) => x.notas >= MIN_NOTAS)
    .sort((a, b) => b.media - a.media || b.aceptadas - a.aceptadas || a.u.nombre.localeCompare(b.u.nombre, 'es')).slice(0, 5);
  if (!lista.length) return '';
  return `
    <section class="rec-seccion rec-mejor" data-k="rec-mejor">
      ${titulo('Mejor recomendador', '')}
      ${lista.map((x, i) => `
        <div class="rec-puesto${i ? '' : ' primero'}" data-k="mr-${esc(x.u.id)}">
          <b>${i + 1}</b>${avatar(x.u, i ? 32 : 44)}
          <span class="rec-texto"><strong>${esc(x.u.nombre)}</strong><small>${x.aceptadas} de ${x.total} aceptadas</small></span>
          <span class="rec-media"><b>${formatearNota(x.media)}</b><small>${plural(x.notas, 'nota', 'notas')}</small></span>
        </div>`).join('')}
    </section>`;
}

/** En la ficha: quién me la recomienda (sin responder) y el botón "Recomendar a…". */
export function htmlEnFicha(id, cosa, claseBoton) {
  const f = fuente(id);
  const yo = usuarioActual()?.id;
  if (!yo) return '';
  return `
    ${pendientes(id, yo).filter((r) => String(f.cosa(r)) === String(cosa)).map((r) => `
      <div class="rec-ficha" data-k="rf-${esc(r.id)}">
        <span class="rec-ficha-quien">${avatar(f.usuario(r.de), 32)}<span><strong>${esc(f.usuario(r.de).nombre)}</strong> te ${f.verbo}${mensaje(r)}</span></span>
        ${botones(f, r)}
      </div>`).join('')}
    <button type="button" class="${claseBoton} rec-abrir" data-rec-abrir="${esc(String(cosa))}" data-rec-fuente="${f.id}">${icono('compartir', { tam: 18, color: 'currentColor' })}<span>Recomendar a…</span></button>`;
}

// ---------------------------------------------------------------------------
// Hojas
// ---------------------------------------------------------------------------
/** "Recomendar a…" desde fuera de la ficha (para = ya elegida esa persona). */
export const recomendarCosa = (id, cosa, para = null) => abrirRecomendar(fuente(id), cosa, para);

function abrirRecomendar(f, cosa, para = null) {
  const yo = usuarioActual();
  if (!yo) return;
  if (!sinc.puede(sinc.POR.recomendar)) return;
  const ya = new Set(f.lista().filter((r) => r.de === yo.id && String(f.cosa(r)) === String(cosa)).map((r) => r.para));
  const gente = f.personas().filter((u) => u.id !== yo.id).map((u) => ({ u, no: ya.has(u.id) ? 'Ya se la has recomendado' : f.hecha(u.id, cosa) ? f.yaHecha : '', marca: f.marca?.(u) ?? '' }))
    .sort((a, b) => !!a.no - !!b.no || a.u.nombre.localeCompare(b.u.nombre, 'es'));
  const elegidas = new Set();
  abrirHoja({
    titulo: 'Recomendar a…',
    antetitulo: f.titulo(cosa) ?? '',
    html: `
      <div class="rec-hoja">
        ${enlaceTutorial('recs')}
        ${gente.length ? `<div class="rec-gente">${gente.map(({ u, no, marca }) => `
          <button type="button" class="rec-persona" data-uid="${esc(u.id)}" aria-pressed="false"${no ? ' disabled' : ''}>
            ${avatar(u, 40)}<span class="rec-texto"><strong>${esc(u.nombre)}</strong>${no || marca ? `<small>${no || marca}</small>` : ''}</span><i class="rec-check" aria-hidden="true">${icono('hecho', { tam: 16, color: 'currentColor' })}</i>
          </button>`).join('')}</div>` : '<p class="ajustes-nota">Aún no hay a quién recomendársela.</p>'}
        <label class="rec-campo"><span>Mensaje (opcional)</span><textarea maxlength="${MAX_MENSAJE}" rows="2" placeholder="Por qué tiene que hacerte caso"></textarea></label>
        <button type="button" class="boton-principal" data-ref="enviar" disabled>Recomendar</button>
      </div>`,
    alMontar(cuerpo, cerrar) {
      setTimeout(() => { if (cuerpo.isConnected) tutorialYa('recs'); }, 350);
      const enviar = cuerpo.querySelector('[data-ref="enviar"]');
      if (para) setTimeout(() => cuerpo.querySelector(`[data-uid="${para}"]:not(:disabled)`)?.click());
      cuerpo.addEventListener('click', async (e) => {
        const p = e.target.closest('[data-uid]');
        if (p) {
          const si = !elegidas.has(p.dataset.uid);
          if (si) elegidas.add(p.dataset.uid); else elegidas.delete(p.dataset.uid);
          p.setAttribute('aria-pressed', String(si));
          enviar.disabled = !elegidas.size;
          enviar.textContent = elegidas.size > 1 ? `Recomendar a ${elegidas.size}` : 'Recomendar';
          return;
        }
        if (!e.target.closest('[data-ref="enviar"]') || !elegidas.size) return;
        const texto = cuerpo.querySelector('textarea').value.trim().slice(0, MAX_MENSAJE) || null;
        const filas = [...elegidas].map((para) => ({ id: crypto.randomUUID(), de: yo.id, para, cosa, mensaje: texto }));
        cerrar();
        if (await f.crear(filas)) aviso(filas.length === 1 ? `Recomendada a ${f.usuario(filas[0].para)?.nombre ?? ''}` : `Recomendada a ${filas.length} personas`);
      });
    },
  });
}

function abrirTodas(f, que) {
  const yo = usuarioActual()?.id;
  const lista = que === 'enviadas' ? numeros(f, yo).suyas.sort(recientes) : que === 'aceptadas' ? aceptadas(f, yo) : pendientes(f.id, yo);
  abrirHoja({
    titulo: { enviadas: 'Mis recomendaciones', aceptadas: f.aceptada, pendientes: 'Pendientes de responder' }[que],
    html: `<div class="rec-hoja">${lista.map((r) => (que === 'enviadas' ? filaEnviada(f, r) : filaRecibida(f, r))).join('')}</div>`,
    alMontar(cuerpo, cerrar) { cuerpo.addEventListener('click', (e) => { if (e.target.closest('a[href]') && !e.target.closest('[data-rec-resp]')) cerrar(); }); },
  });
}

// Delegado (en captura: las respuestas van dentro de enlaces y no navegan).
function alPulsar(e) {
  const b = e.target.closest?.('[data-rec-resp], [data-rec-abrir], [data-rec-todas]');
  const f = b && fuente(b.dataset.recFuente);
  if (!f) return;
  e.preventDefault();
  e.stopPropagation();
  if (b.dataset.recAbrir) { abrirRecomendar(f, b.dataset.recAbrir); return; }
  if (b.dataset.recTodas) { abrirTodas(f, b.dataset.recTodas); return; }
  const r = f.lista().find((x) => x.id === b.dataset.rec);
  if (!r || r.respuesta) return;
  b.closest('.hoja [data-rec-fila]')?.remove();
  const resp = b.dataset.recResp;
  // "Ya la había visto": primero la respuesta (así la nota que ponga no cuenta como acertada) y
  // luego, si quiere, la valoración.
  const sitio = b.getBoundingClientRect();
  Promise.resolve(f.responder(r, resp)).then((ok) => {
    if (ok) { datosCvj.refrescar(); window.dispatchEvent(new Event('cvj:soyese')); } // sus avisos, al día
    if (!ok) return;
    if (resp === 'ya') { f.marcarYa(r, sitio); return; }
    aviso(resp === 'si' ? f.alAceptar : `Se lo decimos a ${f.usuario(r.de)?.nombre ?? 'quien te la recomendó'}`);
  });
}
document.addEventListener('click', alPulsar, true);
document.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest?.('[data-rec-resp]')) alPulsar(e); }, true);
