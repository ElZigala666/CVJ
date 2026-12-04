// Llamadas a la Edge Function "tmdb" (CP) y las imágenes de TMDB al tamaño de cada sitio.
import { SUPABASE_BASE, SUPABASE_KEY } from '../config.js';
import { senalConLimite } from '../datos.js';
import * as datos from './datos.js';
import { vestir } from './titulos.js';

const URL_FUNCION = `${SUPABASE_BASE}/functions/v1/tmdb`;

async function llamar(cuerpo, signal) {
  const r = await fetch(URL_FUNCION, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
    body: JSON.stringify(cuerpo),
    signal: senalConLimite(25000, signal),
  });
  let d = null;
  try { d = await r.json(); } catch { /* sin JSON */ }
  if (!r.ok) throw Object.assign(new Error(d?.error || `Error ${r.status}`), { estado: r.status });
  // Cada película o serie, con el título que haya elegido (js/cp/titulos.js).
  for (const m of [d?.medio, ...(d?.resultados ?? []), ...(d?.medios ?? []), ...(d?.saga?.partes ?? [])]) vestir(m);
  return d;
}

/** Películas y series (las primeras con duración o temporadas). */
export async function buscar(texto, signal, pagina = 1) {
  const d = await llamar({ accion: 'buscar', texto, pagina }, signal);
  const lista = Array.isArray(d?.resultados) ? d.resultados : [];
  for (const m of lista) datos.recordarMedio(m);
  return { lista, paginas: d?.paginas ?? 1 };
}

/** La ficha completa (y queda guardada en la tabla medios). */
export async function ficha(id, signal) {
  const d = await llamar({ accion: 'ficha', id }, signal);
  if (d?.medio) datos.medioGuardado(d.medio);
  return d?.medio ?? null;
}

/** Que esté en la tabla medios antes de valorarlo (las valoraciones apuntan a ella). */
const pidiendo = new Map();
export async function asegurar(id) {
  if (datos.enTabla(id)) return datos.medio(id);
  if (!pidiendo.has(id)) pidiendo.set(id, ficha(id).finally(() => pidiendo.delete(id)));
  return pidiendo.get(id);
}
datos.alAsegurar(asegurar);

/** "Ponerse al día": populares o mejor valoradas (tipo, orden, pagina, decada, genero). */
export async function descubrir(op, signal) {
  const d = await llamar({ accion: 'descubrir', ...op }, signal);
  for (const m of d?.resultados ?? []) datos.recordarMedio(m);
  return { resultados: d?.resultados ?? [], paginas: d?.paginas ?? 1 };
}

/** Una fila de "Descubrir" (js/cp/descubrir.js): { fila, pagina, id?, tipo?, genero? }. */
export async function fila(op) {
  const d = await llamar({ accion: 'fila', ...op });
  return { resultados: d?.resultados ?? [], paginas: d?.paginas ?? 1 };
}

/** Recomendaciones de TMDB a partir de varios títulos (cada una lleva "por" = de cuál sale). */
export async function recomendar(ids, pagina = 1) {
  const d = await llamar({ accion: 'recomendar', ids, pagina });
  for (const m of d?.resultados ?? []) datos.recordarMedio(m);
  return d?.resultados ?? [];
}

/** Una saga (colección oficial de TMDB): { id, nombre, partes } en orden de estreno. */
export async function saga(id) {
  const d = await llamar({ accion: 'saga', id });
  if (d?.saga) datos.sagaGuardada(d.saga);
  return d?.saga ?? null;
}

let generosPromesa = null;
/** Géneros de TMDB en español: { pelicula: [{id, nombre}], serie: [...] } (una vez). */
export const generos = () => (generosPromesa ??= llamar({ accion: 'generos' }).catch((e) => { generosPromesa = null; throw e; }));

/** Importar: emparejar filas { imdb?, titulo?, anio?, tipo? } (de 60 en 60) → [medio | null]. */
export async function emparejar(filas, signal) {
  const d = await llamar({ accion: 'emparejar', filas }, signal);
  return d?.resultados ?? [];
}

/** Importar: guardar en la tabla medios (de 60 en 60). → ids guardados. */
export async function guardarMedios(ids, signal) {
  const d = await llamar({ accion: 'guardar_medios', ids }, signal);
  datos.mediosGuardados(d?.medios ?? []);
  return d?.guardados ?? [];
}

// Tamaños de image.tmdb.org: pósters w92…w780, fondos w300…w1280.
const POSTERS = [92, 154, 185, 342, 500, 780];
const FONDOS = [300, 780, 1280];
const dpr = () => Math.min(2, window.devicePixelRatio || 1);
const elegir = (lista, px) => lista.find((w) => w >= px * dpr()) ?? lista[lista.length - 1];

/** URL del póster para un hueco de `ancho` px (CSS). */
export const urlPoster = (ruta, ancho = 120) => (ruta ? `https://image.tmdb.org/t/p/w${elegir(POSTERS, ancho)}${ruta}` : null);
/** URL del fondo (horizontal) para un hueco de `ancho` px (CSS). */
export const urlFondo = (ruta, ancho = 780) => (ruta ? `https://image.tmdb.org/t/p/w${elegir(FONDOS, ancho)}${ruta}` : null);
