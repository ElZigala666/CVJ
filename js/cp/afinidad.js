// Afinidad en cine y series, con la misma cuenta que el Comparar de CVJ (100 − diferencia media × 20,
// con 3 títulos puntuados por los dos como mínimo). Pestaña "Comparar" de la sala de otro y pestaña
// "Afinidad" de la mía.
import { avatar } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import * as datos from './datos.js';
import { esc, poster, rutaMedio, tituloSeccion, visto } from './ui.js';

const MIN_COMUNES = 3;
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const pct = (n) => `${Math.min(100, Math.max(0, Number(n) * 10))}%`;

const porcentaje = (l) => (l.length < MIN_COMUNES ? null
  : Math.max(0, Math.round(100 - (l.reduce((s, x) => s + x.dif, 0) / l.length) * 20)));

/** Todo lo que se compara entre dos personas (a = yo). */
export function comparar(a, b) {
  const mio = new Map(datos.valoracionesDeUsuario(a).map((v) => [v.medio_id, v]));
  const ambos = [];
  const querer = [];
  const notas = [];
  for (const v of datos.valoracionesDeUsuario(b)) {
    const m = datos.medio(v.medio_id);
    const y = mio.get(v.medio_id);
    if (!m || !y) continue;
    if (v.estado === 'quiero' && y.estado === 'quiero') querer.push({ medio: m, a: y, b: v });
    if (!visto(v) || !visto(y)) continue;
    const x = { medio: m, a: y, b: v };
    ambos.push(x);
    if (v.nota != null && y.nota != null) notas.push({ ...x, dif: Math.abs(Number(v.nota) - Number(y.nota)), suma: Number(v.nota) + Number(y.nota) });
  }
  const reciente = (x, y) => String(y.b.estado_en).localeCompare(String(x.b.estado_en));
  ambos.sort((x, y) => ((y.a.nota != null && y.b.nota != null) - (x.a.nota != null && x.b.nota != null)) || reciente(x, y));
  querer.sort(reciente);
  return {
    ambos, querer, comunes: notas.length,
    afinidad: porcentaje(notas),
    cine: porcentaje(notas.filter((x) => x.medio.tipo !== 'serie')),
    series: porcentaje(notas.filter((x) => x.medio.tipo === 'serie')),
    diferencia: notas.length ? notas.reduce((s, x) => s + x.dif, 0) / notas.length : null,
    discrepan: notas.filter((x) => x.dif > 0).sort((x, y) => y.dif - x.dif || y.suma - x.suma).slice(0, 5),
    coinciden: [...notas].sort((x, y) => x.dif - y.dif || y.suma - x.suma).slice(0, 5),
  };
}

const por = (n) => (n == null ? '—' : `${n}%`);

function filaDiscrepa(x, yo, u) {
  const na = Number(x.a.nota);
  const nb = Number(x.b.nota);
  return `
    <a class="discrepa" href="${rutaMedio(x.medio)}" data-sel="${esc(x.medio.id)}" data-sel-tipo="fila" data-k="d-${esc(x.medio.id)}">
      ${poster(x.medio, { ancho: 54, clase: 'cp-poster-fila', franja: true })}
      <div class="discrepa-info">
        <div class="discrepa-cab"><span class="discrepa-nombre">${esc(x.medio.titulo)}</span><span class="discrepa-dif">±${formatearNota(x.dif)}</span></div>
        <div class="discrepa-barra" aria-hidden="true">
          <div class="discrepa-pista"></div>
          <div class="discrepa-tramo" style="left:${pct(Math.min(na, nb))};width:${pct(x.dif)}"></div>
          <span class="discrepa-punto" style="left:${pct(nb)}">${avatar(u, 20)}</span>
          <span class="discrepa-punto" style="left:${pct(na)}">${avatar(yo, 20)}</span>
        </div>
        <div class="discrepa-pie"><span>Tú <strong>${formatearNota(na)} ${notaALetra(na)}</strong></span><span>${esc(u.nombre)} <strong>${formatearNota(nb)} ${notaALetra(nb)}</strong></span></div>
      </div>
    </a>`;
}

const filaCoincide = (x) => `
  <a class="coincide" href="${rutaMedio(x.medio)}" data-sel="${esc(x.medio.id)}" data-sel-tipo="fila" data-k="i-${esc(x.medio.id)}">
    ${poster(x.medio, { ancho: 54, clase: 'cp-poster-fila', franja: true })}
    <span class="coincide-nombre">${esc(x.medio.titulo)}</span>
    <span class="coincide-notas"><strong>${formatearNota(x.a.nota)}</strong> · <strong>${formatearNota(x.b.nota)}</strong></span>
  </a>`;

const nota = (v) => (v.nota != null ? formatearNota(v.nota) : '—');
const carrusel = (lista, clave, u, conNotas) => `
  <div class="cp-carrusel cp-comunes" data-scroll="${clave}" data-lista>${lista.map((x) => `
    <a class="cp-mini grande" href="${rutaMedio(x.medio)}" data-sel="${esc(x.medio.id)}" data-k="${clave}-${esc(x.medio.id)}">
      ${poster(x.medio, { ancho: 104, clase: 'cp-poster-comun', franja: true })}
      ${conNotas ? `<span class="cp-dos-notas"><span>Tú <b>${nota(x.a)}</b></span><span>${esc(u.inicial || u.nombre?.[0] || '?')} <b>${nota(x.b)}</b></span></span>` : ''}
    </a>`).join('')}</div>`;

/** La pestaña "Comparar" de la sala de u. */
export function htmlComparar(yo, u) {
  const c = comparar(yo.id, u.id);
  return `
    <div class="cp-comparar">
      <section class="comparar-tarjeta">
        <div class="comparar-cara">
          <span class="comparar-lado">${avatar(yo, 60)}<span class="comparar-nombre">Tú</span></span>
          <div class="comparar-afinidad">
            <span class="comparar-pct">${por(c.afinidad)}</span>
            <span class="comparar-pct-etq">${c.afinidad == null ? `${plural(c.comunes, 'título puntuado', 'títulos puntuados')} por los dos` : `afinidad en ${c.comunes} títulos`}</span>
          </div>
          <span class="comparar-lado">${avatar(u, 60)}<span class="comparar-nombre">${esc(u.nombre)}</span></span>
        </div>
        ${c.afinidad == null ? `<p class="cp-pista">Para la afinidad hacen falta al menos ${MIN_COMUNES} títulos con nota de los dos.</p>` : `
          <div class="cp-perfil-datos cp-comparar-datos">
            <div><b>${por(c.cine)}</b><small>Cine</small></div>
            <div><b>${por(c.series)}</b><small>Series</small></div>
            <div><b>${formatearNota(c.diferencia)}</b><small>Diferencia media</small></div>
          </div>`}
      </section>
      ${c.afinidad != null && c.discrepan.length ? `<section class="cp-seccion">${tituloSeccion('Donde más discrepáis')}<div data-lista>${c.discrepan.map((x) => filaDiscrepa(x, yo, u)).join('')}</div></section>` : ''}
      ${c.afinidad != null ? `<section class="cp-seccion">${tituloSeccion('Donde coincidís')}<div data-lista>${c.coinciden.map(filaCoincide).join('')}</div></section>` : ''}
      <section class="cp-seccion">${tituloSeccion('Lo que habéis visto los dos', { icono: 'vista', extra: String(c.ambos.length) })}${c.ambos.length ? carrusel(c.ambos, 'cp-ambos', u, true) : '<p class="cp-pista">Nada en común todavía.</p>'}</section>
      <section class="cp-seccion">${tituloSeccion('Lo que queréis ver los dos', { icono: 'quiero', extra: String(c.querer.length) })}${c.querer.length ? carrusel(c.querer, 'cp-querer', u, false) : '<p class="cp-pista">Nada en común todavía.</p>'}</section>
    </div>`;
}

/** La pestaña "Afinidad" de Mi sala: todos los de CP, de más a menos afín. */
export function htmlAfinidad(yo) {
  const lista = datos.activos().filter((u) => u.id !== yo.id).map((u) => ({ u, c: comparar(yo.id, u.id) }))
    .sort((a, b) => (b.c.afinidad ?? -1) - (a.c.afinidad ?? -1) || b.c.comunes - a.c.comunes || a.u.nombre.localeCompare(b.u.nombre, 'es'));
  if (!lista.length) return '<p class="cp-pista cp-afin-vacia">Nadie más tiene CP activado todavía.</p>';
  return `
    <ol class="cp-afin">${lista.map(({ u, c }, i) => `
      <li data-k="af-${esc(u.id)}"><a class="cp-afin-fila" href="#cp/perfil/${esc(u.id)}/comparar">
        <b class="cp-afin-n">${c.afinidad == null ? '' : i + 1}</b>
        ${avatar(u, 44)}
        <span class="cp-afin-texto">
          <strong>${esc(u.nombre)}</strong>
          <small>${c.afinidad == null ? `${plural(c.comunes, 'título puntuado', 'títulos puntuados')} por los dos (hacen falta ${MIN_COMUNES})` : `${c.comunes} en común · Cine ${por(c.cine)} · Series ${por(c.series)}`}</small>
          ${c.afinidad == null ? '' : `<i class="cp-afin-barra"><i style="width:${c.afinidad}%"></i></i>`}
        </span>
        <b class="cp-afin-pct">${por(c.afinidad)}</b>
      </a></li>`).join('')}</ol>`;
}
