// Buscar (cp-diseno 04): películas y series de TMDB con póster, año, tipo y lo que opina el
// grupo; "+" valora sin entrar en la ficha. #cp/valorar (el "+" de la barra): igual, pero tocar
// un resultado abre Valorar. Filtro Todo / Películas / Series.
import { icono } from '../../icons.js';
import { chipLetra, aviso } from '../../ui.js';
import { formatearNota, notaALetra, mediaGrupo } from '../../notas.js';
import * as datos from '../datos.js';
import * as tmdb from '../tmdb.js';
import { cabecera } from '../piezas.js';
import { esc, poster, metaMedio, chipTipo, rutaMedio, visto, tituloSeccion } from '../ui.js';
import { abrirValorar } from '../valorar.js';
import { marcas } from '../marcar.js';

let ultimo = { texto: '', filtro: 'todo', resultados: [] }; // se recuerda mientras la app está abierta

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
    <li class="cp-busq-fila" data-k="b-${esc(m.id)}">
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
  let s = { ...ultimo, cargando: false, error: null };
  let control = null;
  let temporizador = null;

  el.innerHTML = `
    ${cabecera()}
    <div class="cp-buscar">
      ${valorar ? '<p class="cp-buscar-pista">¿Qué has visto? Búscalo y ponle nota.</p>' : ''}
      <label class="cp-buscador">
        ${icono('buscar', { tam: 20, color: 'var(--cp-texto-2)' })}
        <input type="search" id="cp-q" placeholder="Película o serie" autocomplete="off" enterkeyhint="search" aria-label="Buscar película o serie" value="${esc(s.texto)}">
      </label>
      <div class="cp-filtros" role="tablist" aria-label="Tipo">
        ${[['todo', 'Todo'], ['pelicula', 'Películas'], ['serie', 'Series']].map(([v, t]) => `<button type="button" role="tab" class="cp-filtro" data-filtro="${v}">${t}</button>`).join('')}
      </div>
      <div data-ref="lista"></div>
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
    if (s.error) {
      lista.innerHTML = `<p class="cp-error">${esc(s.error)} <button type="button" class="enlace-discreto" data-cp-reintentar>Reintentar</button></p>`;
      return;
    }
    const r = s.resultados.filter((m) => s.filtro === 'todo' || m.tipo === s.filtro);
    const esqueleto = s.cargando ? '<li class="cp-busq-esqueleto" aria-hidden="true"><i></i><span><b></b><b></b></span></li>'.repeat(r.length ? 1 : 3) : '';
    lista.innerHTML = `
      ${!s.cargando || r.length ? `<p class="cp-resultados">${r.length} ${r.length === 1 ? 'resultado' : 'resultados'}</p>` : ''}
      <ul class="cp-busq-lista">${r.map((m) => fila(datos.medio(m.id) ?? m, valorar)).join('')}${esqueleto}</ul>
      ${!s.cargando && !r.length ? '<p class="cp-pista">No hay nada con ese título. Prueba con el título original.</p>' : ''}`;
  };

  const lanzar = () => {
    const texto = s.texto.trim();
    control?.abort();
    if (texto.length < 2) { s.resultados = []; s.cargando = false; pintar(); return; }
    control = new AbortController();
    const mio = control;
    s.cargando = true;
    s.error = null;
    pintar();
    tmdb.buscar(texto, mio.signal).then((r) => {
      if (mio !== control) return;
      s.resultados = r;
      s.cargando = false;
      ultimo = { texto: s.texto, filtro: s.filtro, resultados: r };
      pintar();
    }).catch((e) => {
      if (mio !== control || mio.signal.aborted) return;
      s.cargando = false;
      s.error = e?.name === 'Tiempo' || e?.name === 'AbortError' || e?.name === 'TimeoutError' ? 'TMDB tarda demasiado.' : 'No se ha podido buscar.';
      pintar();
    });
  };

  q.addEventListener('input', () => {
    s.texto = q.value;
    clearTimeout(temporizador);
    temporizador = setTimeout(lanzar, 350);
    if (!s.texto.trim()) { control?.abort(); s.resultados = []; s.cargando = false; ultimo = { ...ultimo, texto: '', resultados: [] }; pintar(); }
  });
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { clearTimeout(temporizador); lanzar(); q.blur(); } });

  const clic = (e) => {
    const f = e.target.closest('[data-filtro]');
    if (f) { s.filtro = f.dataset.filtro; ultimo.filtro = s.filtro; pintar(); return; }
    if (e.target.closest('[data-cp-reintentar]')) { lanzar(); return; }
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
