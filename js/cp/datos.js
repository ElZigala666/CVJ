// CP · Críticas de Películas: los datos del portal, aparte de los de CVJ (js/datos.js).
//  - Tablas propias (migración 051): medios (caché de TMDB), cp_valoraciones, cp_reacciones y
//    mis cp_avisos. Las personas (nombre, color, foto, cp_activo) salen de CVJ.
//  - Se cargan enteras (son pocas filas) al entrar en CP y cada minuto mientras se ve; la
//    última copia se guarda en este dispositivo para pintar ya al entrar (sin esqueleto).
//  - Escrituras optimistas: se ve al momento y, si falla, se deshace con un aviso.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { cliente } from '../supabase.js';
import * as cvj from '../datos.js';
import { usuarioActual } from '../sesion.js';
import { cuentaPorDefecto, serieLarga } from './matiz.js';
import { vestir, modo } from './titulos.js';
import { alCambiar } from '../tiempo-real.js';

const CLAVE_CACHE = 'cvj.cp.v1';
const ESPERA = 20000;

const estado = { medios: [], valoraciones: [], reacciones: [], avisos: [], sagas: [], temporadas: [], descartadas: [], recomendaciones: [] };
let indices = construir(estado);
let cargadoPara = null; // usuario de la copia en memoria
let frescos = false;
let fallo = false;
let cargando = null;
const oyentes = new Set();
const parciales = new Map(); // medios vistos en Buscar que aún no están en la tabla

function construir(s) {
  const t = modo();
  const medios = new Map(s.medios.map((m) => [m.id, vestir(m, t)]));
  const porMedio = new Map();
  const porUsuario = new Map();
  for (const v of s.valoraciones) {
    if (!porMedio.has(v.medio_id)) porMedio.set(v.medio_id, []);
    porMedio.get(v.medio_id).push(v);
    if (!porUsuario.has(v.usuario_id)) porUsuario.set(v.usuario_id, []);
    porUsuario.get(v.usuario_id).push(v);
  }
  const reacciones = new Map();
  for (const r of s.reacciones) {
    if (!reacciones.has(r.valoracion_id)) reacciones.set(r.valoracion_id, []);
    reacciones.get(r.valoracion_id).push(r);
  }
  return { medios, porMedio, porUsuario, reacciones };
}

function avisar() {
  indices = construir(estado);
  for (const fn of [...oyentes]) { try { fn(); } catch (e) { console.error(e); } }
}

/** Repintar cuando cambie algo de CP. → función para dejar de escuchar. */
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}
export const repintar = () => avisar();

// ---------------------------------------------------------------------------
// Carga
// ---------------------------------------------------------------------------
function leerCache(uid) {
  try {
    const c = JSON.parse(localStorage.getItem(CLAVE_CACHE) || 'null');
    if (c?.uid !== uid) return false;
    Object.assign(estado, { medios: c.medios ?? [], valoraciones: c.valoraciones ?? [], reacciones: c.reacciones ?? [], avisos: c.avisos ?? [], sagas: c.sagas ?? [], temporadas: c.temporadas ?? [], descartadas: c.descartadas ?? [], recomendaciones: c.recomendaciones ?? [] });
    return true;
  } catch { return false; }
}
function guardarCache() {
  try { localStorage.setItem(CLAVE_CACHE, JSON.stringify({ uid: cargadoPara, ...estado })); } catch { /* sin sitio: da igual */ }
}

async function leer(tabla, q = '') {
  const filas = [];
  for (let desde = 0; ; desde += 1000) {
    const r = await fetch(`${SUPABASE_URL}${tabla}?select=*${q}&offset=${desde}&limit=1000`, {
      headers: { apikey: SUPABASE_KEY }, signal: cvj.senalConLimite(ESPERA),
    });
    if (!r.ok) throw Object.assign(new Error(`${tabla}: ${r.status}`), { estado: r.status });
    const pagina = await r.json();
    filas.push(...pagina);
    if (pagina.length < 1000) return filas;
  }
}

/** Lo que hay en memoria es de esta persona (si no, la copia de este dispositivo). */
function prepararPara(uid) {
  if (cargadoPara === uid) return;
  cargadoPara = uid;
  frescos = false;
  if (!leerCache(uid)) Object.assign(estado, { medios: [], valoraciones: [], reacciones: [], avisos: [], sagas: [], temporadas: [], descartadas: [], recomendaciones: [] });
  indices = construir(estado);
}

/** Pide todo otra vez (al entrar en CP, cada minuto y con "Reintentar"). */
// Fichas que llegan de TMDB durante una carga: la carga (pedida antes) no las pisa con lo viejo.
const llegados = new Map();

// Cada cosa del estado y cómo se pide. Las que no son esenciales, si fallan, se quedan como estaban.
const CARGAS = {
  medios: () => leer('medios', '&order=id'),
  valoraciones: () => leer('cp_valoraciones', '&order=id'),
  reacciones: () => leer('cp_reacciones', '&order=valoracion_id,usuario_id'),
  avisos: (uid) => leer('cp_avisos', `&usuario_id=eq.${uid}&order=actualizado_en.desc`),
  sagas: () => leer('cp_sagas', '&order=id').catch(() => estado.sagas),
  temporadas: () => leer('cp_temporadas', '&order=usuario_id,medio_id,temporada').catch(() => estado.temporadas),
  descartadas: (uid) => leer('cp_descartadas', `&usuario_id=eq.${uid}&order=medio_id`).catch(() => estado.descartadas),
  recomendaciones: () => leer('cp_recomendaciones', '&order=creado_en,id').catch(() => estado.recomendaciones),
};
let escribiendo = 0;
let escrituras = 0;
let pendiente = false; // un refresco que llegó a medias de una escritura: se repite al acabar

/** solo: lista de claves de CARGAS (tiempo real); sin ella, todo. */
export function refrescar(solo = null) {
  const uid = usuarioActual()?.id;
  if (!uid) return Promise.resolve();
  prepararPara(uid);
  if (cargando) return cargando;
  if (escribiendo) { pendiente = true; return Promise.resolve(); } // no pisar lo que se está guardando
  const antesEscritas = escrituras;
  const claves = solo && frescos ? solo : Object.keys(CARGAS);
  llegados.clear();
  cargando = (async () => {
    try {
      const nuevo = Object.fromEntries(await Promise.all(claves.map(async (k) => [k, await CARGAS[k](uid)])));
      // Alguien ha marcado algo que aquí aún no se conoce: también su ficha.
      const citados = [...(nuevo.valoraciones ?? []), ...(nuevo.recomendaciones ?? []), ...(nuevo.avisos ?? [])];
      if (!nuevo.medios && citados.some((x) => x.medio_id && !indices.medios.has(x.medio_id))) nuevo.medios = await CARGAS.medios();
      if (cargadoPara !== uid) return;
      if (escribiendo || escrituras !== antesEscritas) { pendiente = true; return; }
      if (nuevo.medios && llegados.size) nuevo.medios = [...nuevo.medios.filter((m) => !llegados.has(m.id)), ...llegados.values()];
      const antes = JSON.stringify(estado);
      Object.assign(estado, nuevo);
      frescos = true;
      fallo = false;
      if (claves.length === Object.keys(CARGAS).length) atrasado = false;
      if (JSON.stringify(estado) !== antes) { guardarCache(); avisar(); } else avisar();
    } catch (e) {
      console.warn('[cp] Carga:', e?.message || e);
      fallo = true;
      avisar();
    } finally {
      cargando = null;
      if (pendiente && !escribiendo) { pendiente = false; setTimeout(refrescar, 0); }
    }
  })();
  return cargando;
}
/** Lo del servidor AHORA: si ya había una carga en marcha (pedida antes del cambio), otra detrás. */
export async function refrescarYa(solo = null) {
  if (cargando) await cargando;
  return refrescar(solo);
}
const CLAVE_DE = { cp_avisos: 'avisos', cp_recomendaciones: 'recomendaciones', cp_valoraciones: 'valoraciones', cp_reacciones: 'reacciones' };
// Fuera de CP no se pide nada: al entrar.
export let atrasado = false;
alCambiar(Object.keys(CLAVE_DE), (tablas) => {
  if (!cargadoPara) return undefined;
  if (!/^#cp(\/|$)/.test(location.hash)) { atrasado = true; return undefined; }
  return refrescarYa(tablas && [...tablas].map((t) => CLAVE_DE[t]));
});

// Responder un pacto cambia también los avisos de CP.
window.addEventListener('cvj:soyese', () => { if (cargadoPara) refrescar(); });

/** Lo de este dispositivo (si lo hay) sin esperar a la red. */
export function iniciar() {
  const uid = usuarioActual()?.id;
  if (uid) prepararPara(uid);
}

export const estadoCarga = () => (frescos ? 'frescos' : fallo ? 'fallo' : 'cargando');
export const hayDatos = () => estado.valoraciones.length > 0 || frescos;

// ---------------------------------------------------------------------------
// Lectura
// ---------------------------------------------------------------------------
/** Quien tiene CP activado (y sigue en el grupo). */
export const activos = () => (cvj.estado.usuarios ?? []).filter((u) => u.activo !== false && u.cp_activo === true);
export const usuario = (id) => cvj.usuario(id);
export const cpActivo = (id) => cvj.usuario(id)?.cp_activo === true;

export const medio = (id) => indices.medios.get(id) ?? parciales.get(id) ?? null;
export const saga = (id) => estado.sagas.find((x) => x.id === id) ?? null;
export function sagaGuardada(g) {
  if (!g?.id) return;
  estado.sagas = [...estado.sagas.filter((x) => x.id !== g.id), g];
  avisar();
}
export const enTabla = (id) => indices.medios.has(id);
export const valoracionesDe = (medioId) => indices.porMedio.get(medioId) ?? [];
export const valoracionesDeUsuario = (uid) => indices.porUsuario.get(uid) ?? [];
export const miValoracion = (uid, medioId) => valoracionesDe(medioId).find((v) => v.usuario_id === uid) ?? null;
export const valoracion = (id) => estado.valoraciones.find((v) => v.id === id) ?? null;
export const todas = () => estado.valoraciones;
export const reaccionesDe = (valoracionId) => indices.reacciones.get(valoracionId) ?? [];
export const avisos = () => estado.avisos;
export const avisosSinLeer = () => estado.avisos.filter((a) => !a.leida).length;

// Cambió "Títulos en" (Ajustes de CP): todos con el título nuevo.
window.addEventListener('cvj:cp-titulos', () => { for (const m of parciales.values()) vestir(m); avisar(); });

/** Medios de la búsqueda o de la función: se recuerdan para pintar la ficha al momento. */
export function recordarMedio(m) {
  if (!m?.id) return;
  vestir(m);
  if (indices.medios.has(m.id) && !m.parcial) {
    estado.medios = estado.medios.map((x) => (x.id === m.id ? { ...x, ...m } : x));
    indices.medios.set(m.id, { ...indices.medios.get(m.id), ...m });
    return;
  }
  const ya = parciales.get(m.id);
  if (ya && !ya.parcial && m.parcial) return; // no pisar una ficha completa con lo de la búsqueda
  parciales.set(m.id, m);
}
/** Ya guardado en la tabla (la función tmdb lo hace al pedir la ficha). */
export function medioGuardado(m) { mediosGuardados([m]); }
/** Varios a la vez (importar): un solo repintado. */
export function mediosGuardados(lista) {
  const buenos = (lista ?? []).filter((m) => m?.id);
  if (!buenos.length) return;
  const ids = new Set(buenos.map((m) => m.id));
  for (const id of ids) parciales.delete(id);
  if (cargando) for (const m of buenos) llegados.set(m.id, m);
  estado.medios = [...estado.medios.filter((x) => !ids.has(x.id)), ...buenos];
  avisar();
}

// ---------------------------------------------------------------------------
// Escritura
// ---------------------------------------------------------------------------
const comprobar = (r) => { if (r?.error) throw r.error; return r; };

// Marcar tiene que ser instantáneo: se ve al momento y, por detrás, si el medio aún no está en
// la tabla medios (viene de Buscar o de "Ponerse al día"), se guarda primero (js/cp/tmdb.js).
let asegurarMedio = null;
export const alAsegurar = (fn) => { asegurarMedio = fn; };

async function optimista(aplicar, guardar, onError, mensaje) {
  const copia = { valoraciones: estado.valoraciones, reacciones: estado.reacciones, avisos: estado.avisos, temporadas: estado.temporadas, descartadas: estado.descartadas, recomendaciones: estado.recomendaciones };
  escribiendo++;
  escrituras++;
  aplicar(estado);
  avisar();
  try {
    const sb = await cliente();
    await cvj.conLimite(guardar(sb), ESPERA);
    guardarCache();
    return true;
  } catch (e) {
    console.warn('[cp] Escritura fallida:', e?.message || e);
    Object.assign(estado, copia);
    avisar();
    onError?.(mensaje);
    return false;
  } finally {
    escribiendo--;
    if (!escribiendo && pendiente) { pendiente = false; refrescar(); }
  }
}

/** ¿Queda algo en una valoración? (si no, se borra la fila) */
const vacia = (v) => !v.estado && !v.favorita && v.nota == null && !String(v.resena ?? '').trim();

const columnas = ({ id, usuario_id, medio_id, estado: est, favorita, nota, resena, temporada, estado_en, actualizado_en, cuenta_ranking, matiz }) => (
  { id, usuario_id, medio_id, estado: est, favorita, nota, resena, temporada, estado_en, actualizado_en, cuenta_ranking: cuenta_ranking !== false, matiz: matiz ?? null });

// Marcada como vista sin decir cómo: las series largas, "A ratos" (y se avisa con 'cvj:cp-ratos'). Las que
// aún no están en la tabla no traen episodios: se mira al asegurarlas, antes de escribir la fila.
const sinMatiz = new Set();
const avisarRatos = (ids) => setTimeout(() => window.dispatchEvent(new CustomEvent('cvj:cp-ratos', { detail: ids })), 0);
function mirarLargas(filas) {
  const nuevas = [];
  for (const f of filas) {
    if (!sinMatiz.has(f.medio_id) || f.estado !== 'vista' || f.matiz || !serieLarga(medio(f.medio_id))) continue;
    const defecto = f.cuenta_ranking === cuentaPorDefecto(f);
    f.matiz = 'ratos';
    if (defecto) f.cuenta_ranking = cuentaPorDefecto(f);
    nuevas.push(f.medio_id);
    const v = miValoracion(f.usuario_id, f.medio_id);
    if (v && v !== f && v.estado === 'vista') Object.assign(v, { matiz: f.matiz, cuenta_ranking: f.cuenta_ranking });
  }
  if (nuevas.length) { avisar(); avisarRatos(nuevas); }
}

/**
 * Guardar (o crear) mi valoración de una película o serie. cambios: estado, favorita, nota,
 * resena, temporada. Si se queda sin nada, se borra.
 */
export function guardarValoracion(uid, medioId, cambios, onError) {
  const antes = miValoracion(uid, medioId);
  const fila = filaCon(uid, medioId, cambios);
  if (vacia(fila)) return antes ? borrarValoracion(uid, medioId, onError) : Promise.resolve(true);
  if (fila.matiz === 'ratos' && cambios.matiz === undefined && antes?.matiz !== 'ratos') avisarRatos([medioId]);
  return optimista(
    (s) => { s.valoraciones = [...s.valoraciones.filter((v) => v.id !== fila.id), fila]; },
    async (sb) => {
      if (!indices.medios.has(medioId) && asegurarMedio) { await asegurarMedio(medioId); mirarLargas([fila]); }
      comprobar(await sb.from('cp_valoraciones').upsert(columnas(fila), { onConflict: 'usuario_id,medio_id' }));
    },
    onError,
    'No se ha podido guardar. Se ha deshecho el cambio.',
  );
}

/** Mi valoración con unos cambios aplicados. */
function filaCon(uid, medioId, cambios) {
  const ahora = new Date().toISOString();
  const antes = miValoracion(uid, medioId);
  const fila = {
    id: antes?.id ?? crypto.randomUUID(), usuario_id: uid, medio_id: medioId,
    estado: null, favorita: false, nota: null, resena: null, temporada: null, cuenta_ranking: true, matiz: null,
    creado_en: antes?.creado_en ?? ahora, estado_en: antes?.estado_en ?? ahora,
    ...(antes ?? {}), ...cambios, actualizado_en: ahora,
  };
  if (!antes || antes.estado !== fila.estado) fila.estado_en = ahora;
  if (cambios.matiz !== undefined || fila.estado !== 'vista') sinMatiz.delete(medioId);
  else if (antes?.estado !== 'vista') {
    if (serieLarga(medio(medioId))) fila.matiz = 'ratos';
    else if (!indices.medios.has(medioId)) sinMatiz.add(medioId);
  }
  // El matiz ("a ratos", "hace mucho") es solo de lo visto.
  if (fila.estado !== 'vista') fila.matiz = null;
  // Contar en la tier list: si estaba en su valor por defecto, sigue al nuevo (da igual si antes se
  // pone la nota o el matiz); si se eligió otra cosa a mano, se respeta.
  // Quitar solo la nota no la saca.
  const soloQuitaNota = antes?.nota != null && fila.nota == null && fila.estado === antes.estado && fila.matiz === (antes.matiz ?? null);
  if (cambios.cuenta_ranking === undefined && !soloQuitaNota && (!antes || (antes.cuenta_ranking !== false) === cuentaPorDefecto(antes))) fila.cuenta_ranking = cuentaPorDefecto(fila);
  if (fila.resena != null) fila.resena = String(fila.resena).trim().slice(0, 280) || null;
  return fila;
}

/** Guardar unas filas y borrar otras (por su medio) de una vez. */
function escribirLote(uid, filas, borrar, onError) {
  const fuera = new Set([...borrar, ...filas.map((f) => f.medio_id)]);
  const idsBorrar = borrar.map((id) => miValoracion(uid, id)?.id).filter(Boolean);
  return optimista(
    (s) => {
      s.valoraciones = [...s.valoraciones.filter((v) => v.usuario_id !== uid || !fuera.has(v.medio_id)), ...filas];
      s.reacciones = s.reacciones.filter((r) => !idsBorrar.includes(r.valoracion_id));
    },
    async (sb) => {
      const faltan = filas.map((f) => f.medio_id).filter((id) => !indices.medios.has(id));
      if (asegurarMedio) { await Promise.all(faltan.map((id) => asegurarMedio(id))); mirarLargas(filas); }
      if (filas.length) comprobar(await sb.from('cp_valoraciones').upsert(filas.map(columnas), { onConflict: 'usuario_id,medio_id' }));
      // De 60 en 60: los ids van en la URL.
      for (let i = 0; i < idsBorrar.length; i += 60) comprobar(await sb.from('cp_valoraciones').delete().in('id', idsBorrar.slice(i, i + 60)));
    },
    onError,
    'No se ha podido guardar. Se ha deshecho el cambio.',
  );
}

/** Selección múltiple: plan = Map(medio → cambios | null para borrar). → { deshacer }. */
export function guardarEnLote(uid, plan, onError) {
  const antes = new Map([...plan.keys()].map((id) => [id, miValoracion(uid, id)]));
  const filas = [];
  const borrar = [];
  for (const [id, cambios] of plan) {
    const f = cambios && filaCon(uid, id, cambios);
    if (f && !vacia(f)) filas.push(f);
    else borrar.push(id);
  }
  const largas = filas.filter((f) => f.matiz === 'ratos' && plan.get(f.medio_id).matiz === undefined && antes.get(f.medio_id)?.matiz !== 'ratos').map((f) => f.medio_id);
  if (largas.length) avisarRatos(largas);
  const hecho = escribirLote(uid, filas, borrar, onError);
  return {
    deshacer: async () => {
      if (!await hecho) return false;
      return escribirLote(uid, [...antes.values()].filter(Boolean), [...antes].filter(([, v]) => !v).map(([id]) => id), onError);
    },
  };
}

export function borrarValoracion(uid, medioId, onError) {
  const antes = miValoracion(uid, medioId);
  if (!antes) return Promise.resolve(true);
  return optimista(
    (s) => {
      s.valoraciones = s.valoraciones.filter((v) => v.id !== antes.id);
      s.reacciones = s.reacciones.filter((r) => r.valoracion_id !== antes.id);
    },
    async (sb) => { comprobar(await sb.from('cp_valoraciones').delete().eq('id', antes.id)); },
    onError,
    'No se ha podido quitar. Se ha deshecho el cambio.',
  );
}

/** Recomendaciones de películas y series (migración 059): js/cp/recomendaciones.js. */
export const recomendaciones = () => estado.recomendaciones;
/** filas { id, de, para, medio_id, mensaje }. */
export function recomendar(filas, onError) {
  const ahora = new Date().toISOString();
  return optimista(
    (s) => { s.recomendaciones = [...s.recomendaciones, ...filas.map((f) => ({ ...f, respuesta: null, creado_en: ahora }))]; },
    async (sb) => {
      if (!indices.medios.has(filas[0].medio_id) && asegurarMedio) await asegurarMedio(filas[0].medio_id);
      comprobar(await sb.from('cp_recomendaciones').upsert(filas, { onConflict: 'de,para,medio_id', ignoreDuplicates: true }));
    },
    onError,
    'No se ha podido recomendar. Se ha deshecho el cambio.',
  );
}
export function responderRecomendacion(id, respuesta, onError) {
  return optimista(
    (s) => { s.recomendaciones = s.recomendaciones.map((r) => (r.id === id ? { ...r, respuesta } : r)); },
    async (sb) => { comprobar(await sb.from('cp_recomendaciones').update({ respuesta }).eq('id', id)); },
    onError,
    'No se ha podido responder. Se ha deshecho el cambio.',
  );
}

/** "No la he visto" de Ponerse al día: no vuelve a salir (hasta vaciarlas en Ajustes de CP). */
export const descartadas = () => estado.descartadas;
export function descartar(uid, medioId, si, onError) {
  const fila = { usuario_id: uid, medio_id: medioId, creado_en: new Date().toISOString() };
  return optimista(
    (s) => { s.descartadas = [...s.descartadas.filter((d) => d.medio_id !== medioId), ...(si ? [fila] : [])]; },
    async (sb) => {
      if (si) comprobar(await sb.from('cp_descartadas').upsert(fila, { onConflict: 'usuario_id,medio_id' }));
      else comprobar(await sb.from('cp_descartadas').delete().match({ usuario_id: uid, medio_id: medioId }));
    },
    onError,
    'No se ha podido guardar que no la has visto.',
  );
}
export function vaciarDescartadas(uid, onError) {
  return optimista(
    (s) => { s.descartadas = []; },
    async (sb) => { comprobar(await sb.from('cp_descartadas').delete().eq('usuario_id', uid)); },
    onError,
    'No se han podido recuperar las descartadas.',
  );
}

/** Notas por temporada de una serie (de todos). */
export const temporadasDe = (medioId) => estado.temporadas.filter((t) => t.medio_id === medioId);

/** Mi nota de una temporada (o null para quitarla). */
export function guardarTemporada(uid, medioId, temporada, nota, onError) {
  const clave = { usuario_id: uid, medio_id: medioId, temporada };
  const fila = { ...clave, nota, actualizado_en: new Date().toISOString() };
  return optimista(
    (s) => { s.temporadas = [...s.temporadas.filter((t) => !(t.usuario_id === uid && t.medio_id === medioId && t.temporada === temporada)), ...(nota == null ? [] : [fila])]; },
    async (sb) => {
      if (nota == null) comprobar(await sb.from('cp_temporadas').delete().match(clave));
      else comprobar(await sb.from('cp_temporadas').upsert(fila, { onConflict: 'usuario_id,medio_id,temporada' }));
    },
    onError,
    'No se ha podido guardar la nota de la temporada.',
  );
}

/** Mi reacción a una reseña de CP (o null para quitarla). */
export function reaccionar(uid, valoracionId, tipo, onError) {
  const fila = { usuario_id: uid, valoracion_id: valoracionId, tipo, creado_en: new Date().toISOString() };
  return optimista(
    (s) => { s.reacciones = [...s.reacciones.filter((r) => !(r.usuario_id === uid && r.valoracion_id === valoracionId)), ...(tipo ? [fila] : [])]; },
    async (sb) => {
      if (tipo) comprobar(await sb.from('cp_reacciones').upsert(fila, { onConflict: 'usuario_id,valoracion_id' }));
      else comprobar(await sb.from('cp_reacciones').delete().match({ usuario_id: uid, valoracion_id: valoracionId }));
    },
    onError,
    'No se ha podido guardar la reacción.',
  );
}

/** Importar (Letterboxd, IMDb): filas { medio_id, estado, nota, estado_en } ya con su medio en la
 * tabla. Lo que ya estaba marcado no se toca y no avisa a nadie. → cuántas se han guardado. */
export async function importar(uid, filas) {
  const r = await fetch(`${SUPABASE_URL}rpc/cp_importar`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_usuario: uid, p_filas: filas }), signal: cvj.senalConLimite(60000),
  });
  if (!r.ok) throw new Error(`Importar: ${r.status}`);
  return Number(await r.json()) || 0;
}

/** Todos mis avisos de CP leídos (y el agrupado de CVJ, "Novedades en CP"). */
export function marcarAvisos(uid) {
  if (!estado.avisos.some((a) => !a.leida) && !cvj.notificaciones().some((n) => n.tipo === 'cp' && !n.leida && n.usuario_id === uid)) return;
  estado.avisos = estado.avisos.map((a) => ({ ...a, leida: true }));
  guardarCache();
  avisar();
  fetch(`${SUPABASE_URL}rpc/cp_marcar_avisos`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_usuario: uid }), signal: cvj.senalConLimite(ESPERA),
  }).then(() => cvj.refrescar()).catch(() => {});
}

/** Activar o desactivar CP (Ajustes). Al desactivarlo, fuera de la barra del móvil. */
export function activar(uid, si, onError) {
  return cvj.actualizarUsuario(uid, { cp_activo: !!si }, onError, 'No se ha podido guardar. Se ha deshecho el cambio.');
}

/** Orden manual de mi tier list de CP. */
export function guardarOrden(uid, orden, onError) {
  return cvj.actualizarUsuario(uid, { cp_tiers_orden: orden }, onError, 'No se ha podido guardar el orden. Se ha deshecho el cambio.');
}
