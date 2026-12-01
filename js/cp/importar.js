// Importar a CP (Ajustes de CP): de Letterboxd (el ZIP de su exportación, o sus CSV: watched,
// ratings, diary y watchlist) y de IMDb (el CSV de valoraciones, o el de la watchlist).
// Se empareja con TMDB (IMDb por su id tt…, exacto; Letterboxd por título y año), se revisa en
// una hoja (qué se ha encontrado, qué no, qué ya tenía) y solo entonces se guarda: los medios en
// la tabla (función tmdb) y las valoraciones de una vez con cp_importar() (sin avisos a nadie y
// sin tocar lo que ya estaba marcado). Notas: Letterboxd 0,5-5 × 2; IMDb 1-10 tal cual.
import { usuarioActual } from '../sesion.js';
import { aviso } from '../ui.js';
import { abrirHoja } from '../hoja.js';
import { formatearNota, notaALetra } from '../notas.js';
import * as datos from './datos.js';
import * as tmdb from './tmdb.js';
import { esc, tipoTexto } from './ui.js';

// ---------------------------------------------------------------------------
// Leer archivos: CSV y ZIP (sin librerías: el ZIP con DecompressionStream)
// ---------------------------------------------------------------------------
export function leerCsv(texto) {
  const filas = [];
  let fila = [];
  let campo = '';
  let comillas = false;
  const t = texto.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some((x) => x !== '')) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo); if (fila.some((x) => x !== '')) filas.push(fila); }
  const [cab = [], ...resto] = filas;
  return resto.map((f) => Object.fromEntries(cab.map((k, i) => [k.trim(), (f[i] ?? '').trim()])));
}

async function descomprimir(datosZip) {
  if (typeof DecompressionStream === 'undefined') throw new Error('Este navegador no abre ZIP: sube los CSV sueltos.');
  const s = new Blob([datosZip]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}

/** Los archivos de un ZIP: { 'watched.csv': texto, ... } (solo los .csv). */
export async function leerZip(buffer) {
  const v = new DataView(buffer);
  const b = new Uint8Array(buffer);
  let fin = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  if (fin < 0) throw new Error('No parece un ZIP.');
  const n = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const salida = {};
  const dec = new TextDecoder('utf-8');
  for (let k = 0; k < n; k++) {
    if (v.getUint32(p, true) !== 0x02014b50) break;
    const metodo = v.getUint16(p + 10, true);
    const comprimido = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const largoExtra = v.getUint16(p + 30, true);
    const largoComentario = v.getUint16(p + 32, true);
    const local = v.getUint32(p + 42, true);
    const nombre = dec.decode(b.subarray(p + 46, p + 46 + largoNombre));
    p += 46 + largoNombre + largoExtra + largoComentario;
    if (!/\.csv$/i.test(nombre)) continue;
    const ini = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const crudo = b.subarray(ini, ini + comprimido);
    const bytes = metodo === 0 ? crudo : metodo === 8 ? await descomprimir(crudo) : null;
    if (bytes) salida[nombre.toLowerCase()] = dec.decode(bytes); // con su carpeta: deleted/, lists/... no cuentan
  }
  return salida;
}

// ---------------------------------------------------------------------------
// De cada servicio a filas { titulo, anio, imdb, tipo, nota, estado, fecha }
// ---------------------------------------------------------------------------
const fecha = (t) => (/^\d{4}-\d{2}-\d{2}/.test(t ?? '') ? new Date(`${t.slice(0, 10)}T12:00:00`).toISOString() : null);

/** Letterboxd: archivos { nombre: texto } → filas (vistas con su nota y la watchlist). */
export function deLetterboxd(archivos) {
  const por = new Map();
  const clave = (r) => r['Letterboxd URI'] || `${r.Name}|${r.Year}`;
  const poner = (r, cambios) => {
    if (!r.Name) return;
    const k = `${r.Name}|${r.Year}`;
    const ya = por.get(k) ?? { titulo: r.Name, anio: Number(r.Year) || null, tipo: 'pelicula', estado: null, nota: null, fecha: null, uri: clave(r) };
    por.set(k, { ...ya, ...Object.fromEntries(Object.entries(cambios).filter(([, x]) => x != null)) });
  };
  const nombres = Object.keys(archivos);
  const PRINCIPALES = ['watched.csv', 'ratings.csv', 'diary.csv', 'watchlist.csv'];
  const de = (n) => nombres.filter((x) => x === n).flatMap((x) => leerCsv(archivos[x]));
  // Solo los de la raíz (el ZIP trae deleted/, lists/, likes/...). Un CSV suelto con otro
  // nombre solo cuenta si no hay ninguno de los principales.
  const hayPrincipales = nombres.some((x) => PRINCIPALES.includes(x));
  const sueltos = hayPrincipales ? [] : nombres.filter((x) => !x.includes('/'));
  for (const r of de('watchlist.csv')) poner(r, { estado: 'quiero', fecha: fecha(r.Date) });
  for (const r of de('watched.csv')) poner(r, { estado: 'vista', fecha: fecha(r.Date) });
  for (const r of de('diary.csv')) poner(r, { estado: 'vista', fecha: fecha(r['Watched Date'] || r.Date), nota: r.Rating ? Number(r.Rating) * 2 : null });
  for (const r of de('ratings.csv')) poner(r, { estado: 'vista', nota: r.Rating ? Number(r.Rating) * 2 : null, fecha: fecha(r.Date) });
  // Un CSV suelto con otro nombre: por sus columnas.
  for (const n of sueltos) for (const r of leerCsv(archivos[n])) {
    if ('Rating' in r) poner(r, { estado: 'vista', nota: r.Rating ? Number(r.Rating) * 2 : null, fecha: fecha(r.Date) });
    else poner(r, { estado: /watchlist/i.test(n) ? 'quiero' : 'vista', fecha: fecha(r.Date) });
  }
  // Lo visto gana a la watchlist.
  return [...por.values()].filter((x) => x.estado);
}

const TIPOS_IMDB = {
  movie: 'pelicula', 'tv movie': 'pelicula', tvmovie: 'pelicula', short: 'pelicula', video: 'pelicula',
  'tv series': 'serie', tvseries: 'serie', 'tv mini series': 'serie', tvminiseries: 'serie',
};
/** IMDb: el CSV de valoraciones (con "Your Rating") o de la watchlist (sin ella). */
export function deImdb(texto) {
  return leerCsv(texto).map((r) => {
    const tipo = TIPOS_IMDB[String(r['Title Type'] ?? 'movie').toLowerCase()];
    if (!tipo || !/^tt\d+$/.test(r.Const ?? '')) return null;
    const conNota = 'Your Rating' in r;
    const nota = conNota && r['Your Rating'] ? Number(r['Your Rating']) : null;
    return {
      titulo: r.Title || r['Original Title'], anio: Number(r.Year) || null, imdb: r.Const, tipo,
      estado: conNota ? 'vista' : 'quiero', nota, fecha: fecha(r['Date Rated'] || r.Created),
    };
  }).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Emparejar, revisar y guardar
// ---------------------------------------------------------------------------
const LOTE = 50;

export function abrirImportar(servicio) {
  const entrada = document.createElement('input');
  entrada.type = 'file';
  entrada.accept = servicio === 'letterboxd' ? '.zip,.csv' : '.csv';
  entrada.multiple = servicio === 'letterboxd';
  entrada.addEventListener('change', () => { if (entrada.files.length) importarArchivos(servicio, [...entrada.files]); });
  entrada.click();
}

/** Leer los archivos elegidos (ZIP o CSV) y abrir la revisión. */
export async function importarArchivos(servicio, archivos) {
  try {
    let filas;
    if (servicio === 'imdb') filas = deImdb(await archivos[0].text());
    else {
      const todos = {};
      for (const f of archivos) {
        if (/\.zip$/i.test(f.name)) Object.assign(todos, await leerZip(await f.arrayBuffer()));
        else todos[f.name.toLowerCase()] = await f.text();
      }
      filas = deLetterboxd(todos);
    }
    if (!filas.length) { aviso('No he encontrado películas en ese archivo.'); return; }
    revisar(servicio, filas);
  } catch (e) {
    aviso(e?.message || 'No se ha podido leer el archivo.');
  }
}

function revisar(servicio, filas) {
  const yo = usuarioActual();
  const nombre = servicio === 'imdb' ? 'IMDb' : 'Letterboxd';
  const control = new AbortController();
  const encontrados = []; // { fila, m, ya, elegido }
  const perdidos = [];
  let hechos = 0;
  let fase = 'buscando'; // buscando | revisar | guardando | hecho
  let guardadas = 0;
  let cont = null;

  const pintar = () => {
    if (!cont) return;
    if (fase === 'buscando') {
      cont.innerHTML = `<div class="cpi-progreso"><p>Buscando en TMDB… <b>${hechos}</b> de ${filas.length}</p><i style="--p:${(hechos / filas.length) * 100}%"></i></div>`;
      return;
    }
    if (fase === 'guardando' || fase === 'hecho') {
      cont.innerHTML = `<div class="cpi-progreso"><p>${fase === 'hecho' ? `Listo: <b>${guardadas}</b> ${guardadas === 1 ? 'título importado' : 'títulos importados'}.` : 'Guardando…'}</p>${fase === 'hecho' ? '' : '<i class="indeterminado"></i>'}</div>${fase === 'hecho' ? '<button type="button" class="boton-principal" data-cpi="cerrar">Cerrar</button>' : ''}`;
      return;
    }
    const nuevos = encontrados.filter((x) => !x.ya);
    const elegidos = nuevos.filter((x) => x.elegido).length;
    cont.innerHTML = `
      <p class="ajustes-nota">${encontrados.length} encontradas${perdidos.length ? ` · ${perdidos.length} sin encontrar` : ''}${encontrados.length - nuevos.length ? ` · ${encontrados.length - nuevos.length} ya estaban en tus listas (no se tocan)` : ''}. Quita lo que no quieras importar.</p>
      <div class="cpi-acciones"><button type="button" class="enlace-discreto" data-cpi="todas">Marcar todas</button><button type="button" class="enlace-discreto" data-cpi="ninguna">Ninguna</button></div>
      <ul class="cpi-lista">${nuevos.map((x, i) => `
        <li><label class="cpi-fila">
          <input type="checkbox" data-cpi-i="${encontrados.indexOf(x)}"${x.elegido ? ' checked' : ''}>
          ${x.m.poster ? `<img src="${esc(tmdb.urlPoster(x.m.poster, 40))}" alt="" loading="lazy">` : '<i class="cpi-sin"></i>'}
          <span class="cpi-texto"><strong>${esc(x.m.titulo)}</strong><small>${[x.m.anio, tipoTexto(x.m), x.fila.titulo !== x.m.titulo ? `«${esc(x.fila.titulo)}»` : ''].filter(Boolean).join(' · ')}</small></span>
          <span class="cpi-estado">${x.fila.estado === 'quiero' ? 'Quiero ver' : x.fila.nota != null ? `${formatearNota(x.fila.nota)} <b class="letra letra-mini" data-tier="${notaALetra(x.fila.nota)}">${notaALetra(x.fila.nota)}</b>` : 'Vista'}</span>
        </label></li>`).join('')}</ul>
      ${perdidos.length ? `<details class="cpi-perdidos"><summary>Sin encontrar (${perdidos.length})</summary><ul>${perdidos.map((f) => `<li>${esc(f.titulo)}${f.anio ? ` (${f.anio})` : ''}</li>`).join('')}</ul></details>` : ''}
      <button type="button" class="boton-principal cpi-guardar" data-cpi="guardar"${elegidos ? '' : ' disabled'}>Importar ${elegidos} ${elegidos === 1 ? 'título' : 'títulos'}</button>`;
  };

  async function buscar() {
    for (let i = 0; i < filas.length && !control.signal.aborted; i += LOTE) {
      const lote = filas.slice(i, i + LOTE);
      let r = [];
      try { r = await tmdb.emparejar(lote.map(({ titulo, anio, imdb, tipo }) => ({ titulo, anio, imdb, tipo })), control.signal); } catch { r = []; }
      lote.forEach((fila, k) => {
        const m = r[k];
        if (!m) { perdidos.push(fila); return; }
        datos.recordarMedio(m);
        const ya = !!datos.miValoracion(yo.id, m.id) || encontrados.some((x) => x.m.id === m.id);
        encontrados.push({ fila, m, ya, elegido: !ya });
      });
      hechos = Math.min(filas.length, i + LOTE);
      pintar();
    }
    if (control.signal.aborted) return;
    fase = 'revisar';
    pintar();
  }

  async function guardar() {
    const elegidos = encontrados.filter((x) => !x.ya && x.elegido);
    if (!elegidos.length) return;
    fase = 'guardando';
    pintar();
    try {
      const faltan = [...new Set(elegidos.map((x) => x.m.id).filter((id) => !datos.enTabla(id)))];
      for (let i = 0; i < faltan.length; i += LOTE) await tmdb.guardarMedios(faltan.slice(i, i + LOTE), control.signal);
      const filasBd = elegidos.filter((x) => datos.enTabla(x.m.id)).map((x) => ({ medio_id: x.m.id, estado: x.fila.estado, nota: x.fila.estado === 'quiero' ? null : x.fila.nota, estado_en: x.fila.fecha }));
      for (let i = 0; i < filasBd.length; i += 300) guardadas += await datos.importar(yo.id, filasBd.slice(i, i + 300));
      fase = 'hecho';
      await datos.refrescar();
    } catch (e) {
      fase = 'revisar';
      aviso('No se ha podido importar. Inténtalo otra vez.');
    }
    pintar();
  }

  abrirHoja({
    titulo: `Importar de ${nombre}`,
    antetitulo: `${filas.length} ${filas.length === 1 ? 'título' : 'títulos'} en el archivo`,
    html: '<div class="cpi" data-ref="cpi"></div>',
    alMontar(cuerpo, cerrar) {
      cont = cuerpo.querySelector('[data-ref="cpi"]');
      cont.addEventListener('change', (e) => {
        const c = e.target.closest('[data-cpi-i]');
        if (!c) return;
        encontrados[Number(c.dataset.cpiI)].elegido = c.checked;
        const n = encontrados.filter((x) => !x.ya && x.elegido).length;
        const b = cont.querySelector('[data-cpi="guardar"]');
        b.disabled = !n;
        b.textContent = `Importar ${n} ${n === 1 ? 'título' : 'títulos'}`;
      });
      cont.addEventListener('click', (e) => {
        const b = e.target.closest('[data-cpi]');
        if (!b) return;
        const a = b.dataset.cpi;
        if (a === 'todas' || a === 'ninguna') { for (const x of encontrados) if (!x.ya) x.elegido = a === 'todas'; pintar(); }
        if (a === 'guardar') guardar();
        if (a === 'cerrar') cerrar();
      });
      pintar();
      buscar();
    },
    alCerrar() { if (fase === 'buscando') control.abort(); },
  });
}
