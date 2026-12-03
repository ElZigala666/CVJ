// "Lo último del grupo": lo que va marcando cada uno. Lo que alguien marca seguido (del mismo modo, en 12
// horas) va en una sola fila: "Pablo completó 4 series".
import { icono } from '../icons.js';
import { avatar, chipLetra } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import * as soyese from '../soyese.js';
import * as datos from './datos.js';
import { activas } from './grupo.js';
import { esc, poster, rutaMedio, tipoTexto, cuando, visto } from './ui.js';

const JUNTO = 12 * 3600000;
const t = (v) => new Date(v.estado_en).getTime();

/** [{ u, modo, vs, fecha }] (o { pacto, fecha }), lo más reciente primero. */
export function filas({ pactos = false } = {}) {
  const salida = [];
  const abiertas = new Map(); // persona + modo → su última fila
  for (const v of activas().filter((x) => visto(x) || x.estado === 'quiero').sort((a, b) => t(b) - t(a))) {
    const tipo = datos.medio(v.medio_id).tipo;
    const modo = v.estado === 'vista' ? (tipo === 'serie' && !v.matiz ? 'termino' : 'vio') : v.estado;
    const k = `${v.usuario_id}:${modo}`;
    const f = abiertas.get(k);
    if (f && t(f.vs[f.vs.length - 1]) - t(v) < JUNTO && !v.resena?.trim()) { f.vs.push(v); continue; }
    const nueva = { u: datos.usuario(v.usuario_id), modo, vs: [v], fecha: String(v.estado_en) };
    if (!nueva.u) continue;
    // Con reseña va sola: lo siguiente no se le suma.
    if (!v.resena?.trim()) abiertas.set(k, nueva);
    salida.push(nueva);
  }
  if (pactos) for (const x of soyese.eventosActividad('cp')) salida.push({ pacto: x, fecha: String(x.fecha) });
  return salida.sort((a, b) => b.fecha.localeCompare(a.fecha));
}

const VERBO = { vio: 'vio', termino: 'completó', viendo: 'está viendo', dejada: 'dejó', quiero: 'quiere ver' };
const unidad = (vs) => {
  const series = vs.filter((v) => datos.medio(v.medio_id).tipo === 'serie').length;
  return series === vs.length ? 'series' : series ? 'títulos' : 'películas';
};

export function htmlFilaActividad(f, yoId, { maxPosters = 3 } = {}) {
  if (f.pacto) return soyese.filaActividad(f.pacto);
  const ms = f.vs.map((v) => datos.medio(v.medio_id));
  const n = ms.length;
  const nombres = ms.map((m) => m.titulo);
  const quien = f.u.id === yoId ? 'Tú' : f.u.nombre;
  const verbo = f.u.id === yoId ? { vio: 'viste', termino: 'completaste', viendo: 'estás viendo', dejada: 'dejaste', quiero: 'quieres ver' }[f.modo] : VERBO[f.modo];
  const que = n === 1 ? nombres[0] : n === 2 ? nombres.join(' y ') : `${n} ${unidad(f.vs)}`;
  const sub = `${n === 1 ? tipoTexto(ms[0]) : n === 2 ? unidad(f.vs).replace(/^./, (c) => c.toUpperCase()) : `${nombres.slice(0, 2).join(', ')} y ${n - 2} más`} · ${cuando(f.fecha)}`;
  const notas = f.vs.filter((v) => v.nota != null).map((v) => Number(v.nota));
  const media = notas.length ? notas.reduce((a, b) => a + b, 0) / notas.length : null;
  const pila = ms.slice(0, n > 2 ? maxPosters : 1);
  return `
    <a class="cp-act" href="${n > 2 ? `#cp/actividad` : rutaMedio(ms[0])}" data-k="act-${esc(f.vs[0].id)}"${n > 2 ? ` data-act-abrir="${esc(f.vs.map((v) => v.medio_id).join(' '))}"` : ''}>
      <span class="cp-act-pila" style="--n:${pila.length}">${pila.map((m, i) => `<span style="--i:${i}">${poster(m, { ancho: 36 })}</span>`).join('')}</span>
      <span class="cp-act-texto"><span><strong>${esc(quien)}</strong> ${verbo} ${esc(que)}</span><small>${esc(sub)}</small></span>
      ${media != null ? `<span class="cp-act-nota">${formatearNota(media)}${chipLetra(notaALetra(media), 'mini')}</span>` : f.modo === 'vio' || f.modo === 'termino' ? '<small class="cp-act-sin">sin nota</small>' : ''}
    </a>`;
}

/** Las grandes (3 títulos o más): su lista en una hoja. */
document.addEventListener('click', (e) => {
  const a = e.target.closest?.('[data-act-abrir]');
  if (!a) return;
  e.preventDefault();
  const ms = a.dataset.actAbrir.split(' ').map((id) => datos.medio(id)).filter(Boolean);
  import('../hoja.js').then((m) => m.abrirHoja({
    titulo: a.querySelector('.cp-act-texto > span')?.textContent ?? '',
    html: `<div class="cp-bib-rejilla" data-lista>${ms.map((x) => `<a class="cp-bib-item" href="${rutaMedio(x)}" data-k="${esc(x.id)}">${poster(x, { ancho: 110, clase: 'cp-poster-bib', franja: true })}<span class="cp-bib-titulo">${esc(x.titulo)}<small>${x.anio ?? ''}</small></span></a>`).join('')}</div>`,
    alMontar(cuerpo, cerrar) { cuerpo.addEventListener('click', (ev) => { if (ev.target.closest('a[href]')) cerrar(true); }); },
  }));
});

/** La grande de la Cartelera: lo último con reseña (de esta semana); si no, con nota; si no, lo último. */
export function destacada(lista) {
  const solas = lista.filter((f) => f.vs?.length === 1 && f.modo !== 'quiero');
  const reciente = (f) => Date.now() - new Date(f.fecha).getTime() < 7 * 86400000;
  return solas.find((f) => reciente(f) && f.vs[0].resena?.trim()) ?? solas.find((f) => f.vs[0].nota != null) ?? solas[0] ?? null;
}

export function htmlDestacada(f, yoId, urlFondo) {
  const v = f.vs[0];
  const m = datos.medio(v.medio_id);
  const verbo = f.u.id === yoId ? { vio: 'la viste', termino: 'la completaste', viendo: 'la estás viendo', dejada: 'la dejaste' } : { vio: 'la vio', termino: 'la completó', viendo: 'la está viendo', dejada: 'la dejó' };
  return `
    <a class="cp-hero" href="${rutaMedio(m)}" data-k="hero-${esc(v.id)}">
      ${m.fondo ? `<img src="${esc(urlFondo(m.fondo, 780))}" alt="" decoding="async" onload="this.classList.add('ok')">` : '<i class="cp-hero-liso"></i>'}
      <span class="cp-hero-cuerpo">
        ${poster(m, { ancho: 96, clase: 'cp-hero-poster' })}
        <span class="cp-hero-texto">
          <span class="cp-hero-quien">${avatar(f.u, 20)}<strong>${esc(f.u.id === yoId ? 'Tú' : f.u.nombre)}</strong><small>${verbo[f.modo]} ${esc(cuando(f.fecha))}</small></span>
          <strong class="cp-hero-titulo">${esc(m.titulo)}</strong>
          ${v.resena?.trim() ? `<span class="cp-hero-resena">«${esc(v.resena.trim())}»</span>` : ''}
        </span>
        ${v.nota != null ? `<span class="cp-hero-nota"><b>${formatearNota(v.nota)}</b>${chipLetra(notaALetra(v.nota), 'mini')}${v.favorita ? icono('favorita', { tam: 13, color: 'var(--cp-bombilla)', etiqueta: 'Favorita' }) : ''}</span>` : ''}
      </span>
    </a>`;
}
