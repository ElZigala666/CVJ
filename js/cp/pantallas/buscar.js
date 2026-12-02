// Buscar (cp-diseno 04): películas y series de TMDB con póster, año, tipo y lo que opina el
// grupo; "+" valora sin entrar en la ficha. #cp/valorar (el "+" de la barra): igual, pero tocar
// un resultado abre Valorar. Filtro Todo / Películas / Series. Arriba, "Quizá buscas" (≤ 3, tolera
// errores: js/cp/parecidos.js); debajo, todo lo de TMDB sin filtrar (menos lo ya enseñado arriba).
import { icono } from '../../icons.js';
import { chipLetra, aviso } from '../../ui.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import * as parecidos from '../parecidos.js';
import { cabeceraDentro } from '../piezas.js';
import { esc, poster, metaMedio, chipTipo, rutaMedio, visto, tituloSeccion } from '../ui.js';
import { abrirValorar } from '../valorar.js';
import { marcas } from '../marcar.js';

let ultimo = { texto: '', filtro: 'todo', resultados: [], quiza: [], pagina: 1, paginas: 1 }; // se recuerda mientras la app está abierta

/** Lo que opina el grupo de algo: "7.9 B · 3 del grupo" o "Nadie del grupo la ha visto". */
function opinion(m) {
  const vs = datos.valoracionesDe(m.id).filter((v) => datos.cpActivo(v.usuario_id));
  const vistos = vs.filter(visto);
  const g = mediaGrupo(vistos);
  if (g.media != null) return `<span class="cp-busq-grupo"><b>${formatearNota(g.media)}</b>${chipLetra(notaALetra(g.media), 'md2')}<small>${vistos.length} del grupo</small></span>`;
  if (vistos.length) return `<span class="cp-busq-grupo"><small>${vistos.length === 1 ? '1 del grupo la ha visto' : `${vistos.length} del grupo la han visto`}</small></span>`;
  const quieren = vs.filter((v) => v.estado === 'quiero').length;
  if (quieren) return `<span class="cp-busq-grupo"><small>${quieren === 1 ? '1 quiere verla' : `${quieren} quieren verla`}</small></span>`;
  return `<span class="cp-busq-grupo"><small>Nadie del grupo la ha visto</small></span>`;
}

function fila(m, valorar) {
  return `
    <li class="cp-busq-fila" data-k="b-${esc(m.id)}" data-sel="${esc(m.id)}" data-sel-tipo="fila">
      <a class="cp-busq-enlace" href="${rutaMedio(m)}"${valorar ? ` data-cp-valorar-id="${esc(m.id)}"` : ''}>
        ${poster(m, { ancho: 56, clase: 'cp-poster-busq' })}
        <span class="cp-busq-texto">
          <strong>${esc(m.titulo)}</strong>
          <span class="cp-busq-meta">${chipTipo(m)}<small>${esc(metaMedio(m))}</small></span>
          ${opinion(m)}
        </span>
      </a>
      ${marcas(m)}
      <button type="button" class="cp-busq-mas" data-cp-valorar-id="${esc(m.id)}" aria-label="Valorar ${esc(m.titulo)}">${icono('mas', { tam: 22, color: 'var(--acento-base)' })}</button>
    </li>`;
}

/** Sin texto: lo último que ha tocado el grupo, para tenerlo a mano. */
function recientes() {
  const vistos = new Set();
  const lista = [];
  for (const v of [...datos.todas()].sort((a, b) => String(b.actualizado_en).localeCompare(String(a.actualizado_en)))) {
    if (vistos.has(v.medio_id) || !datos.medio(v.medio_id)) continue;
    vistos.add(v.medio_id);
    lista.push(datos.medio(v.medio_id));
    if (lista.length >= 8) break;
  }
  return lista;
}

export function render(el, { sub }) {
  const valorar = sub === 'valorar';
  let s = { ...ultimo, cargando: false, error: null, mas: false };
  let control = null;
  let temporizador = null;

  el.innerHTML = `
    ${cabeceraDentro(valorar ? 'Valorar' : 'Buscar')}
    <div class="cp-buscar">
      ${valorar ? '<p class="cp-buscar-pista">¿Qué has visto? Búscalo y ponle nota.</p>' : ''}
      <label class="cp-buscador">
        ${icono('buscar', { tam: 20, color: 'var(--cp-texto-2)' })}
        <input type="search" id="cp-q" placeholder="Película o serie" autocomplete="off" enterkeyhint="search" aria-label="Buscar película o serie" value="${esc(s.texto)}">
      </label>
      <div class="cp-filtros" role="tablist" aria-label="Tipo">
        ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="cp-filtro" data-filtro="${v}">${t}</button>`).join('')}
      </div>
      <div data-ref="lista" data-lista></div>
    </div>`;
  const q = el.querySelector('#cp-q');
  const lista = el.querySelector('[data-ref="lista"]');

  const pintar = () => {
    for (const b of el.querySelectorAll('[data-filtro]')) {
      b.classList.toggle('activo', b.dataset.filtro === s.filtro);
      b.setAttribute('aria-selected', String(b.dataset.filtro === s.filtro));
    }
    if (!s.texto.trim()) {
      const r = recientes();
      lista.innerHTML = r.length ? `${tituloSeccion('Lo último del grupo')}<ul class="cp-busq-lista">${r.map((m) => fila(m, valorar)).join('')}</ul>` : '<p class="cp-pista">Busca por título, en español o en el original.</p>';
      return;
    }
    const quiza = parecidos.elegidos(s.quiza, s.filtro);
    const arriba = quiza.length ? `${tituloSeccion('Quizá buscas')}<ul class="cp-busq-lista">${quiza.map((m) => fila(datos.medio(m.id) ?? m, valorar)).join('')}</ul>` : '';
    if (s.error) {
      lista.innerHTML = `${arriba}<p class="cp-error">${esc(s.error)} <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>`;
      return;
    }
    const enQuiza = new Set(quiza.map((m) => m.id));
    const r = s.resultados.filter((m) => (s.filtro === 'todo' || m.tipo === s.filtro) && !enQuiza.has(m.id));
    const quedan = s.pagina < s.paginas;
    const esqueleto = s.cargando ? '<li class="cp-busq-esqueleto" aria-hidden="true"><i></i><span><b></b><b></b></span></li>'.repeat(r.length ? 1 : 3) : '';
    lista.innerHTML = `
      ${arriba}
      ${arriba && (r.length || s.cargando) ? tituloSeccion('Resultados', { extra: r.length ? `${r.length}${quedan ? '+' : ''}` : '' }) : !s.cargando || r.length ? `<p class="cp-resultados">${r.length}${quedan ? '+' : ''} ${r.length === 1 && !quedan ? 'resultado' : 'resultados'}</p>` : ''}
      <ul class="cp-busq-lista">${r.map((m) => fila(datos.medio(m.id) ?? m, valorar)).join('')}${esqueleto}</ul>
      ${!s.cargando && quedan ? `<button type="button" class="cp-ver-mas" data-cp-mas${s.mas ? ' disabled' : ''}>${s.mas ? 'Cargando…' : 'Más resultados'}</button>` : ''}
      ${!s.cargando && !r.length && !arriba && !quedan ? '<p class="cp-pista">No hay nada con ese título. Prueba con el título original.</p>' : ''}`;
  };

  const lanzar = () => {
    const texto = s.texto.trim();
    control?.abort();
    if (texto.length < 2) { s.resultados = []; s.quiza = []; s.paginas = 1; s.cargando = false; pintar(); return; }
    control = new AbortController();
    const mio = control;
    s.cargando = true;
    s.error = null;
    s.mas = false;
    pintar();
    const recordar = () => { ultimo = { texto: s.texto, filtro: s.filtro, resultados: s.resultados, quiza: s.quiza, pagina: s.pagina, paginas: s.paginas }; };
    parecidos.buscar(texto, mio.signal).then((l) => {
      if (mio !== control || mio.signal.aborted) return;
      s.quiza = l;
      if (!s.cargando) recordar();
      pintar();
    }).catch(() => {});
    tmdb.buscar(texto, mio.signal).then(({ lista: r, paginas }) => {
      if (mio !== control) return;
      s.resultados = r;
      s.pagina = 1;
      s.paginas = paginas;
      s.cargando = false;
      recordar();
      pintar();
    }).catch((e) => {
      if (mio !== control || mio.signal.aborted) return;
      s.cargando = false;
      s.error = e?.name === 'Tiempo' || e?.name === 'AbortError' || e?.name === 'TimeoutError' ? 'TMDB tarda demasiado.' : 'No se ha podido buscar.';
      pintar();
    });
  };

  /** La página siguiente de TMDB. */
  const masResultados = () => {
    const mio = control;
    const p = s.pagina + 1;
    s.mas = true;
    pintar();
    tmdb.buscar(s.texto.trim(), mio?.signal, p).then(({ lista: r }) => {
      if (mio !== control) return;
      const ya = new Set(s.resultados.map((m) => m.id));
      s.resultados = [...s.resultados, ...r.filter((m) => !ya.has(m.id))];
      s.pagina = p;
      ultimo = { ...ultimo, resultados: s.resultados, pagina: p };
    }).catch(() => { if (mio === control) aviso('No se han podido cargar más.'); })
      .finally(() => { if (mio === control) { s.mas = false; pintar(); } });
  };

  q.addEventListener('input', () => {
    s.texto = q.value;
    clearTimeout(temporizador);
    temporizador = setTimeout(lanzar, 350);
    if (!s.texto.trim()) { control?.abort(); s.resultados = []; s.quiza = []; s.paginas = 1; s.cargando = false; ultimo = { ...ultimo, texto: '', resultados: [], quiza: [], pagina: 1, paginas: 1 }; pintar(); }
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(temporizador); lanzar(); q.blur(); } });

  const clic = (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { s.filtro = f.dataset.filtro; ultimo.filtro = s.filtro; pintar(); return; }
    if (e.target.closest('[data-cp-reintentar]')) { lanzar(); return; }
    const mas = e.target.closest('[data-cp-mas]');
    if (mas) { if (!mas.disabled) masResultados(); return; }
    const v = e.target.closest('[data-cp-valorar-id]');
    if (v) {
      e.preventDefault();
      abrirValorar(v.dataset.cpValorarId, { alFallar: aviso });
    }
  };
  el.addEventListener('click', clic);
  pintar();
  // El teclado al entrar (no al volver con resultados).
  if (!s.texto) requestAnimationFrame(() => { if (!el.hidden) q.focus({ preventScroll: true }); });
  const quitar = datos.suscribir(() => { if (!s.cargando) pintar(); });
  return () => { quitar(); control?.abort(); clearTimeout(temporizador); el.removeEventListener('click', clic); };
}
