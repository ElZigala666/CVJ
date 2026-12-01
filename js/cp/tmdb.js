// Llamadas a la Edge Function "tmdb" (CP) y las imágenes de TMDB al tamaño de cada sitio.
import { SUPABASE_BASE, SUPABASE_KEY } from '../config.js';
import { senalConLimite } from '../datos.js';
import * as datos from './datos.js';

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
  return d;
}

/** Películas y series (las primeras con duración o temporadas). */
export async function buscar(texto, signal) {
  const d = await llamar({ accion: 'buscar', texto }, signal);
  const lista = Array.isArray(d?.resultados) ? d.resultados : [];
  for (const m of lista) datos.recordarMedio(m);
  return lista;
}

/** La ficha completa (y queda guardada en la tabla medios). */
export async function ficha(id, signal) {
  const d = await llamar({ accion: 'ficha', id }, signal);
  if (d?.medio) datos.medioGuardado(d.medio);
  return d?.medio ?? null;
}

/** Que esté en la tabla medios antes de valorarlo (las valoraciones apuntan a ella). */
export async function asegurar(id) {
  if (datos.enTabla(id)) return datos.medio(id);
  return ficha(id);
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
