// Datos del grupo en memoria.
// Al arrancar se pinta al instante desde la caché (IndexedDB) y se refresca en segundo plano.
// Todas las métricas se calculan en el cliente (son pocos datos).
import { cliente } from './supabase.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { alCambiar } from './tiempo-real.js';
import { mediaGrupo, recomendacionGrupo, repartoLetras, desviacionTipica, redondear } from './notas.js';

const CLAVE = 'cvj.datos.v1';
const LIMITE_ACTIVIDAD = 60;
const VENTANA_ACTIVIDAD_MS = 10 * 60 * 1000; // agrupar cambios del mismo juego en 10 min

const vacio = () => ({ usuarios: [], valoraciones: [], juegos: [], actividad: [], biblioteca: [], psnIgdb: [], alias: [], rechazadas: [], sugRechazadas: [], servicios: [], cuentas: [], horasExtra: [], avisos: [], coleccionesG: [], coleccionesJuegos: [], valColecciones: [], sagas: [], sagasJuegos: [], columnas: [], entradas: [], lecturas: [], horasAjustes: [], horasEstimadas: [], celebracionesVistas: [], reacciones: [], comentarios: [], insignias: [], insigniasGrupo: [], vidas: [], reanimaciones: [], velas: [], propuestas: [], propuestasVotos: [], cargadoEn: null });

// Versión de los datos: sube cada vez que cambian (refresco, escritura o reversión).
// metricas.js la usa para memoizar los cálculos.
let version = 0;
export const versionDatos = () => version;

export const estado = vacio();
let indices = construirIndices(estado);
const oyentes = new Set();
const parciales = new Map(); // juegos vistos en Buscar que aún no están en la tabla
let refrescando = null;
let escriturasEnCurso = 0;
let refrescoAplazado = false;

// ---------------------------------------------------------------------------
// Carga
//
//  - TODAS las filas: la API de Supabase devuelve como mucho 1000 por petición, así que
//    cada tabla se pide por páginas (con orden fijo) hasta que se acaba.
//  - Solo lo que cambia: una petición pequeña ("huellas", una por tabla) dice qué tablas
//    son distintas de las que ya hay aquí, y solo esas se vuelven a pedir.
//  - Sin columnas que no se pintan (el resumen de los juegos).
//  - Leer va con fetch directo a la API: no espera a que llegue la librería de Supabase
//    (que solo hace falta para escribir).
//  - La caché va en IndexedDB (localStorage se queda sin sitio a los 5 MB y entonces no
//    se guardaba nada, sin avisar).
// ---------------------------------------------------------------------------
const firma = (s) => JSON.stringify([s.usuarios, s.valoraciones, s.juegos, s.actividad, s.biblioteca, s.psnIgdb, s.alias, s.rechazadas, s.sugRechazadas, s.servicios, s.cuentas, s.horasExtra, s.avisos, s.coleccionesG, s.coleccionesJuegos, s.valColecciones, s.sagas, s.sagasJuegos, s.columnas, s.entradas, s.lecturas, s.horasAjustes, s.horasEstimadas, s.celebracionesVistas, s.reacciones, s.comentarios, s.insignias, s.insigniasGrupo, s.vidas, s.reanimaciones, s.velas, s.propuestas, s.propuestasVotos]);
const COLUMNAS_USUARIO = 'id, nombre, inicial, color, acento, creado_en';
const COLUMNAS_ENTRADA = 'id, columna_id, usuario_id, juego_id, coleccion_id, saga_id, titulo, subtitulo, palabras, estado, publicada_en, creado_en, actualizado_en, replica_de, portada, banda_sonora';
const PAGINA = 1000;
const SIN_USUARIO = '00000000-0000-0000-0000-000000000000';
const COLUMNAS_JUEGO = 'igdb_id, nombre, slug, cover_id, anio, plataformas, desarrolladora, generos, actualizado_en, color_dominante, es_online, es_online_manual, relaciones, ttb_historia, ttb_extras, ttb_completo, mostrar_como, arte_id, temas, modos, perspectivas, desarrolladoras, franquicia';

/**
 * Las tablas que se cargan: k = dónde va en estado, t = tabla, orden = columnas para
 * paginar sin saltarse filas, sel/alt = columnas (alt si la base aún no tiene alguna),
 * esencial = sin ella no se puede pintar nada, q = filtros.
 */
const TABLAS = [
  // v5: con barra (migración 048), preferencias (049), tiers_orden (050) y CP (051, 053): la caché de antes se pide una vez.
  // v6: con se_orden (076); v7: exento_sincronizar (077).
  { k: 'usuarios', t: 'usuarios', orden: ['creado_en', 'id'], esencial: true, v: '7',
    sel: `${COLUMNAS_USUARIO}, foto_url, es_admin, umbral_probados, xbox_incluir_pc, activo, plataformas_ocultas, estimar_horas, apariencia, perfil_datos, social_visto_en, insignias_visto_en, exorcizado, propuesta_id, barra, preferencias, tiers_orden, cp_activo, cp_tiers_orden, cp_preferencias, se_orden, exento_sincronizar`,
    alt: `${COLUMNAS_USUARIO}, foto_url, es_admin, umbral_probados, xbox_incluir_pc, activo, plataformas_ocultas, estimar_horas, apariencia, perfil_datos, social_visto_en, insignias_visto_en, exorcizado` },
  { k: 'valoraciones', t: 'valoraciones', orden: ['id'], esencial: true },
  // v: con arte_id (cabecera del perfil): la caché de antes se vuelve a pedir una vez.
  // v3: con la clasificación (temas, modos, perspectivas...; migración 045).
  { k: 'juegos', t: 'juegos', orden: ['igdb_id'], esencial: true, sel: COLUMNAS_JUEGO, alt: '*', v: '3' },
  { k: 'actividad', t: 'actividad', esencial: true, q: () => `order=creado_en.desc&limit=${LIMITE_ACTIVIDAD}`, unaPagina: true },
  { k: 'biblioteca', t: 'biblioteca', orden: ['id'] },
  { k: 'psnIgdb', t: 'psn_igdb', orden: ['psn_title_id'] },
  { k: 'alias', t: 'juegos_alias', orden: ['alias_id'] },
  { k: 'rechazadas', t: 'fusiones_rechazadas' },
  { k: 'sugRechazadas', t: 'sagas_usuario' },
  { k: 'servicios', t: 'estado_servicios' },
  { k: 'cuentas', t: 'cuentas_plataforma', orden: ['creado_en', 'id'] },
  { k: 'horasExtra', t: 'horas_extra', orden: ['usuario_id', 'juego_id'] },
  { k: 'avisos', t: 'avisos', q: () => 'leido=eq.false' },
  { k: 'coleccionesG', t: 'colecciones', orden: ['id'] },
  { k: 'coleccionesJuegos', t: 'colecciones_juegos', orden: ['juego_id'] },
  { k: 'valColecciones', t: 'valoraciones_coleccion', orden: ['id'] },
  { k: 'sagas', t: 'sagas', orden: ['id'] },
  { k: 'sagasJuegos', t: 'sagas_juegos', orden: ['saga_id', 'juego_id'] },
  { k: 'columnas', t: 'columnas' },
  // Entradas de las columnas: sin el texto (puede ser larguísimo; se pide al leer).
  // Las publicadas de todos y los borradores propios.
  { k: 'entradas', t: 'entradas', sel: COLUMNAS_ENTRADA, deUsuario: true, q: (uid) => `or=(estado.eq.publicada,usuario_id.eq.${uid})` },
  // Lecturas de todo el grupo ("Leído por"). v: antes solo se pedían las propias; con la
  // versión, la caché de antes se vuelve a pedir entera aunque la tabla no haya cambiado.
  { k: 'lecturas', t: 'lecturas', orden: ['entrada_id', 'usuario_id'], v: '2' },
  // Reacciones y respuestas a reseñas y entradas (migración 031).
  { k: 'reacciones', t: 'reacciones', orden: ['objetivo_id', 'usuario_id'] },
  { k: 'comentarios', t: 'comentarios', orden: ['creado_en', 'id'] },
  // Insignias (migración 032): lo que ya se ha calculado y guardado (js/insignias.js).
  { k: 'insignias', t: 'insignias', orden: ['usuario_id', 'insignia'] },
  { k: 'insigniasGrupo', t: 'insignias_grupo', orden: ['insignia'] },
  // El cementerio (migración 036): vidas y muertes, intentos de reanimación y velas.
  { k: 'vidas', t: 'vidas', orden: ['fecha', 'id'] },
  { k: 'reanimaciones', t: 'reanimaciones', orden: ['empieza_en', 'id'] },
  { k: 'velas', t: 'velas', orden: ['difunto_id', 'usuario_id'] },
  // Propuestas de nuevos miembros (migración 037) y sus votos.
  { k: 'propuestas', t: 'propuestas', orden: ['creado_en', 'id'] },
  { k: 'propuestasVotos', t: 'propuestas_votos', orden: ['propuesta_id', 'usuario_id'] },
  // Encuestas de las entradas de columnas (migración 047): un voto por persona y entrada.
  { k: 'encuestasVotos', t: 'encuestas_votos', orden: ['entrada_id', 'usuario_id'] },
  // Recomendaciones de juegos entre amigos (migración 059): js/recomendaciones.js.
  { k: 'recomendaciones', t: 'recomendaciones', orden: ['creado_en', 'id'] },
  // Apelaciones de los expulsados (migración 038): lo público; el texto, solo el admin.
  { k: 'apelaciones', t: 'apelaciones', orden: ['creado_en', 'id'] },
  // Eventos destacados (migración 039): galas, sus categorías, nominados y lo que elige cada uno.
  { k: 'eventos', t: 'eventos', orden: ['inicio', 'id'] },
  { k: 'eventosCategorias', t: 'eventos_categorias', orden: ['evento_id', 'orden', 'id'] },
  { k: 'eventosNominados', t: 'eventos_nominados', orden: ['categoria_id', 'orden', 'id'] },
  { k: 'eventosElecciones', t: 'eventos_elecciones', orden: ['categoria_id', 'usuario_id', 'tipo'] },
  { k: 'eventosVotado', t: 'eventos_votado', orden: ['evento_id', 'usuario_id'] },
  // Mis notificaciones (migración 040): se generan en el servidor; aquí, leerlas y marcarlas.
  { k: 'notificaciones', t: 'notificaciones', deUsuario: true, q: (uid) => `usuario_id=eq.${uid}`, orden: ['actualizado_en.desc', 'id'] },
  { k: 'horasAjustes', t: 'horas_ajustes', orden: ['usuario_id', 'juego_id'] },
  { k: 'horasEstimadas', t: 'horas_estimadas', orden: ['usuario_id', 'juego_id'] },
  // Celebraciones de "completado" que ya he visto (solo las mías).
  { k: 'celebracionesVistas', t: 'celebraciones_vistas', deUsuario: true, q: (uid) => `usuario_id=eq.${uid}` },
];

/** Petición de lectura a la API de Supabase (PostgREST). Lanza si no va bien. */
/**
 * Nada se queda esperando para siempre: una promesa que no llega en `ms` falla con
 * name 'Tiempo' (y quien la pinta enseña su error con "Reintentar").
 */
export const ESPERA_MAX = 15000;
export function conLimite(promesa, ms = ESPERA_MAX) {
  let reloj;
  return Promise.race([
    promesa,
    new Promise((_, no) => { reloj = setTimeout(() => no(Object.assign(new Error('Tarda demasiado'), { name: 'Tiempo' })), ms); }),
  ]).finally(() => clearTimeout(reloj));
}
/** Una señal que se corta sola a los `ms` (y, si se da, también con la de fuera). */
export function senalConLimite(ms = ESPERA_MAX, fuera) {
  const c = new AbortController();
  const reloj = setTimeout(() => c.abort(), ms);
  fuera?.addEventListener('abort', () => c.abort(), { once: true });
  c.signal.addEventListener('abort', () => clearTimeout(reloj), { once: true });
  return c.signal;
}

async function api(ruta, cuerpo) {
  const r = await fetch(SUPABASE_URL + ruta, {
    method: cuerpo ? 'POST' : 'GET',
    headers: { apikey: SUPABASE_KEY, ...(cuerpo ? { 'Content-Type': 'application/json' } : {}) },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: senalConLimite(25000),
  });
  if (!r.ok) throw Object.assign(new Error(`${ruta.split('?')[0]}: ${r.status}`), { estado: r.status });
  if (r.status === 204) return null; // funciones que no devuelven nada
  const texto = await r.text();
  return texto ? JSON.parse(texto) : null;
}

/** Todas las filas de una tabla, por páginas. Lanza si falla. */
async function leerTabla(def, uid, sel = def.sel ?? '*') {
  const filas = [];
  const fijo = [`select=${encodeURIComponent(sel.replace(/\s+/g, ''))}`, def.q?.(uid), (def.orden ?? []).length ? `order=${def.orden.join(',')}` : null].filter(Boolean).join('&');
  for (let desde = 0; ; desde += PAGINA) {
    let pagina;
    try {
      pagina = await api(`${def.t}?${fijo}${def.unaPagina ? '' : `&offset=${desde}&limit=${PAGINA}`}`);
    } catch (e) {
      // Falta alguna columna (migración sin aplicar): con las de siempre.
      if (e.estado === 400 && def.alt && sel !== def.alt) return leerTabla(def, uid, def.alt);
      throw e;
    }
    filas.push(...pagina);
    if (def.unaPagina || pagina.length < PAGINA) return filas;
  }
}

// Huellas de las tablas tal como están aquí (las del servidor cuando se pidieron).
let huellas = {};
let huellasDe = null; // de qué usuario son los datos filtrados (entradas, lecturas)

// --- Caché en IndexedDB ------------------------------------------------------
const hayIdb = typeof indexedDB !== 'undefined';
function abrirBd() {
  return new Promise((res, rej) => {
    const p = indexedDB.open('cvj', 1);
    p.onupgradeneeded = () => p.result.createObjectStore('cache');
    p.onsuccess = () => res(p.result);
    p.onerror = () => rej(p.error);
  });
}
async function leerCache() {
  if (!hayIdb) return;
  try {
    const bd = await abrirBd();
    const texto = await new Promise((res, rej) => {
      const p = bd.transaction('cache').objectStore('cache').get('datos');
      p.onsuccess = () => res(p.result);
      p.onerror = () => rej(p.error);
    });
    bd.close();
    // Va como texto: leer una cadena y pasarla por JSON.parse es mucho más rápido que
    // dejar que IndexedDB reconstruya miles de objetos.
    const c = typeof texto === 'string' ? JSON.parse(texto) : null;
    // Solo si aún no ha llegado nada del servidor (la caché nunca pisa datos más nuevos).
    if (c?.estado && Array.isArray(c.estado.usuarios) && !frescos) {
      Object.assign(estado, vacio(), c.estado);
      huellas = c.huellas ?? {};
      huellasDe = c.huellasDe ?? null;
      indices = construirIndices(estado);
    }
  } catch { /* caché rota o sin IndexedDB: se arranca sin ella */ }
}
let guardando = null;
function guardarCache() {
  if (!hayIdb || guardando) return;
  // Agrupa las escrituras seguidas en una (y fuera del camino del pintado).
  guardando = setTimeout(async () => {
    guardando = null;
    try {
      const bd = await abrirBd();
      const tx = bd.transaction('cache', 'readwrite');
      tx.objectStore('cache').put(JSON.stringify({ estado, huellas, huellasDe }), 'datos');
      tx.oncomplete = tx.onabort = () => bd.close();
    } catch (e) { console.warn('[datos] No se ha podido guardar la caché:', e?.message || e); }
  }, 250);
}
// La caché antigua (localStorage) ya no se usa: se libera su sitio.
try { localStorage.removeItem(CLAVE); } catch { /* nada */ }

// La caché se empieza a leer al cargar el módulo, mientras llega el resto de la app.
const cacheLeida = Promise.race([leerCache(), new Promise((r) => setTimeout(r, 600))]);
/** Se resuelve cuando la caché está en memoria (o no hay): entonces ya se puede pintar. */
export const alArrancar = () => cacheLeida;

/** Pinta desde la caché y lanza el refresco en segundo plano. */
export function iniciar() {
  vigilarCarga();
  cacheLeida.then(() => { avisar(); refrescar(); });
}

// ¿Ya hay datos del servidor en esta sesión? (lo que escribe solo no debe fiarse de la caché)
let frescos = false;
const alEstarFrescos = new Set();
export const datosFrescos = () => frescos;
/**
 * La primera carga de esta sesión: 'frescos' | 'cargando' | 'fallo' (falló o tarda más de 15 s
 * sin nada del servidor). Lo que espera a los datos (un evento, una colección que aún no está)
 * enseña con 'fallo' su error y "Reintentar" (ui.esperaDatos), nunca "Cargando…" para siempre.
 */
let falloCarga = false;
export const estadoCarga = () => (frescos ? 'frescos' : falloCarga ? 'fallo' : 'cargando');
/** Reintentar la carga (el botón de los errores): vuelve a "cargando" y pide otra vez. */
export function reintentarCarga() {
  falloCarga = false;
  avisar();
  vigilarCarga();
  return refrescar();
}
function vigilarCarga() {
  setTimeout(() => { if (!frescos && !falloCarga) { falloCarga = true; avisar(); } }, ESPERA_MAX);
}
/** fn se llama cada vez que termina un refresco con el servidor (haya cambios o no). */
export function cuandoFrescos(fn) { alEstarFrescos.add(fn); }

/** Trae de Supabase lo que haya cambiado. Si nada ha cambiado, no repinta. */
export function refrescar() {
  if (escriturasEnCurso) {
    // No pisar un cambio optimista con datos del servidor que aún no lo tienen.
    refrescoAplazado = true;
    return Promise.resolve();
  }
  if (refrescando) return refrescando;
  refrescando = (async () => {
    const uid = usuarioDeSesion() ?? SIN_USUARIO;
    // Una petición pequeña: la huella de cada tabla. Sin ella (migración 028 sin aplicar
    // o fallo), se pide todo como antes.
    let nuevas = null;
    try {
      const r = await api('rpc/huellas', {});
      if (r && typeof r === 'object' && !Array.isArray(r)) nuevas = r;
    } catch { /* se pide todo */ }
    const huellaDe = (def) => (nuevas?.[def.t] ? nuevas[def.t] + (def.v ?? '') : null);
    const cambiada = (def) => !nuevas || !nuevas[def.t] || huellaDe(def) !== huellas[def.t]
      || (def.deUsuario && huellasDe !== uid) || !estado.cargadoEn;
    const pedir = TABLAS.filter(cambiada);
    const resultados = await Promise.all(pedir.map((def) => leerTabla(def, uid).then(
      (filas) => ({ def, filas }),
      (e) => { if (def.esencial) throw e; return { def, filas: null }; }, // un extra que falla: se sigue con lo de antes
    )));
    if (escriturasEnCurso) { refrescoAplazado = true; return; }
    const nuevo = {};
    for (const { def, filas } of resultados) {
      if (!filas) continue;
      // Las tablas sin huella se piden siempre: si llegan igual, no se repinta nada.
      if (nuevas && !nuevas[def.t] && JSON.stringify(filas) === JSON.stringify(estado[def.k])) continue;
      nuevo[def.k] = filas;
      if (nuevas?.[def.t]) huellas[def.t] = huellaDe(def); else delete huellas[def.t];
    }
    huellasDe = uid;
    // Con huellas, lo pedido es lo que ha cambiado; sin ellas, se compara el contenido.
    const cambia = nuevas ? Object.keys(nuevo).length > 0 : firma({ ...estado, ...nuevo }) !== firma(estado);
    Object.assign(estado, nuevo, { cargadoEn: new Date().toISOString() });
    if (cambia) {
      guardarCache();
      indices = construirIndices(estado);
      avisar();
    }
    const eraFallo = falloCarga;
    frescos = true;
    falloCarga = false;
    if (eraFallo && !cambia) avisar();
    for (const fn of alEstarFrescos) { try { fn(); } catch (e) { console.error(e); } }
    // Decisiones que no se pudieron guardar antes: ahora que hay conexión.
    if (leerPendientes().length) reintentarPendientes();
  })()
    .catch((e) => {
      console.warn('[datos] No se ha podido refrescar:', e.message || e);
      if (!frescos && !falloCarga) { falloCarga = true; avisar(); }
    })
    .finally(() => {
      refrescando = null;
    });
  return refrescando;
}

/** Lo del servidor AHORA: si ya había un refresco en marcha (pedido antes del cambio), otro detrás. */
export async function refrescarYa() {
  if (refrescando) await refrescando;
  return refrescar();
}
alCambiar(['notificaciones', 'recomendaciones', 'propuestas', 'propuestas_votos', 'reanimaciones', 'apelaciones', 'eventos'], () => { if (estado.cargadoEn) return refrescarYa(); });

/** Usuario con sesión (de localStorage, sin importar sesion.js para no crear un ciclo). */
function usuarioDeSesion() {
  try { return JSON.parse(localStorage.getItem('cvj.sesion') || 'null')?.usuario?.id ?? null; } catch { return null; }
}

export function borrarCache() {
  try { localStorage.removeItem(CLAVE); } catch { /* nada */ }
  Object.assign(estado, vacio());
  huellas = {};
  huellasDe = null;
  frescos = false;
  parciales.clear();
  indices = construirIndices(estado);
  if (hayIdb) abrirBd().then((bd) => { const tx = bd.transaction('cache', 'readwrite'); tx.objectStore('cache').delete('datos'); tx.oncomplete = () => bd.close(); }).catch(() => {});
}

// ---------------------------------------------------------------------------
// Suscripción a cambios
// ---------------------------------------------------------------------------
export function suscribir(fn) {
  oyentes.add(fn);
  return () => oyentes.delete(fn);
}

/**
 * Repintar lo que escucha (sin cambiar los datos ni la versión): para lo que vive fuera de
 * ellos, como la posición de lectura o la marca de leída de las listas de entradas.
 */
export function repintar() { avisar(); }

function avisar() {
  for (const fn of oyentes) {
    try { fn(estado); } catch (e) { console.error(e); }
  }
  avisarSocial();
}

// ---------------------------------------------------------------------------
// Actividad de un año de alguien (el mapa de calor de sus estadísticas): se pide al verla
// (la actividad que se carga al arrancar son solo las últimas filas del grupo) y se guarda
// mientras la app está abierta. → { estado: 'cargando' | 'listo' | 'error', filas }: las filas
// son SIEMPRE las que haya (mientras llega o si falla, las de la actividad ya cargada), juntas
// con lo que se haya escrito después, para pintar ya. Nunca se queda cargando: a los 12 s, error.
// ---------------------------------------------------------------------------
const actividadesAnuales = new Map();
const ESPERA_ANUAL = 12000;
export function actividadAnual(uid) {
  let x = actividadesAnuales.get(uid);
  if (!x) x = pedirActividadAnual(uid);
  const vistas = new Set();
  const filas = [];
  for (const a of [...(x.filas ?? []), ...estado.actividad.filter((a) => a.usuario_id === uid)]) {
    if (vistas.has(a.id)) continue;
    vistas.add(a.id);
    filas.push(a);
  }
  return { estado: x.estado, filas };
}
/** Volver a pedirla (el botón Reintentar). */
export function reintentarActividadAnual(uid) {
  pedirActividadAnual(uid);
  avisar();
}
function pedirActividadAnual(uid) {
  const desde = new Date(Date.now() - 371 * 86400000).toISOString();
  const pedido = { estado: 'cargando', filas: null };
  actividadesAnuales.set(uid, pedido);
  const corte = new AbortController();
  const reloj = setTimeout(() => corte.abort(), ESPERA_ANUAL);
  (async () => {
    const filas = [];
    for (let desdeFila = 0; desdeFila < 20000; desdeFila += PAGINA) {
      const r = await fetch(`${SUPABASE_URL}actividad?select=id,usuario_id,tipo,juego_id,coleccion_id,creado_en&usuario_id=eq.${encodeURIComponent(uid)}&creado_en=gte.${encodeURIComponent(desde)}&order=creado_en.asc,id.asc&offset=${desdeFila}&limit=${PAGINA}`,
        { headers: { apikey: SUPABASE_KEY }, signal: corte.signal });
      if (!r.ok) throw new Error(`actividad: ${r.status}`);
      const trozo = await r.json();
      filas.push(...trozo);
      if (trozo.length < PAGINA) break;
    }
    pedido.filas = filas;
    pedido.estado = 'listo';
  })().catch((e) => {
    console.warn('[actividad anual]', e.name === 'AbortError' ? 'tarda demasiado' : e.message);
    pedido.estado = 'error';
  }).finally(() => {
    clearTimeout(reloj);
    if (actividadesAnuales.get(uid) !== pedido) return;
    version++;
    avisar();
  });
  return pedido;
}

// Reacciones, respuestas y lecturas: lo que se escribe desde aquí solo avisa a quien lo
// pinta (js/social.js cambia las tiras en su sitio), sin repintar la pantalla entera.
const oyentesSocial = new Set();
export function suscribirSocial(fn) {
  oyentesSocial.add(fn);
  return () => oyentesSocial.delete(fn);
}
function avisarSocial() {
  for (const fn of oyentesSocial) {
    try { fn(estado); } catch (e) { console.error(e); }
  }
}

// ---------------------------------------------------------------------------
// Índices y consultas
// ---------------------------------------------------------------------------
function construirIndices(s) {
  version++;
  const usuarios = new Map(s.usuarios.map((u) => [u.id, u]));
  const juegos = new Map(s.juegos.map((j) => [Number(j.igdb_id), j]));
  // Versiones fusionadas: alias → principal (siguiendo cadenas, sin bucles).
  const aliasA = new Map((s.alias ?? []).map((x) => [Number(x.alias_id), Number(x.principal_id)]));
  const canon = (id) => {
    let x = Number(id);
    for (let i = 0; i < 6 && aliasA.has(x); i++) x = aliasA.get(x);
    return x;
  };
  // Juego con versiones: el admin puede elegir que se enseñe con la portada y el nombre de
  // una de ellas (juegos.mostrar_como). Solo cambia cómo se ve; todo lo demás sigue igual.
  for (const j of s.juegos) {
    if (j.mostrar_como == null) continue;
    const v = juegos.get(Number(j.mostrar_como));
    if (v && Number(v.igdb_id) !== Number(j.igdb_id) && canon(v.igdb_id) === Number(j.igdb_id)) {
      juegos.set(Number(j.igdb_id), { ...j, nombre: v.nombre, cover_id: v.cover_id ?? j.cover_id, color_dominante: v.color_dominante ?? null });
    }
  }
  // Valoraciones "efectivas": con el juego principal y una sola por usuario y juego
  // (si alguien tiene las dos versiones sin fusionar, cuenta la más reciente).
  const efectivas = new Map();
  for (const v of s.valoraciones) {
    const id = canon(v.juego_id);
    const e = id === Number(v.juego_id) ? v : { ...v, juego_id: id, juego_origen: Number(v.juego_id) };
    const k = `${v.usuario_id}:${id}`;
    const prev = efectivas.get(k);
    if (!prev || new Date(e.actualizado_en || 0) > new Date(prev.actualizado_en || 0)) efectivas.set(k, e);
  }
  const vals = [...efectivas.values()];
  const porJuego = new Map();
  for (const v of vals) {
    const id = Number(v.juego_id);
    if (!porJuego.has(id)) porJuego.set(id, []);
    porJuego.get(id).push(v);
  }
  // PSN: emparejamientos compartidos y biblioteca por usuario y por juego.
  const psnIgdb = new Map((s.psnIgdb ?? []).map((x) => [x.psn_title_id, x]));
  const bibUsuario = new Map();
  const bibJuego = new Map();
  for (const b of s.biblioteca ?? []) {
    if (!bibUsuario.has(b.usuario_id)) bibUsuario.set(b.usuario_id, []);
    bibUsuario.get(b.usuario_id).push(b);
    const jid = idDeFila(b, psnIgdb, canon);
    if (jid == null) continue;
    if (!bibJuego.has(jid)) bibJuego.set(jid, []);
    bibJuego.get(jid).push(b);
  }
  // Horas extra a mano por usuario y juego principal (las de versiones fusionadas se suman).
  const extraHoras = new Map();
  for (const h of s.horasExtra ?? []) {
    const k = `${h.usuario_id}:${canon(h.juego_id)}`;
    extraHoras.set(k, (extraHoras.get(k) ?? 0) + Number(h.horas ?? 0));
  }
  // Colecciones del grupo: juego (principal) → coleccion y coleccion → juegos en orden.
  const colecciones = new Map((s.coleccionesG ?? []).map((x) => [x.id, x]));
  const coleccionDeJuego = new Map();
  const juegosDeColeccion = new Map();
  for (const x of [...(s.coleccionesJuegos ?? [])].sort((a, b) => a.orden - b.orden)) {
    if (!colecciones.has(x.coleccion_id)) continue;
    const id = canon(x.juego_id);
    if (coleccionDeJuego.has(id)) continue;
    coleccionDeJuego.set(id, x.coleccion_id);
    if (!juegosDeColeccion.has(x.coleccion_id)) juegosDeColeccion.set(x.coleccion_id, []);
    juegosDeColeccion.get(x.coleccion_id).push(id);
  }
  const valsColeccion = new Map();
  for (const v of s.valColecciones ?? []) {
    if (!colecciones.has(v.coleccion_id)) continue;
    if (!valsColeccion.has(v.coleccion_id)) valsColeccion.set(v.coleccion_id, []);
    valsColeccion.get(v.coleccion_id).push(v);
  }
  // Sagas (Persona, Zelda...): juegos independientes que se ven juntos.
  const sagas = new Map((s.sagas ?? []).map((x) => [x.id, x]));
  const juegosDeSaga = new Map();
  const sagasDeJuego = new Map();
  for (const x of s.sagasJuegos ?? []) {
    if (x.excluido || !sagas.has(x.saga_id)) continue;
    const id = canon(x.juego_id);
    if (!juegosDeSaga.has(x.saga_id)) juegosDeSaga.set(x.saga_id, []);
    const l = juegosDeSaga.get(x.saga_id);
    if (!l.includes(id)) l.push(id);
  }
  for (const l of juegosDeSaga.values()) {
    // En orden de salida.
    l.sort((a, b) => (juegos.get(a)?.anio ?? 9999) - (juegos.get(b)?.anio ?? 9999) || (juegos.get(a)?.nombre ?? '').localeCompare(juegos.get(b)?.nombre ?? ''));
  }
  // Una saga cuyos juegos están todos en otra más grande (IGDB tiene "Persona 3" dentro
  // de "Persona") no sale aparte en las fichas: se ve la grande.
  const contenidas = new Set();
  const visibles = [...juegosDeSaga.entries()].filter(([sid, l]) => !sagas.get(sid).oculta && !sagas.get(sid).fusionada_en && l.length >= 2);
  for (const [a, la] of visibles) {
    for (const [b, lb] of visibles) {
      if (a !== b && la.length < lb.length && la.every((x) => lb.includes(x))) { contenidas.add(a); break; }
    }
  }
  for (const [sid, l] of juegosDeSaga) {
    const sg = sagas.get(sid);
    if (sg.oculta || sg.fusionada_en || l.length < 2 || contenidas.has(sid)) continue;
    for (const id of l) {
      if (!sagasDeJuego.has(id)) sagasDeJuego.set(id, []);
      sagasDeJuego.get(id).push(sid);
    }
  }
  const estimadas = new Map();
  for (const r of s.horasEstimadas ?? []) {
    const k = `${r.usuario_id}:${canon(r.juego_id)}`;
    const prev = estimadas.get(k);
    if (!prev || prev.auto) estimadas.set(k, r); // la elegida a mano manda
  }
  return { estimadas, usuarios, juegos, porJuego, psnIgdb, bibUsuario, bibJuego, canon, vals, aliasA, extraHoras, colecciones, coleccionDeJuego, juegosDeColeccion, valsColeccion, sagas, juegosDeSaga, sagasDeJuego, contenidas };
}

/** Juego (principal) de una fila de biblioteca: lo de psn_igdb manda; colecciones y no-juegos, ninguno. */
function idDeFila(f, psnIgdb, canon) {
  const emp = psnIgdb.get(f.psn_title_id);
  if (emp && (emp.tipo === 'coleccion' || emp.tipo === 'no_juego')) return null;
  const id = emp ? emp.igdb_id : f.juego_id;
  return id == null ? null : canon(id);
}

export const usuario = (id) => indices.usuarios.get(id) ?? null;
/** Juego de la tabla juegos (completo). */
export const juego = (igdbId) => indices.juegos.get(Number(igdbId)) ?? null;
/** Juego de la tabla o, si no está, lo que se sepa de él por Buscar. */
export const juegoConocido = (igdbId) => juego(igdbId) ?? parciales.get(Number(igdbId)) ?? null;
/** Horas extra a mano de un usuario en un juego (0 si no hay). */
export const horasExtra = (usuarioId, igdbId) => indices.extraHoras.get(`${usuarioId}:${canonico(igdbId)}`) ?? 0;

// ---------------------------------------------------------------------------
// Horas que se repiten entre fuentes: qué cuenta (lo decide cada usuario; por
// defecto todo suma). Clave de línea: "{cuenta_id o fuente}|{plataforma original}".
// ---------------------------------------------------------------------------
export const claveLineaHoras = (f) => `${f.cuenta_id ?? f.fuente ?? 'psn'}|${f.plataforma ?? 'Otra'}`;
const AJUSTE_VACIO = Object.freeze({ excluidas: [], plataformas: {}, distintas: false });
/** Lo decidido por un usuario en un juego (o el ajuste vacío: todo cuenta). */
export function ajusteHoras(usuarioId, igdbId) {
  if (igdbId == null) return AJUSTE_VACIO;
  const id = canonico(igdbId);
  return (estado.horasAjustes ?? []).find((x) => x.usuario_id === usuarioId && Number(x.juego_id) === id) ?? AJUSTE_VACIO;
}
export const hayAjustesHoras = () => Array.isArray(estado.horasAjustes);

/** El juego tal como está guardado (sin la portada y el nombre elegidos para enseñarlo). */
export const juegoGuardado = (igdbId) => (estado.juegos ?? []).find((j) => Number(j.igdb_id) === Number(igdbId)) ?? null;

/** Admin: con qué versión se enseña un juego (su portada y su nombre). null = la principal. */
export function elegirPortadaVersion(principalId, versionId, onError) {
  const id = Number(principalId);
  const valor = versionId == null || Number(versionId) === id ? null : Number(versionId);
  return escribirOptimista(
    (s) => { s.juegos = s.juegos.map((x) => (Number(x.igdb_id) === id ? { ...x, mostrar_como: valor } : x)); },
    async (sb) => { comprobar(await sb.from('juegos').update({ mostrar_como: valor }).eq('igdb_id', id)); },
    onError,
    'No se ha podido cambiar la portada. Se ha deshecho el cambio.',
  );
}

/** Celebraciones de "completado" que acabo de ver: no se repiten (ni en otro dispositivo). */
export function marcarCelebracionesVistas(usuarioId, actividadIds) {
  const ya = new Set((estado.celebracionesVistas ?? []).filter((x) => x.usuario_id === usuarioId).map((x) => x.actividad_id));
  const filas = [...new Set(actividadIds)].filter((id) => !ya.has(id)).map((id) => ({ usuario_id: usuarioId, actividad_id: id, visto_en: new Date().toISOString() }));
  if (!filas.length) return Promise.resolve(true);
  // Si falla al guardar NO se deshace: en este dispositivo ya se han visto.
  estado.celebracionesVistas = [...(estado.celebracionesVistas ?? []), ...filas];
  guardarCache();
  return cliente().then((sb) => sb.from('celebraciones_vistas').upsert(filas, { onConflict: 'usuario_id,actividad_id', ignoreDuplicates: true }))
    .then((r) => !r.error, () => false);
}

// ---------------------------------------------------------------------------
// Horas estimadas con el tiempo para terminar de IGDB
// ---------------------------------------------------------------------------
/** El tiempo para terminar del juego principal o, si no tiene, el de alguna versión. */
// Tiempos imposibles (IGDB tiene datos basura: "73 266 h" de historia): no se usan.
export const MAX_TTB = { historia: 300, extras: 600, completo: 1500 };
export function tiempoParaTerminar(igdbId) {
  const id = canonico(igdbId);
  // Un juego sin final no tiene "tiempo para terminar".
  if (esOnline(id)) return null;
  for (const v of [id, ...aliasDe(id)]) {
    const j = juego(v);
    if (j && (j.ttb_historia != null || j.ttb_extras != null || j.ttb_completo != null)) {
      const n = (x, k) => (x != null && Number(x) > 0 && Number(x) <= MAX_TTB[k] ? Number(x) : null);
      const t = { historia: n(j.ttb_historia, 'historia'), extras: n(j.ttb_extras, 'extras'), completo: n(j.ttb_completo, 'completo') };
      return t.historia == null && t.extras == null && t.completo == null ? null : t;
    }
  }
  return null;
}
/** La fila de estimación de un usuario en un juego (también si está descartada). */
export const estimacion = (usuarioId, igdbId) => indices.estimadas?.get(`${usuarioId}:${canonico(igdbId)}`) ?? null;
export const estimacionesDe = (usuarioId) => (estado.horasEstimadas ?? []).filter((r) => r.usuario_id === usuarioId);
const esEstimacionDe = (usuarioId, ids) => (r) => r.usuario_id === usuarioId && ids.includes(Number(r.juego_id));

/** "Usar tiempo estimado": la elige el usuario (no la toca el automático). */
export function guardarEstimacion(usuarioId, igdbId, { horas, tipo }, onError) {
  const id = canonico(igdbId);
  const versiones = [id, ...aliasDe(id)];
  const fila = { usuario_id: usuarioId, juego_id: id, horas, tipo, auto: false, descartada: false, actualizado_en: new Date().toISOString() };
  const conocido = juegoConocido(id);
  const faltaJuego = !juego(id) && conocido;
  return escribirOptimista(
    (s) => {
      if (faltaJuego) s.juegos = [...s.juegos, filaJuego(conocido)];
      s.horasEstimadas = [...(s.horasEstimadas ?? []).filter((r) => !esEstimacionDe(usuarioId, versiones)(r)), fila];
    },
    async (sb) => {
      if (faltaJuego) comprobar(await sb.from('juegos').upsert(filaJuego(conocido), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('horas_estimadas').delete().eq('usuario_id', usuarioId).in('juego_id', versiones));
      comprobar(await sb.from('horas_estimadas').insert(fila));
    },
    onError,
    'No se ha podido guardar la estimación. Se ha deshecho el cambio.',
  );
}

/** Borrar una estimación: queda como descartada para que el automático no la vuelva a poner. */
export function descartarEstimacion(usuarioId, igdbId, onError) {
  const r = estimacion(usuarioId, igdbId);
  if (!r) return Promise.resolve(true);
  const fila = { ...r, auto: false, descartada: true, actualizado_en: new Date().toISOString() };
  const misma = (x) => x.usuario_id === usuarioId && Number(x.juego_id) === Number(r.juego_id);
  return escribirOptimista(
    (s) => { s.horasEstimadas = [...(s.horasEstimadas ?? []).filter((x) => !misma(x)), fila]; },
    async (sb) => { comprobar(await sb.from('horas_estimadas').upsert(fila, { onConflict: 'usuario_id,juego_id' })); },
    onError,
    'No se ha podido borrar la estimación. Se ha deshecho el cambio.',
  );
}

/** "Son reales": la estimación pasa a horas extra normales (sumada a las que hubiera). */
export function estimacionAReales(usuarioId, igdbId, onError) {
  const id = canonico(igdbId);
  const versiones = [id, ...aliasDe(id)];
  const r = estimacion(usuarioId, id);
  if (!r) return Promise.resolve(true);
  const fila = { usuario_id: usuarioId, juego_id: id, horas: Math.round((horasExtra(usuarioId, id) + Number(r.horas)) * 10) / 10, actualizado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => {
      s.horasEstimadas = (s.horasEstimadas ?? []).filter((x) => !esEstimacionDe(usuarioId, versiones)(x));
      s.horasExtra = [...(s.horasExtra ?? []).filter((h) => !(h.usuario_id === usuarioId && canonico(h.juego_id) === id)), fila];
    },
    async (sb) => {
      comprobar(await sb.from('horas_extra').delete().eq('usuario_id', usuarioId).in('juego_id', versiones));
      comprobar(await sb.from('horas_extra').insert(fila));
      comprobar(await sb.from('horas_estimadas').delete().eq('usuario_id', usuarioId).in('juego_id', versiones));
    },
    onError,
    'No se ha podido cambiar. Se ha deshecho el cambio.',
  );
}

/** El automático: poner y quitar estimaciones de una vez (nunca toca las elegidas a mano). */
export function estimacionesEnLote(usuarioId, poner, quitar, onError) {
  const ahora = new Date().toISOString();
  const filas = poner.map((p) => ({ usuario_id: usuarioId, juego_id: Number(p.juego_id), horas: p.horas, tipo: p.tipo, auto: true, descartada: false, actualizado_en: ahora }));
  const fuera = [...new Set([...quitar.map(Number), ...filas.map((f) => f.juego_id)])];
  const soloQuitar = quitar.map(Number);
  return escribirOptimista(
    (s) => { s.horasEstimadas = [...(s.horasEstimadas ?? []).filter((r) => !(esEstimacionDe(usuarioId, fuera)(r) && r.auto !== false)), ...filas]; },
    async (sb) => {
      if (filas.length) comprobar(await sb.from('horas_estimadas').upsert(filas, { onConflict: 'usuario_id,juego_id' }));
      if (soloQuitar.length) comprobar(await sb.from('horas_estimadas').delete().eq('usuario_id', usuarioId).eq('auto', true).in('juego_id', soloQuitar));
    },
    onError,
    'No se han podido actualizar las horas estimadas.',
  );
}

/**
 * Cambia lo decidido en varios juegos con una sola escritura.
 * @param {(antes: {excluidas, plataformas, distintas}, id) => object|null} cambiar
 */
export function ajustesHorasEnLote(usuarioId, igdbIds, cambiar, onError) {
  const ahora = new Date().toISOString();
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = [];
  const creadas = [];
  const nuevas = [];
  for (const id of ids) {
    const previa = (estado.horasAjustes ?? []).find((x) => x.usuario_id === usuarioId && Number(x.juego_id) === id) ?? null;
    const c = cambiar(previa ?? AJUSTE_VACIO, id);
    if (!c) continue;
    const fila = { usuario_id: usuarioId, juego_id: id, excluidas: [], plataformas: {}, distintas: false, ...(previa ?? {}), ...c, actualizado_en: ahora };
    fila.excluidas = [...new Set(fila.excluidas)];
    nuevas.push(fila);
    if (previa) antes.push(previa); else creadas.push(id);
  }
  if (!nuevas.length) return { ok: Promise.resolve(true), deshacer: () => Promise.resolve(true), cuantos: 0 };
  const es = (x, lista) => x.usuario_id === usuarioId && lista.includes(Number(x.juego_id));
  const tocados = nuevas.map((f) => f.juego_id);
  const ok = escribirOptimista(
    (s) => { s.horasAjustes = [...(s.horasAjustes ?? []).filter((x) => !es(x, tocados)), ...nuevas]; },
    async (sb) => { comprobar(await sb.from('horas_ajustes').upsert(nuevas, { onConflict: 'usuario_id,juego_id' })); },
    onError,
    'No se han podido guardar las horas. Se ha deshecho el cambio.',
  );
  const deshacer = () => escribirOptimista(
    (s) => { s.horasAjustes = [...(s.horasAjustes ?? []).filter((x) => !es(x, tocados)), ...antes]; },
    async (sb) => {
      if (antes.length) comprobar(await sb.from('horas_ajustes').upsert(antes, { onConflict: 'usuario_id,juego_id' }));
      if (creadas.length) comprobar(await sb.from('horas_ajustes').delete().eq('usuario_id', usuarioId).in('juego_id', creadas));
    },
    onError,
    'No se ha podido deshacer.',
  );
  return { ok, deshacer, cuantos: nuevas.length };
}
/** ¿Hay tabla de horas extra? (migración 011) */
export const hayHorasExtra = () => Array.isArray(estado.horasExtra) && (estado.horasExtra.length > 0 || estado.cuentas?.length > 0);
/** Cuentas de plataforma de un usuario (opcionalmente de una fuente: psn, xbox, steam). */
/** Tiene al menos una plataforma conectada (o el admin le ha eximido): sin ello, algunas cosas cerradas
 * (js/sincronizar.js; en el servidor, sincroniza() de la migración 077). */
export const sincroniza = (usuarioId) => !!usuarioId && (usuario(usuarioId)?.exento_sincronizar === true || (estado.cuentas ?? []).some((c) => c.usuario_id === usuarioId));
export const cuentasDe = (usuarioId, fuente) => (estado.cuentas ?? []).filter((c) => c.usuario_id === usuarioId && (!fuente || c.fuente === fuente));
export const cuenta = (id) => (estado.cuentas ?? []).find((c) => c.id === id) ?? null;

// ---------------------------------------------------------------------------
// Colecciones del grupo
// ---------------------------------------------------------------------------
/** ¿Hay tablas de colecciones? (migración 013) */
export const hayColecciones = () => Array.isArray(estado.coleccionesG);
export const coleccion = (id) => indices.colecciones.get(id) ?? null;
export const colecciones = () => [...indices.colecciones.values()];
/** Colección en la que está un juego (o null). */
export const coleccionDeJuego = (igdbId) => coleccion(indices.coleccionDeJuego.get(canonico(igdbId)));
/** Juegos de una colección, en su orden. */
export const juegosDeColeccion = (coleccionId) => indices.juegosDeColeccion.get(coleccionId) ?? [];
export const valoracionesDeColeccion = (coleccionId) => indices.valsColeccion.get(coleccionId) ?? [];
export const miValoracionColeccion = (usuarioId, coleccionId) => valoracionesDeColeccion(coleccionId).find((v) => v.usuario_id === usuarioId) ?? null;
export const valoracionesColeccionDe = (usuarioId) => (estado.valColecciones ?? []).filter((v) => v.usuario_id === usuarioId && indices.colecciones.has(v.coleccion_id));
/** Portada de una colección: la elegida o la de su último juego. */
export function portadaColeccion(s) {
  if (!s) return null;
  if (s.cover_id) return s.cover_id;
  const ids = juegosDeColeccion(s.id);
  for (let i = ids.length - 1; i >= 0; i--) { const c = juegoConocido(ids[i])?.cover_id; if (c) return c; }
  return null;
}
/** Una colección "como un juego" para pintarla con las mismas piezas (portada, nombre...). */
export const comoJuego = (s) => (s ? { igdb_id: null, coleccion_id: s.id, nombre: s.nombre, cover_id: portadaColeccion(s), anio: null, plataformas: [], es_online: !!s.es_online } : null);
/** ¿Colección online / sin final? (FIFA...: no se juega "hasta el final") */
export const coleccionOnline = (coleccionId) => !!coleccion(coleccionId)?.es_online;

// ---------------------------------------------------------------------------
// Sagas (Persona, Zelda...): se generan solas desde IGDB; el admin las retoca
// ---------------------------------------------------------------------------
export const saga = (id) => indices.sagas?.get(id) ?? null;
/** Juegos de una saga (principales, en orden de salida). */
export const juegosDeSaga = (sagaId) => indices.juegosDeSaga?.get(sagaId) ?? [];
/** ¿Se ve? (no oculta, no fusionada con otra y con 2 juegos o más) */
export const sagaVisible = (sg) => !!sg && !sg.oculta && !sg.fusionada_en && juegosDeSaga(sg.id).length >= 2;
/** Sagas que se ven (las ocultas solo las ve el admin, en Gestionar grupo). */
export const sagas = () => [...(indices.sagas?.values() ?? [])].filter((x) => sagaVisible(x) && !indices.contenidas?.has(x.id));
export const sagasOcultas = () => [...(indices.sagas?.values() ?? [])].filter((x) => x.oculta && !x.fusionada_en);
/** Sagas (visibles) de un juego. */
export const sagasDeJuego = (igdbId) => (indices.sagasDeJuego?.get(canonico(igdbId)) ?? []).map(saga).filter(Boolean);

/** Admin: renombrar u ocultar / mostrar una saga. */
export function editarSaga(sagaId, cambios, onError) {
  const c = { ...cambios, actualizado_en: new Date().toISOString() };
  if ('nombre' in c) { c.nombre = String(c.nombre).trim().slice(0, 80); c.nombre_manual = true; if (!c.nombre) return Promise.resolve(false); }
  return escribirOptimista(
    (s) => { s.sagas = (s.sagas ?? []).map((x) => (x.id === sagaId ? { ...x, ...c } : x)); },
    async (sb) => { comprobar(await sb.from('sagas').update(c).eq('id', sagaId)); },
    onError,
    'No se ha podido guardar la saga. Se ha deshecho el cambio.',
  );
}

/** Admin: quitar un juego de una saga (IGDB no lo vuelve a poner). */
export function quitarDeSaga(sagaId, igdbId, onError) {
  const id = canonico(igdbId);
  const ids = [id, ...aliasDe(id)];
  const filas = (estado.sagasJuegos ?? []).filter((x) => x.saga_id === sagaId && ids.includes(Number(x.juego_id))).map((x) => ({ ...x, excluido: true, manual: false }));
  return escribirOptimista(
    (s) => { s.sagasJuegos = (s.sagasJuegos ?? []).map((x) => (x.saga_id === sagaId && ids.includes(Number(x.juego_id)) ? { ...x, excluido: true, manual: false } : x)); },
    async (sb) => { if (filas.length) comprobar(await sb.from('sagas_juegos').upsert(filas, { onConflict: 'saga_id,juego_id' })); },
    onError,
    'No se ha podido quitar. Se ha deshecho el cambio.',
  );
}

/** Admin: añadir juegos a una saga (también los que se quitaron antes). */
export function anadirASaga(sagaId, ids, onError) {
  const lista = [...new Set(ids.map((x) => canonico(x)))];
  const faltan = juegosQueFaltan(lista);
  const filas = lista.map((j) => ({ saga_id: sagaId, juego_id: j, manual: true, excluido: false, creado_en: new Date().toISOString() }));
  return escribirOptimista(
    (s) => {
      if (faltan.length) s.juegos = [...s.juegos, ...faltan.map(filaJuego)];
      s.sagasJuegos = [...(s.sagasJuegos ?? []).filter((x) => !(x.saga_id === sagaId && lista.includes(canonico(x.juego_id)))), ...filas];
    },
    async (sb) => {
      if (faltan.length) comprobar(await sb.from('juegos').upsert(faltan.map(filaJuego), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('sagas_juegos').upsert(filas, { onConflict: 'saga_id,juego_id' }));
    },
    onError,
    'No se han podido añadir. Se ha deshecho el cambio.',
  );
}

/** Admin: fusionar la saga "origen" en "destino" (sus juegos pasan a destino; IGDB lo respeta). */
export function fusionarSagas(destino, origen, onError) {
  const ahora = new Date().toISOString();
  const yaEnDestino = new Set((estado.sagasJuegos ?? []).filter((x) => x.saga_id === destino).map((x) => Number(x.juego_id)));
  const nuevas = (estado.sagasJuegos ?? []).filter((x) => x.saga_id === origen && !x.excluido && !yaEnDestino.has(Number(x.juego_id)))
    .map((x) => ({ saga_id: destino, juego_id: x.juego_id, manual: false, excluido: false, creado_en: ahora }));
  return escribirOptimista(
    (s) => {
      s.sagasJuegos = [...(s.sagasJuegos ?? []), ...nuevas];
      s.sagas = (s.sagas ?? []).map((x) => (x.id === origen ? { ...x, fusionada_en: destino, actualizado_en: ahora } : x));
    },
    async (sb) => {
      if (nuevas.length) comprobar(await sb.from('sagas_juegos').upsert(nuevas, { onConflict: 'saga_id,juego_id', ignoreDuplicates: true }));
      comprobar(await sb.from('sagas').update({ fusionada_en: destino, actualizado_en: ahora }).eq('id', origen));
    },
    onError,
    'No se han podido fusionar las sagas. Se ha deshecho el cambio.',
  );
}

// ---------------------------------------------------------------------------
// Columnas de opinión ("El Diario de Mateo")
// ---------------------------------------------------------------------------
export const columnas = () => (estado.columnas ?? []).filter((c) => c.activa !== false);
export const columna = (id) => (estado.columnas ?? []).find((c) => c.id === id) ?? null;
/** La columna de un usuario (si es columnista). */
export const columnaDe = (usuarioId) => (estado.columnas ?? []).find((c) => c.usuario_id === usuarioId && c.activa !== false) ?? null;
export const entrada = (id) => (estado.entradas ?? []).find((e) => e.id === id) ?? null;
const porFechaPub = (a, b) => (b.publicada_en ?? b.actualizado_en ?? '').localeCompare(a.publicada_en ?? a.actualizado_en ?? '');
/** Entradas publicadas (de una columna, o de todas), de la más reciente a la más antigua. */
export const entradasPublicadas = (columnaId = null) => (estado.entradas ?? [])
  .filter((e) => e.estado === 'publicada' && (!columnaId || e.columna_id === columnaId) && columna(e.columna_id)?.activa !== false)
  .sort(porFechaPub);
/** Borradores de un usuario. */
export const borradoresDe = (usuarioId) => (estado.entradas ?? []).filter((e) => e.estado === 'borrador' && e.usuario_id === usuarioId).sort(porFechaPub);
/** Entradas publicadas sobre un juego (o su versión principal), una colección o una saga. */
export function entradasSobre({ juego = null, coleccion = null, saga = null }) {
  const c = juego != null ? canonico(juego) : null;
  return entradasPublicadas().filter((e) => (c != null && e.juego_id != null && canonico(e.juego_id) === c)
    || (coleccion && e.coleccion_id === coleccion) || (saga && e.saga_id === saga));
}
export const leida = (usuarioId, entradaId) => (estado.lecturas ?? []).some((l) => l.usuario_id === usuarioId && l.entrada_id === entradaId);

/** El texto de una entrada (no se carga con lo demás). */
export async function cuerpoDe(entradaId) {
  const sb = await conLimite(cliente());
  const r = await conLimite(sb.from('entradas').select('cuerpo').eq('id', entradaId).maybeSingle());
  if (r.error) throw r.error;
  return r.data?.cuerpo ?? '';
}

/** Admin: crear o cambiar la columna de alguien (nombre, logo, color, activa). */
export function guardarColumna(fila, onError) {
  const f = { ...fila, nombre: String(fila.nombre ?? '').trim().slice(0, 60) };
  if (!f.id) f.id = crypto.randomUUID();
  return escribirOptimista(
    (s) => { s.columnas = [...(s.columnas ?? []).filter((c) => c.id !== f.id), { ...(columna(f.id) ?? {}), ...f }]; },
    async (sb) => { comprobar(await sb.from('columnas').upsert(f, { onConflict: 'id' })); },
    onError,
    'No se ha podido guardar la columna. Se ha deshecho el cambio.',
  ).then((ok) => (ok === false ? null : f.id));
}

/**
 * Guarda una entrada (borrador o publicada) con su texto. Sin aviso optimista de
 * error repetido: el editor guarda cada pocos segundos y avisa él si falla.
 */
export async function guardarEntrada(e) {
  const ahora = new Date().toISOString();
  const antes = entrada(e.id);
  const meta = {
    id: e.id, columna_id: e.columna_id, usuario_id: e.usuario_id,
    juego_id: e.juego_id ?? null, coleccion_id: e.coleccion_id ?? null, saga_id: e.saga_id ?? null,
    replica_de: e.replica_de ?? antes?.replica_de ?? null,
    portada: e.portada === undefined ? (antes?.portada ?? null) : (e.portada || null),
    banda_sonora: e.banda_sonora === undefined ? (antes?.banda_sonora ?? null) : (e.banda_sonora || null),
    titulo: String(e.titulo ?? '').slice(0, 200), subtitulo: String(e.subtitulo ?? '').trim().slice(0, 300) || null,
    palabras: e.palabras ?? 0, estado: e.estado ?? antes?.estado ?? 'borrador',
    publicada_en: e.estado === 'publicada' ? (antes?.publicada_en ?? ahora) : (e.estado === 'borrador' ? null : antes?.publicada_en ?? null),
    creado_en: antes?.creado_en ?? ahora, actualizado_en: ahora,
  };
  const sb = await cliente();
  const r = await sb.from('entradas').upsert({ ...meta, cuerpo: String(e.cuerpo ?? '').slice(0, 100000) }, { onConflict: 'id' });
  if (r.error) throw r.error;
  estado.entradas = [...(estado.entradas ?? []).filter((x) => x.id !== meta.id), meta];
  indices = construirIndices(estado);
  guardarCache();
  avisar();
  return meta;
}

/** Borra una entrada (borrador o publicada). */
export function borrarEntrada(id, onError) {
  return escribirOptimista(
    (s) => { s.entradas = (s.entradas ?? []).filter((x) => x.id !== id); },
    async (sb) => { comprobar(await sb.from('entradas').delete().eq('id', id)); },
    onError,
    'No se ha podido borrar. Se ha deshecho el cambio.',
  );
}

/** Despublicar: vuelve a borrador (deja de verse). */
export function despublicarEntrada(id, onError) {
  return escribirOptimista(
    (s) => { s.entradas = (s.entradas ?? []).map((x) => (x.id === id ? { ...x, estado: 'borrador', publicada_en: null } : x)); },
    async (sb) => { comprobar(await sb.from('entradas').update({ estado: 'borrador', publicada_en: null, actualizado_en: new Date().toISOString() }).eq('id', id)); },
    onError,
    'No se ha podido despublicar. Se ha deshecho el cambio.',
  );
}

/**
 * Marca una entrada como leída (quita el aviso "Nuevo en …" de Inicio). Sin avisos.
 * alFinal: llegó al final del texto (si ya estaba leída sin llegar, se apunta ahora).
 */
export function marcarLeida(usuarioId, entradaId, { alFinal = false } = {}) {
  if (!usuarioId) return;
  const ya = (estado.lecturas ?? []).find((l) => l.usuario_id === usuarioId && l.entrada_id === entradaId);
  if (ya) {
    if (!alFinal || ya.al_final) return;
    escribirSocial(
      (s) => { s.lecturas = (s.lecturas ?? []).map((l) => (l === ya ? { ...l, al_final: true } : l)); },
      async (sb) => { comprobar(await sb.from('lecturas').update({ al_final: true }).eq('usuario_id', usuarioId).eq('entrada_id', entradaId)); },
    );
    return;
  }
  const fila = { usuario_id: usuarioId, entrada_id: entradaId, leida_en: new Date().toISOString(), al_final: !!alFinal };
  escribirSocial(
    (s) => { s.lecturas = [...(s.lecturas ?? []), fila]; },
    async (sb) => { comprobar(await sb.from('lecturas').upsert(fila, { onConflict: 'usuario_id,entrada_id', ignoreDuplicates: true })); },
  );
}

// Encuestas de las entradas (bloque :::encuesta del texto).
export const votosEncuesta = (entradaId) => (estado.encuestasVotos ?? []).filter((v) => v.entrada_id === entradaId);
/** Votar (o cambiar el voto; null = quitarlo). */
export function votarEncuesta(usuarioId, entradaId, opcion, onError) {
  const fila = { entrada_id: entradaId, usuario_id: usuarioId, opcion, creado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => { s.encuestasVotos = [...(s.encuestasVotos ?? []).filter((v) => !(v.entrada_id === entradaId && v.usuario_id === usuarioId)), ...(opcion == null ? [] : [fila])]; },
    async (sb) => {
      if (opcion == null) comprobar(await sb.from('encuestas_votos').delete().eq('entrada_id', entradaId).eq('usuario_id', usuarioId));
      else comprobar(await sb.from('encuestas_votos').upsert(fila, { onConflict: 'entrada_id,usuario_id' }));
    },
    onError,
    'No se ha podido guardar tu voto. Se ha deshecho el cambio.',
  );
}
/** Réplicas publicadas de una entrada. */
export const replicasDe = (entradaId) => entradasPublicadas().filter((e) => e.replica_de === entradaId);

// ---------------------------------------------------------------------------
// Reacciones y respuestas (a reseñas y a entradas de columnas)
// ---------------------------------------------------------------------------
export const reaccionesDe = (objetivo, id) => (estado.reacciones ?? []).filter((r) => r.objetivo === objetivo && r.objetivo_id === id);
export const comentariosDe = (objetivo, id) => (estado.comentarios ?? []).filter((c) => c.objetivo === objetivo && c.objetivo_id === id)
  .sort((a, b) => new Date(a.creado_en) - new Date(b.creado_en));
/** Quién ha leído una entrada (y cuándo). */
export const lecturasDe = (entradaId) => (estado.lecturas ?? []).filter((l) => l.entrada_id === entradaId);
/** Hasta cuándo ha visto alguien lo nuevo de lo suyo (null: nunca). */
export const socialVistoEn = (usuarioId) => usuario(usuarioId)?.social_visto_en ?? null;

async function escribirSocial(aplicar, guardar, onError, mensajeError = 'No se ha podido guardar. Se ha deshecho el cambio.') {
  const copia = { reacciones: estado.reacciones, comentarios: estado.comentarios, lecturas: estado.lecturas, velas: estado.velas };
  escriturasEnCurso++;
  aplicar(estado);
  avisarSocial();
  try {
    const sb = await cliente();
    await guardar(sb);
    guardarCache();
    return true;
  } catch (e) {
    console.warn('[datos] Escritura fallida:', e?.message || e);
    Object.assign(estado, copia);
    avisarSocial();
    onError?.(mensajeError);
    return false;
  } finally {
    escriturasEnCurso--;
    if (!escriturasEnCurso && refrescoAplazado) {
      refrescoAplazado = false;
      refrescar();
    }
  }
}

/** Mi reacción a una reseña o entrada (buena, mala, acuerdo, discrepo, wtf), o null para quitarla. */
export function reaccionar(usuarioId, objetivo, id, tipo, onError) {
  const clave = { usuario_id: usuarioId, objetivo, objetivo_id: id };
  const fila = { ...clave, tipo, creado_en: new Date().toISOString() };
  return escribirSocial(
    (s) => { s.reacciones = [...(s.reacciones ?? []).filter((r) => !(r.usuario_id === usuarioId && r.objetivo === objetivo && r.objetivo_id === id)), ...(tipo ? [fila] : [])]; },
    async (sb) => {
      if (tipo) comprobar(await sb.from('reacciones').upsert(fila, { onConflict: 'usuario_id,objetivo,objetivo_id' }));
      else comprobar(await sb.from('reacciones').delete().match(clave));
    },
    onError,
    'No se ha podido guardar la reacción.',
  );
}

/** Responder (comentario corto, hasta 500 caracteres). */
export function comentar(usuarioId, objetivo, id, texto, onError) {
  const fila = { id: crypto.randomUUID(), usuario_id: usuarioId, objetivo, objetivo_id: id, texto: String(texto ?? '').trim().slice(0, 500), creado_en: new Date().toISOString() };
  if (!fila.texto) return Promise.resolve(false);
  return escribirSocial(
    (s) => { s.comentarios = [...(s.comentarios ?? []), fila]; },
    async (sb) => { comprobar(await sb.from('comentarios').insert(fila)); },
    onError,
    'No se ha podido enviar la respuesta.',
  );
}

export function borrarComentario(id, onError) {
  return escribirSocial(
    (s) => { s.comentarios = (s.comentarios ?? []).filter((c) => c.id !== id); },
    async (sb) => { comprobar(await sb.from('comentarios').delete().eq('id', id)); },
    onError,
    'No se ha podido borrar. Se ha deshecho el cambio.',
  );
}

/** "Ya lo he visto": lo nuevo de lo mío deja de salir como nuevo (en todos mis dispositivos). */
export function marcarSocialVisto(usuarioId) {
  if (!usuario(usuarioId)) return;
  const ahora = new Date().toISOString();
  estado.usuarios = estado.usuarios.map((x) => (x.id === usuarioId ? { ...x, social_visto_en: ahora } : x));
  indices = construirIndices(estado);
  guardarCache();
  avisarSocial();
  cliente().then((sb) => sb.from('usuarios').update({ social_visto_en: ahora }).eq('id', usuarioId))
    .then((r) => { if (r?.error) console.warn('[datos] social_visto_en:', r.error.message); })
    .catch(() => {});
}

// ---------------------------------------------------------------------------
// Insignias (el cálculo está en js/insignias.js; aquí, guardar lo que cambia)
// ---------------------------------------------------------------------------
/** ¿Hay tablas de insignias? (migración 032; sin ella no se guarda nada) */
export const hayInsignias = () => 'insignias' in huellas || (estado.insignias ?? []).length > 0;

/**
 * Guarda insignias nuevas o subidas de nivel y cambios de dueño de las de grupo.
 * Sin repetir trabajo si otro móvil ya lo ha hecho: lo personal solo sube de nivel y un
 * cambio de dueño solo se aplica si el dueño guardado sigue siendo el que se vio aquí.
 * @param {{ personales: object[], grupo: { insignia, usuario_id, anterior_id, valor, inicial }[] }} c
 */
export async function guardarInsignias({ personales = [], grupo = [], bajar = [], quitar = [] }) {
  if (!personales.length && !grupo.length && !bajar.length && !quitar.length) return;
  const sb = await cliente();
  const ahora = new Date().toISOString();
  for (const f of personales) {
    const fila = { ...f, conseguida_en: ahora };
    const previa = (estado.insignias ?? []).find((x) => x.usuario_id === f.usuario_id && x.insignia === f.insignia);
    const r = previa
      ? await sb.from('insignias').update({ nivel: f.nivel, conseguida_en: ahora, inicial: f.inicial }).match({ usuario_id: f.usuario_id, insignia: f.insignia }).lt('nivel', f.nivel)
      : await sb.from('insignias').upsert(fila, { onConflict: 'usuario_id,insignia', ignoreDuplicates: true });
    if (r.error) { console.warn('[insignias]', r.error.message); continue; }
    estado.insignias = [...(estado.insignias ?? []).filter((x) => !(x.usuario_id === f.usuario_id && x.insignia === f.insignia)), fila];
  }
  // Insignias que ya no existen: fuera (sin avisos ni actividad).
  if (quitar.length) {
    const r = await sb.from('insignias_grupo').delete().in('insignia', quitar);
    if (r.error) console.warn('[insignias]', r.error.message);
    else estado.insigniasGrupo = (estado.insigniasGrupo ?? []).filter((x) => !quitar.includes(x.insignia));
  }
  // Reglas cambiadas: baja de nivel (o se quita) sin tocar la fecha, así no hay aviso.
  for (const b of bajar) {
    const clave = { usuario_id: b.usuario_id, insignia: b.insignia };
    const r = b.nivel > 0
      ? await sb.from('insignias').update({ nivel: b.nivel }).match(clave)
      : await sb.from('insignias').delete().match(clave);
    if (r.error) { console.warn('[insignias]', r.error.message); continue; }
    estado.insignias = (estado.insignias ?? []).flatMap((x) => (x.usuario_id === b.usuario_id && x.insignia === b.insignia ? (b.nivel > 0 ? [{ ...x, nivel: b.nivel }] : []) : [x]));
  }
  for (const g of grupo) {
    const fila = { ...g, desde: ahora };
    const previa = (estado.insigniasGrupo ?? []).find((x) => x.insignia === g.insignia);
    let q;
    if (!previa) q = sb.from('insignias_grupo').upsert(fila, { onConflict: 'insignia', ignoreDuplicates: true });
    else {
      q = sb.from('insignias_grupo').update(fila).eq('insignia', g.insignia);
      q = previa.usuario_id ? q.eq('usuario_id', previa.usuario_id) : q.is('usuario_id', null);
    }
    const r = await q;
    if (r.error) { console.warn('[insignias]', r.error.message); continue; }
    estado.insigniasGrupo = [...(estado.insigniasGrupo ?? []).filter((x) => x.insignia !== g.insignia), fila];
  }
  version++;
  guardarCache();
  avisar();
}

/** Hasta cuándo he visto mis avisos de insignias. */
export function marcarInsigniasVistas(usuarioId) {
  if (!usuario(usuarioId)) return;
  const ahora = new Date().toISOString();
  estado.usuarios = estado.usuarios.map((x) => (x.id === usuarioId ? { ...x, insignias_visto_en: ahora } : x));
  indices = construirIndices(estado);
  guardarCache();
  cliente().then((sb) => sb.from('usuarios').update({ insignias_visto_en: ahora }).eq('id', usuarioId))
    .then((r) => { if (r?.error) console.warn('[datos] insignias_visto_en:', r.error.message); })
    .catch(() => {});
}

/** Sube una imagen al Storage de las columnas. Devuelve su URL pública. */
// ---------------------------------------------------------------------------
// El cementerio (migración 036). Vidas y reanimaciones solo se escriben en el servidor
// (pedir_reanimacion y la función admin); las velas, desde aquí.
// ---------------------------------------------------------------------------
export const vidasDe = (usuarioId) => (estado.vidas ?? []).filter((v) => v.usuario_id === usuarioId);
export const reanimacionesEnCurso = () => (estado.reanimaciones ?? []).filter((r) => r.estado === 'en_curso');
export const reanimacionEnCurso = (difuntoId) => reanimacionesEnCurso().find((r) => r.difunto_id === difuntoId) ?? null;
export const reanimacion = (id) => (estado.reanimaciones ?? []).find((r) => r.id === id) ?? null;
export const velasDe = (difuntoId) => (estado.velas ?? []).filter((v) => v.difunto_id === difuntoId);

/** Encender (o apagar) mi vela en una lápida. */
export function cambiarVela(usuarioId, difuntoId, encender, onError) {
  const clave = { difunto_id: difuntoId, usuario_id: usuarioId };
  const fila = { ...clave, encendida_en: new Date().toISOString() };
  const antes = estado.velas ?? [];
  return escribirSocial(
    () => { estado.velas = [...antes.filter((v) => !(v.difunto_id === difuntoId && v.usuario_id === usuarioId)), ...(encender ? [fila] : [])]; },
    async (sb) => {
      if (encender) comprobar(await sb.from('velas').upsert(fila, { onConflict: 'difunto_id,usuario_id', ignoreDuplicates: true }));
      else comprobar(await sb.from('velas').delete().match(clave));
    },
    onError,
    'No se ha podido. La vela se ha quedado como estaba.',
  );
}

/** Una reanimación viva (esperando respuesta, en cuenta atrás o sin código) de este difunto. */
export const reanimacionViva = (difuntoId) => (estado.reanimaciones ?? [])
  .find((r) => r.difunto_id === difuntoId && ['pendiente', 'en_curso', 'sin_codigo'].includes(r.estado)) ?? null;
export const reanimacionesSinCodigo = () => (estado.reanimaciones ?? []).filter((r) => r.estado === 'sin_codigo');

/** Llamar al más allá: queda pendiente hasta que el difunto acepte. → { ok, token?, error? } */
export async function pedirReanimacion(autorId, difuntoId) {
  try {
    const r = await api('rpc/pedir_reanimacion', { p_autor: autorId, p_difunto: difuntoId });
    if (r?.ok) await refrescar();
    return r ?? { ok: false, error: 'No ha contestado nadie desde el más allá.' };
  } catch {
    return { ok: false, error: 'Sin conexión con el más allá. Prueba otra vez en un momento.' };
  }
}

// Enlaces de confirmación (migración 043): el interesado acepta en #llamada/{token}.
/** El enlace otra vez (solo quien lo pidió o el admin). → { ok, token?, caduca_en? } */
export async function enlaceDe(tipo, objetivoId, usuarioId) {
  try { return (await api('rpc/enlace_de', { p_tipo: tipo, p_objetivo: objetivoId, p_usuario: usuarioId })) ?? { ok: false }; } catch { return { ok: false, codigo: 'red' }; }
}
export async function verEnlace(token, dispositivo, sesionId) {
  try {
    return (await api('rpc/ver_enlace', { p_token: token, p_dispositivo: dispositivo, p_sesion: sesionId ?? null })) ?? { ok: false, codigo: 'red' };
  } catch {
    return { ok: false, codigo: 'red', error: 'Sin conexión. Prueba otra vez en un momento.' };
  }
}
/** Aceptar por el enlace (token) o, el difunto desde su pantalla, por su id. */
export async function aceptarEnlace({ token = null, usuarioId = null, dispositivo, sesionId = null, hash = null, sinCodigo = false }) {
  const comun = { p_dispositivo: dispositivo, p_sesion: sesionId, p_hash: hash, p_sin_codigo: sinCodigo };
  try {
    return (await api(token ? 'rpc/aceptar_enlace' : 'rpc/aceptar_llamada', token ? { p_token: token, ...comun } : { p_usuario: usuarioId, ...comun }))
      ?? { ok: false, error: 'No ha contestado nadie.' };
  } catch {
    return { ok: false, codigo: 'red', error: 'Sin conexión. Prueba otra vez en un momento.' };
  }
}

// ---------------------------------------------------------------------------
// Propuestas de nuevos miembros (migración 037). Se escriben en el servidor (proponer,
// votar_propuesta y, lo del admin, la función admin); aquí se leen.
// ---------------------------------------------------------------------------
export const propuestas = () => estado.propuestas ?? [];
export const propuesta = (id) => propuestas().find((p) => p.id === id) ?? null;
export const votosDe = (propuestaId) => (estado.propuestasVotos ?? []).filter((v) => v.propuesta_id === propuestaId);
/** La propuesta por la que entró alguien (si entró así). */
export const propuestaDe = (usuarioId) => {
  const u = usuario(usuarioId);
  return (u?.propuesta_id && propuesta(u.propuesta_id)) || propuestas().find((p) => p.usuario_id === usuarioId) || null;
};

async function rpcPropuestas(fn, cuerpo, sinRed) {
  try {
    const r = await api(`rpc/${fn}`, cuerpo);
    if (r?.ok) await refrescar();
    return r ?? { ok: false, error: 'No ha contestado nadie.' };
  } catch {
    return { ok: false, error: sinRed };
  }
}
/** Proponer a alguien. → { ok, error? } */
export const proponer = (autorId, { nombre, deQue, motivo, plataformas }) => rpcPropuestas('proponer',
  { p_autor: autorId, p_nombre: nombre, p_de_que: deQue || null, p_motivo: motivo, p_plataformas: plataformas ?? [] },
  'Sin conexión. La propuesta no ha salido.');
/** Votar a favor / en contra (con comentario) o quitar el voto (voto null). */
export const votarPropuesta = (usuarioId, propuestaId, voto, comentario = null) => rpcPropuestas('votar_propuesta',
  { p_usuario: usuarioId, p_propuesta: propuestaId, p_voto: voto, p_comentario: comentario || null },
  'Sin conexión. El voto no ha llegado a la urna.');

// ---------------------------------------------------------------------------
// Apelaciones (migración 038). El difunto no tiene datos cargados: va directo al servidor
// con su código (hash). Lo del admin, por la función admin (js/apelaciones.js).
// ---------------------------------------------------------------------------
export const apelaciones = () => estado.apelaciones ?? [];
export const apelacionesDe = (usuarioId) => apelaciones().filter((a) => a.usuario_id === usuarioId);
export const apelacionesPendientes = () => apelaciones().filter((a) => a.estado === 'pendiente');

/** Lo que ve un expulsado de sí mismo: con su hash, todo; con su id, lo público. */
export async function estadoDifunto({ hash = null, id = null, dispositivo = null }) {
  try {
    return (await api('rpc/estado_difunto', { p_hash: hash, p_usuario: hash ? null : id, p_dispositivo: dispositivo })) ?? { ok: false, codigo: 'red' };
  } catch {
    return { ok: false, codigo: 'red', error: 'Sin conexión con el más allá.' };
  }
}
/** Apelar (solo con el código válido). → { ok, error?, desde? } */
export async function apelar(hash, texto) {
  try {
    return (await api('rpc/apelar', { p_hash: hash, p_texto: texto })) ?? { ok: false, error: 'No ha contestado nadie.' };
  } catch {
    return { ok: false, error: 'Sin conexión. La apelación se ha quedado en el limbo.' };
  }
}

// ---------------------------------------------------------------------------
// Eventos destacados (migración 039). La lógica (activos, porra, veredicto...) está en
// js/eventos.js; aquí, leer y escribir.
// ---------------------------------------------------------------------------
export const eventos = () => estado.eventos ?? [];
export const evento = (id) => eventos().find((e) => e.id === id) ?? null;
export const categoriasDe = (eventoId) => (estado.eventosCategorias ?? []).filter((c) => c.evento_id === eventoId).sort((a, b) => a.orden - b.orden);
export const categoriaEvento = (id) => (estado.eventosCategorias ?? []).find((c) => c.id === id) ?? null;
export const nominadosDe = (categoriaId) => (estado.eventosNominados ?? []).filter((n) => n.categoria_id === categoriaId).sort((a, b) => a.orden - b.orden);
export const nominado = (id) => (estado.eventosNominados ?? []).find((n) => n.id === id) ?? null;
export const nominacionesDeJuego = (igdbId) => (estado.eventosNominados ?? []).filter((n) => n.juego_id != null && Number(n.juego_id) === Number(igdbId));
export const eleccionesDe = (categoriaId) => (estado.eventosElecciones ?? []).filter((x) => x.categoria_id === categoriaId);
export const votadoEn = (eventoId) => (estado.eventosVotado ?? []).filter((x) => x.evento_id === eventoId);

/** Mi voto o mi pronóstico en una categoría (nominadoId null = quitarlo). */
export function elegirEnEvento(usuarioId, categoriaId, tipo, nominadoId, onError) {
  const clave = (x) => x.categoria_id === categoriaId && x.usuario_id === usuarioId && x.tipo === tipo;
  const fila = { categoria_id: categoriaId, usuario_id: usuarioId, tipo, nominado_id: nominadoId, actualizado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => { s.eventosElecciones = (s.eventosElecciones ?? []).filter((x) => !clave(x)).concat(nominadoId ? [fila] : []); },
    async (sb) => {
      if (nominadoId) comprobar(await sb.from('eventos_elecciones').upsert(fila, { onConflict: 'categoria_id,usuario_id,tipo' }));
      else comprobar(await sb.from('eventos_elecciones').delete().match({ categoria_id: categoriaId, usuario_id: usuarioId, tipo }));
    },
    onError,
    'No se ha podido guardar (¿ha empezado ya la gala?). Se ha deshecho el cambio.',
  );
}

/** "Ya he votado en la oficial". */
export function marcarVotadoEvento(eventoId, usuarioId, votado, onError) {
  const fila = { evento_id: eventoId, usuario_id: usuarioId, votado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => { s.eventosVotado = (s.eventosVotado ?? []).filter((x) => !(x.evento_id === eventoId && x.usuario_id === usuarioId)).concat(votado ? [fila] : []); },
    async (sb) => {
      if (votado) comprobar(await sb.from('eventos_votado').upsert(fila, { onConflict: 'evento_id,usuario_id' }));
      else comprobar(await sb.from('eventos_votado').delete().match({ evento_id: eventoId, usuario_id: usuarioId }));
    },
    onError,
  );
}

// Lo del admin. Tablas: eventos, eventos_categorias, eventos_nominados.
const TABLA_EVENTOS = { eventos: 'eventos', eventosCategorias: 'eventos_categorias', eventosNominados: 'eventos_nominados' };
/** Cambiar una fila (optimista): clave = 'eventos' | 'eventosCategorias' | 'eventosNominados'. */
export function editarEvento(clave, id, cambios, onError) {
  return escribirOptimista(
    (s) => { s[clave] = (s[clave] ?? []).map((x) => (x.id === id ? { ...x, ...cambios } : x)); },
    async (sb) => { comprobar(await sb.from(TABLA_EVENTOS[clave]).update(cambios).eq('id', id)); },
    onError,
  );
}
/** Varias categorías a la vez (incluir o quitar en bloque). */
export function editarCategorias(cambiosPorId, onError) {
  return escribirOptimista(
    (s) => { s.eventosCategorias = (s.eventosCategorias ?? []).map((c) => (cambiosPorId.has(c.id) ? { ...c, ...cambiosPorId.get(c.id) } : c)); },
    async (sb) => {
      const r = await Promise.all([...cambiosPorId].map(([id, cambios]) => sb.from('eventos_categorias').update(cambios).eq('id', id)));
      r.forEach(comprobar);
    },
    onError,
  );
}
/** Crear una fila (espera al servidor y refresca). → la fila o null. */
export async function crearEnEvento(clave, fila, onError) {
  try {
    const sb = await cliente();
    const r = comprobar(await sb.from(TABLA_EVENTOS[clave]).insert(fila).select().single());
    await refrescarYa();
    return r.data;
  } catch (e) {
    console.warn('[datos] Evento sin crear:', e?.message || e);
    onError?.('No se ha podido crear.');
    return null;
  }
}
/** Borrar una fila (espera al servidor y refresca). */
export async function borrarEnEvento(clave, id, onError) {
  try {
    const sb = await cliente();
    comprobar(await sb.from(TABLA_EVENTOS[clave]).delete().eq('id', id));
    await refrescarYa();
    return true;
  } catch (e) {
    console.warn('[datos] Evento sin borrar:', e?.message || e);
    onError?.('No se ha podido borrar.');
    return false;
  }
}

// ---------------------------------------------------------------------------
// Notificaciones (migración 040). La lógica (textos, resumen, centro) está en js/avisos.js.
// ---------------------------------------------------------------------------
// El aviso agrupado de CP ("Novedades en CP") solo existe para quien tiene CP activado.
export const notificaciones = () => (estado.notificaciones ?? []).filter((n) => (!['cp', 'cp_ratos'].includes(n.tipo) || usuario(n.usuario_id)?.cp_activo === true) && !(n.tipo === 'cp_invita' && n.datos?.descartada));
/** Descartar el aviso "te propone un pacto en CP" (lo propuesto sigue pendiente, sin más avisos). */
export function descartarInvitacion(usuarioId, id, onError) {
  return escribirOptimista(
    (s) => { s.notificaciones = (s.notificaciones ?? []).map((n) => (n.id === id ? { ...n, leida: true, en_resumen: true, datos: { ...n.datos, descartada: true } } : n)); },
    async () => { await api('rpc/cp_descartar_invitacion', { p_usuario: usuarioId, p_id: id }); },
    onError,
    'No se ha podido descartar.',
  );
}
/** Marcar leídas (ids o todas) o, con resumen, solo "ya salió en el resumen al entrar". */
export function marcarAvisos(usuarioId, ids = null, { resumen = false } = {}, onError) {
  const toca = (n) => n.usuario_id === usuarioId && (!ids || ids.includes(n.id));
  return escribirOptimista(
    (s) => { s.notificaciones = (s.notificaciones ?? []).map((n) => (toca(n) ? { ...n, en_resumen: true, leida: resumen ? n.leida : true } : n)); },
    async () => { await api('rpc/marcar_avisos', { p_usuario: usuarioId, p_ids: ids, p_resumen: resumen }); },
    onError,
    'No se ha podido marcar. Se ha deshecho el cambio.',
  );
}

export async function subirImagenColumna(ruta, blob) {
  const sb = await cliente();
  const r = await sb.storage.from('columnas').upload(ruta, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
  if (r.error) throw r.error;
  return sb.storage.from('columnas').getPublicUrl(ruta).data.publicUrl;
}

/** Plataformas de una valoración ("PS5", "PC"...): la lista nueva o, si es antigua, la única que tenía. */
export const plataformasDe = (v) => (v?.plataformas?.length ? v.plataformas : v?.plataforma ? [v.plataforma] : []);

/** Juego principal de un juego (el mismo si no está fusionado con otro). */
export const canonico = (igdbId) => indices.canon(igdbId);
/** Versiones fusionadas con este principal. */
export const aliasDe = (principalId) => (estado.alias ?? []).filter((x) => Number(x.principal_id) === Number(principalId)).map((x) => Number(x.alias_id));
/** Todas las valoraciones contando las versiones fusionadas como un solo juego. */
export const valoracionesEfectivas = () => indices.vals;
export const valoracionesDeJuego = (igdbId) => indices.porJuego.get(canonico(igdbId)) ?? [];
export const miValoracion = (usuarioId, igdbId) =>
  valoracionesDeJuego(igdbId).find((v) => v.usuario_id === usuarioId) ?? null;
/** ¿Este usuario dijo que A y B no son el mismo juego? */
export const fusionRechazada = (usuarioId, a, b) => {
  const [x, y] = [Number(a), Number(b)].sort((m, n) => m - n);
  return (estado.rechazadas ?? []).some((r) => r.usuario_id === usuarioId && Number(r.juego_a) === x && Number(r.juego_b) === y);
};
/** Colecciones sugeridas que alguien rechazó ("No, son distintos"): Map(colección de IGDB → fila). Tabla sagas_usuario. */
export const coleccionesRechazadasDe = (usuarioId) => new Map((estado.sugRechazadas ?? []).filter((x) => x.usuario_id === usuarioId).map((x) => [Number(x.coleccion_id), x]));

// ---------------------------------------------------------------------------
// PlayStation
// ---------------------------------------------------------------------------
/** Juego de IGDB de una fila de la biblioteca (o null si está sin emparejar). */
export function igdbDeBiblioteca(fila) {
  return idDeFila(fila, indices.psnIgdb, indices.canon);
}
export const emparejamiento = (psnTitleId) => indices.psnIgdb.get(psnTitleId) ?? null;
export const bibliotecaDe = (uid) => indices.bibUsuario.get(uid) ?? [];
export const bibliotecaDeJuego = (igdbId) => indices.bibJuego.get(Number(igdbId)) ?? [];
export const filaBiblioteca = (psnTitleId) => (estado.biblioteca ?? []).find((b) => b.psn_title_id === psnTitleId) ?? null;

/** Métricas del grupo para un juego. */
/**
 * Valoraciones de un juego con las heredadas de su colección (regla 1): quien valoró la
 * colección y NO tiene valoración propia de este juego sale con la de la colección
 * (calculada, no copiada: si cambia la de la colección, cambia aquí). La propia manda.
 * Las heredadas llevan heredada: { coleccionId, nombre }.
 */
export function valoracionesConHeredadas(igdbId) {
  const id = canonico(igdbId);
  const propias = valoracionesDeJuego(id);
  const sg = coleccionDeJuego(id);
  if (!sg) return propias;
  const con = new Set(propias.map((v) => v.usuario_id));
  const heredadas = valoracionesDeColeccion(sg.id)
    .filter((v) => !con.has(v.usuario_id))
    .map((v) => ({ ...v, id: `coleccion:${v.id}`, juego_id: id, plataformas: null, heredada: { coleccionId: sg.id, nombre: sg.nombre } }));
  return [...propias, ...heredadas];
}

export function statsJuego(igdbId) {
  const vals = valoracionesConHeredadas(igdbId).filter((v) => indices.usuarios.size === 0 || indices.usuarios.has(v.usuario_id));
  return {
    ...mediaGrupo(vals),                 // media, letra, votos
    recomendacion: recomendacionGrupo(vals),
    reparto: repartoLetras(vals),
    desviacion: desviacionTipica(vals),
    jugadores: vals.filter((v) => v.estado !== 'pendiente').length,
    valoraciones: vals,
  };
}

/** Recuerda en memoria los juegos que salen en Buscar (no se guardan en la tabla). */
export function recordarParciales(lista) {
  for (const j of lista || []) {
    const id = Number(j.igdb_id);
    if (!indices.juegos.has(id)) parciales.set(id, { ...parciales.get(id), ...j });
  }
}

/** Guarda o actualiza un juego completo en memoria (tras pedir su ficha a IGDB). */
export function recordarJuego(fila) {
  const id = Number(fila.igdb_id);
  const i = estado.juegos.findIndex((j) => Number(j.igdb_id) === id);
  if (i >= 0) estado.juegos[i] = { ...estado.juegos[i], ...fila };
  else estado.juegos.push(fila);
  parciales.delete(id);
  indices = construirIndices(estado);
  guardarCache();
  avisar();
}

// ---------------------------------------------------------------------------
// Escrituras optimistas
// ---------------------------------------------------------------------------
/**
 * Aplica un cambio en memoria al momento, guarda por detrás y, si falla,
 * vuelve al estado anterior y avisa.
 * @param {(estado)=>void} aplicar  cambia estado.* (sustituyendo arrays, sin mutar filas)
 * @param {(sb)=>Promise<void>} guardar  lanza error si algo falla
 * @param {(msg:string)=>void} [onError]
 */
async function escribirOptimista(aplicar, guardar, onError, mensajeError = 'No se ha podido guardar. Se ha deshecho el cambio.') {
  const copia = {
    valoraciones: estado.valoraciones, actividad: estado.actividad, juegos: estado.juegos, usuarios: estado.usuarios,
    psnIgdb: estado.psnIgdb, biblioteca: estado.biblioteca, alias: estado.alias, rechazadas: estado.rechazadas, sugRechazadas: estado.sugRechazadas,
    horasExtra: estado.horasExtra, cuentas: estado.cuentas, avisos: estado.avisos,
    coleccionesG: estado.coleccionesG, coleccionesJuegos: estado.coleccionesJuegos, valColecciones: estado.valColecciones,
    sagas: estado.sagas, sagasJuegos: estado.sagasJuegos, columnas: estado.columnas, entradas: estado.entradas, lecturas: estado.lecturas,
    horasAjustes: estado.horasAjustes,
    horasEstimadas: estado.horasEstimadas,
    celebracionesVistas: estado.celebracionesVistas,
    reacciones: estado.reacciones, comentarios: estado.comentarios,
    insignias: estado.insignias, insigniasGrupo: estado.insigniasGrupo,
    eventos: estado.eventos, eventosCategorias: estado.eventosCategorias, eventosNominados: estado.eventosNominados,
    eventosElecciones: estado.eventosElecciones, eventosVotado: estado.eventosVotado,
    notificaciones: estado.notificaciones,
    encuestasVotos: estado.encuestasVotos,
    recomendaciones: estado.recomendaciones,
  };
  escriturasEnCurso++;
  aplicar(estado);
  indices = construirIndices(estado);
  avisar();
  try {
    const sb = await cliente();
    await guardar(sb);
    guardarCache();
    return true;
  } catch (e) {
    console.warn('[datos] Escritura fallida:', e?.message || e);
    Object.assign(estado, copia);
    indices = construirIndices(estado);
    avisar();
    onError?.(mensajeError);
    return false;
  } finally {
    escriturasEnCurso--;
    if (!escriturasEnCurso && refrescoAplazado) {
      refrescoAplazado = false;
      refrescar();
    }
  }
}

const comprobar = (r) => { if (r?.error) throw r.error; return r; };

const TIPO_POR_ESTADO = { jugando: 'empezo', completado: 'completo', abandonado: 'abandono', pendiente: 'pendiente' };
const DIAS_PARA_CELEBRAR = 2;

/** Columnas de la tabla juegos a partir de lo que se sepa del juego. */
function filaJuego(j) {
  return {
    igdb_id: Number(j.igdb_id),
    nombre: j.nombre,
    slug: j.slug ?? null,
    cover_id: j.cover_id ?? null,
    anio: j.anio ?? null,
    plataformas: j.plataformas ?? [],
    desarrolladora: j.desarrolladora ?? null,
    generos: j.generos ?? [],
    resumen: j.resumen ?? null,
  };
}

/**
 * Crea o actualiza mi valoración de un juego (y su entrada en la actividad).
 * @param {{usuarioId:string, igdbId:number, estado:string, nota:number|null, recomendado:boolean|null, plataforma:string|null, resena:string|null, horas?:number|null}} v
 */
export function guardarValoracion(v, onError) {
  const id = canonico(v.igdbId);
  const antes = miValoracion(v.usuarioId, id);
  // La valoración se queda en la versión que jugó cada uno (cuenta en el principal):
  // la que ya tenía o, si es nueva y se valoró desde una versión, esa versión.
  const pedido = Number(v.igdbId);
  const destino = antes ? Number(antes.juego_origen ?? antes.juego_id) : (pedido !== id && aliasDe(id).includes(pedido) ? pedido : id);
  // Restos en otras versiones del mismo juego (no debería haber): fuera.
  const grupo = [id, ...aliasDe(id)];
  const sobran = estado.valoraciones.filter((x) => x.usuario_id === v.usuarioId && grupo.includes(Number(x.juego_id)) && Number(x.juego_id) !== destino).map((x) => x.id);
  const ahora = new Date().toISOString();
  const pendiente = v.estado === 'pendiente';
  // "Rejugando" no es un estado aparte: sigue Completado (no se pierde) y vuelve a estar en
  // juego. Deja la marca "Rejugado" (sí/no, sin contar vueltas), que se puede quitar a mano.
  const eraRejugando = antes?.estado === 'completado' && antes.rejugando === true;
  const rejugando = v.estado === 'rejugando';
  const estadoFinal = rejugando ? 'completado' : v.estado;
  const rejugado = rejugando || (typeof v.rejugado === 'boolean' ? v.rejugado : antes?.rejugado === true || eraRejugando);
  const enJuego = estadoFinal === 'jugando' || rejugando;
  const estabaEnJuego = antes?.estado === 'jugando' || eraRejugando;
  const fila = {
    id: antes?.id ?? crypto.randomUUID(),
    usuario_id: v.usuarioId,
    juego_id: destino,
    estado: estadoFinal,
    rejugado,
    rejugando,
    jugando_desde: enJuego ? (estabaEnJuego ? antes.jugando_desde ?? antes.actualizado_en ?? ahora : ahora) : null,
    nota: pendiente ? null : redondear(v.nota),
    recomendado: pendiente ? null : (v.recomendado ?? null),
    plataformas: (v.plataformas ?? []).length ? [...new Set(v.plataformas)] : null,
    resena: (v.resena || '').trim() || null,
    // ¿Cuenta en mi tier list y los rankings? Por defecto sí, salvo en juegos sin final.
    cuenta_ranking: typeof v.cuentaRanking === 'boolean' ? v.cuentaRanking
      : typeof antes?.cuenta_ranking === 'boolean' ? antes.cuenta_ranking : !esOnline(id),
    // "Lo jugué hace mucho": fuera de lo que falta por valorar. Ponerle nota lo quita.
    hace_mucho: typeof v.haceMucho === 'boolean' ? v.haceMucho : (v.nota != null && !pendiente ? false : antes?.hace_mucho === true),
    creado_en: antes?.creado_en ?? ahora,
    actualizado_en: ahora,
  };

  // ¿Qué se cuenta en la actividad?
  let tipo = null;
  if (!antes || antes.estado !== fila.estado) tipo = TIPO_POR_ESTADO[fila.estado];
  else if (fila.rejugando && !eraRejugando) tipo = 'rejuega';            // ha vuelto a jugarlo
  else if (eraRejugando && !fila.rejugando) tipo = 'completo';           // otra vuelta completada
  else if (redondear(antes.nota) !== fila.nota || (antes.recomendado ?? null) !== fila.recomendado || (antes.resena || null) !== fila.resena) tipo = 'valoro';

  let act = null;
  let actualizarAct = false;
  if (tipo) {
    const reciente = estado.actividad.find((a) =>
      a.usuario_id === v.usuarioId && Number(a.juego_id) === id && Date.now() - new Date(a.creado_en).getTime() < VENTANA_ACTIVIDAD_MS);
    const comun = { nota: fila.nota, recomendado: fila.recomendado, texto: fila.resena, creado_en: ahora };
    // Celebración para los demás: solo si lo tenía en juego DE VERDAD (al menos 2 días), no
    // al ordenar el catálogo de golpe (pendiente → completado, cambios en lote...).
    const desde = estabaEnJuego ? new Date(antes.jugando_desde ?? antes.actualizado_en ?? ahora).getTime() : null;
    const celebrar = tipo === 'completo' && desde != null && Date.now() - desde >= DIAS_PARA_CELEBRAR * 86400000;
    const extra = tipo === 'completo' ? { rejugado: eraRejugando, celebrar } : {};
    if (reciente) {
      // Mismo juego hace menos de 10 min: se actualiza esa entrada.
      // Si ahora solo cambia la nota o la reseña, se conserva lo que contaba (completó, empezó...).
      act = { ...reciente, ...comun, tipo: tipo === 'valoro' ? reciente.tipo : tipo, ...(tipo === 'valoro' ? {} : { rejugado: !!extra.rejugado, celebrar: !!extra.celebrar }) };
      actualizarAct = true;
    } else {
      act = { id: crypto.randomUUID(), usuario_id: v.usuarioId, juego_id: id, tipo, ...comun, ...extra };
    }
  }

  const conocido = juegoConocido(id);
  const faltaJuego = !juego(id) && conocido;

  return escribirOptimista(
    (s) => {
      if (faltaJuego) s.juegos = [...s.juegos, filaJuego(conocido)];
      s.valoraciones = [...s.valoraciones.filter((x) => x.id !== fila.id && !sobran.includes(x.id)), fila];
      if (act) s.actividad = [act, ...s.actividad.filter((x) => x.id !== act.id)];
    },
    async (sb) => {
      // La valoración apunta a juegos: el juego tiene que existir antes.
      if (faltaJuego) {
        comprobar(await sb.from('juegos').upsert(filaJuego(conocido), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      }
      comprobar(await sb.from('valoraciones').upsert(fila, { onConflict: 'usuario_id,juego_id' }));
      if (sobran.length) comprobar(await sb.from('valoraciones').delete().in('id', sobran));
      if (act) {
        if (actualizarAct) {
          const { id: idAct, ...cambios } = act;
          comprobar(await sb.from('actividad').update(cambios).eq('id', idAct));
        } else {
          comprobar(await sb.from('actividad').insert(act));
        }
      }
    },
    onError,
  );
}

/** Recomendar un juego a una o varias personas: filas { id, de, para, juego_id, mensaje }. */
export function recomendar(filas, onError) {
  const conocido = juegoConocido(filas[0].juego_id);
  const faltaJuego = conocido && !juego(filas[0].juego_id);
  const ahora = new Date().toISOString();
  return escribirOptimista(
    (s) => {
      if (faltaJuego) s.juegos = [...s.juegos, filaJuego(conocido)];
      s.recomendaciones = [...(s.recomendaciones ?? []), ...filas.map((f) => ({ ...f, respuesta: null, creado_en: ahora }))];
    },
    async (sb) => {
      if (faltaJuego) comprobar(await sb.from('juegos').upsert(filaJuego(conocido), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('recomendaciones').upsert(filas, { onConflict: 'de,para,juego_id', ignoreDuplicates: true }));
    },
    onError,
    'No se ha podido recomendar. Se ha deshecho el cambio.',
  );
}
export function responderRecomendacion(id, respuesta, onError) {
  return escribirOptimista(
    (s) => { s.recomendaciones = (s.recomendaciones ?? []).map((r) => (r.id === id ? { ...r, respuesta } : r)); },
    async (sb) => { comprobar(await sb.from('recomendaciones').update({ respuesta }).eq('id', id)); },
    onError,
    'No se ha podido responder. Se ha deshecho el cambio.',
  );
}

/** Cambia datos de un usuario (su color de acento, su foto...). */
export function actualizarUsuario(id, cambios, onError, mensajeError = 'No se ha podido guardar el color. Se ha deshecho el cambio.') {
  return escribirOptimista(
    (s) => { s.usuarios = s.usuarios.map((u) => (u.id === id ? { ...u, ...cambios } : u)); },
    async (sb) => { comprobar(await sb.from('usuarios').update(cambios).eq('id', id)); },
    onError,
    mensajeError,
  );
}

/**
 * Guarda el color dominante de la portada de un juego (se calcula una sola vez).
 * Sin avisos: si falla, se volverá a calcular otro día.
 */
export async function guardarColorDominante(igdbId, hex) {
  const id = Number(igdbId);
  const j = juego(id);
  if (!j || !('color_dominante' in j) || j.color_dominante === hex) return;
  estado.juegos = estado.juegos.map((x) => (Number(x.igdb_id) === id ? { ...x, color_dominante: hex } : x));
  indices = construirIndices(estado);
  guardarCache();
  try {
    const sb = await cliente();
    const r = await sb.from('juegos').update({ color_dominante: hex }).eq('igdb_id', id);
    if (r.error) throw r.error;
  } catch (e) {
    console.info('[datos] Color dominante sin guardar:', e?.message || e);
  }
}

/** ¿Juego sin final (online, competitivo...)? Lo marca el admin; lo manual manda sobre lo automático. */
export const esOnline = (igdbId) => juego(igdbId)?.es_online === true;

/** Marca o desmarca un juego como online / sin final (para todo el grupo). */
export function marcarOnline(igdbId, valor, onError) {
  const id = Number(igdbId);
  const cambios = { es_online: !!valor, es_online_manual: !!valor };
  return escribirOptimista(
    (s) => { s.juegos = s.juegos.map((x) => (Number(x.igdb_id) === id ? { ...x, ...cambios } : x)); },
    async (sb) => { comprobar(await sb.from('juegos').update(cambios).eq('igdb_id', id)); },
    onError,
    'No se ha podido cambiar. Se ha deshecho el cambio.',
  );
}

/**
 * Horas extra a mano (plataformas o cuentas que no se sincronizan) de un usuario en un
 * juego. null o 0 = quitarlas. La sincronización nunca las toca.
 */
export function guardarHorasExtra(usuarioId, igdbId, horas, onError) {
  const id = canonico(igdbId);
  const valor = horas != null && horas > 0 ? Math.round(horas * 10) / 10 : null;
  const fila = valor ? { usuario_id: usuarioId, juego_id: id, horas: valor, actualizado_en: new Date().toISOString() } : null;
  const conocido = juegoConocido(id);
  const faltaJuego = !juego(id) && conocido;
  return escribirOptimista(
    (s) => {
      if (faltaJuego) s.juegos = [...s.juegos, filaJuego(conocido)];
      s.horasExtra = [...(s.horasExtra ?? []).filter((h) => !(h.usuario_id === usuarioId && canonico(h.juego_id) === id)), ...(fila ? [fila] : [])];
    },
    async (sb) => {
      if (faltaJuego) comprobar(await sb.from('juegos').upsert(filaJuego(conocido), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      const ids = [id, ...aliasDe(id)];
      comprobar(await sb.from('horas_extra').delete().eq('usuario_id', usuarioId).in('juego_id', ids));
      if (fila) comprobar(await sb.from('horas_extra').insert(fila));
    },
    onError,
    'No se han podido guardar las horas. Se ha deshecho el cambio.',
  );
}

/** Etiqueta de una cuenta de plataforma ("Cuenta principal", "Cuenta 2"...). */
export function cambiarEtiqueta(cuentaId, etiqueta, onError) {
  const valor = String(etiqueta ?? '').trim().slice(0, 40) || null;
  return escribirOptimista(
    (s) => { s.cuentas = (s.cuentas ?? []).map((c) => (c.id === cuentaId ? { ...c, etiqueta: valor } : c)); },
    async (sb) => { comprobar(await sb.from('cuentas_plataforma').update({ etiqueta: valor }).eq('id', cuentaId)); },
    onError,
    'No se ha podido guardar la etiqueta.',
  );
}

/** "Mis juegos" (true) o "Probados" (false) a mano; null = lo decide el umbral. */
export function ponerEnMisJuegos(usuarioId, psnTitleIds, valor, onError) {
  const ids = new Set(psnTitleIds);
  const cambios = { en_mis_juegos: valor, por_revisar: false };
  return escribirOptimista(
    (s) => { s.biblioteca = (s.biblioteca ?? []).map((b) => (b.usuario_id === usuarioId && ids.has(b.psn_title_id) ? { ...b, ...cambios } : b)); },
    async (sb) => { comprobar(await sb.from('biblioteca').update(cambios).eq('usuario_id', usuarioId).in('psn_title_id', [...ids])); },
    onError,
    'No se ha podido guardar. Se ha deshecho el cambio.',
  );
}

/** Interruptor "Incluir juegos de PC detectados" (Xbox): también muestra u oculta los que ya hay. */
export function cambiarIncluirPc(usuarioId, incluir, onError) {
  return escribirOptimista(
    (s) => {
      s.usuarios = s.usuarios.map((u) => (u.id === usuarioId ? { ...u, xbox_incluir_pc: incluir } : u));
      s.biblioteca = (s.biblioteca ?? []).map((b) => (b.usuario_id === usuarioId && b.detectado && b.oculto_usuario == null ? { ...b, oculto: !incluir } : b));
    },
    async (sb) => {
      comprobar(await sb.from('usuarios').update({ xbox_incluir_pc: incluir }).eq('id', usuarioId));
      comprobar(await sb.from('biblioteca').update({ oculto: !incluir }).eq('usuario_id', usuarioId).eq('detectado', true).is('oculto_usuario', null));
    },
    onError,
    'No se ha podido cambiar. Se ha deshecho.',
  );
}

/** Oculta (o vuelve a mostrar) entradas de mi biblioteca de PSN. */
export function ocultarBiblioteca(usuarioId, psnTitleIds, oculto, onError) {
  const ids = new Set(psnTitleIds);
  // Con la migración 006 se guarda que lo decidió el usuario (la sincronización lo respeta).
  const con006 = (estado.biblioteca ?? []).some((b) => 'oculto_usuario' in b);
  const cambios = con006 ? { oculto, oculto_usuario: oculto, por_revisar: false } : { oculto };
  return escribirOptimista(
    (s) => {
      s.biblioteca = (s.biblioteca ?? []).map((b) => (b.usuario_id === usuarioId && ids.has(b.psn_title_id) ? { ...b, ...cambios } : b));
    },
    async (sb) => {
      comprobar(await sb.from('biblioteca').update(cambios).eq('usuario_id', usuarioId).in('psn_title_id', [...ids]));
    },
    onError,
    'No se ha podido guardar. Se ha deshecho el cambio.',
  );
}

/**
 * Empareja a mano un título de PSN con un juego de IGDB (vale para todo el grupo).
 * @param {string} psnTitleId
 * @param {object} juegoElegido juego de IGDB (de Buscar o de la tabla)
 */
export async function emparejarPsn(psnTitleId, juegoElegido, onError) {
  const ok = await guardarEmparejamiento(psnTitleId, juegoElegido, null);
  if (ok) { quitarPendiente(psnTitleId); return true; }
  // No se ha podido guardar (sin conexión, fallo del servidor): la decisión NO se pierde.
  // Se apunta en este dispositivo y se vuelve a intentar sola al tener datos del servidor.
  apuntarPendiente(psnTitleId, juegoElegido);
  onError?.('No se ha podido guardar el emparejamiento. Lo guardaremos solo en cuanto haya conexión.');
  return false;
}

// Emparejamientos elegidos que no se pudieron guardar (se reintentan solos).
const CLAVE_PENDIENTES = 'cvj.emparejar.pendientes';
function leerPendientes() {
  try { const l = JSON.parse(localStorage.getItem(CLAVE_PENDIENTES) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
function escribirPendientes(l) {
  try { if (l.length) localStorage.setItem(CLAVE_PENDIENTES, JSON.stringify(l)); else localStorage.removeItem(CLAVE_PENDIENTES); } catch { /* nada */ }
}
function apuntarPendiente(psnTitleId, j) {
  escribirPendientes([...leerPendientes().filter((x) => x.titulo !== psnTitleId), { titulo: psnTitleId, juego: filaJuego(j), en: new Date().toISOString() }]);
}
function quitarPendiente(psnTitleId) {
  const l = leerPendientes();
  if (l.some((x) => x.titulo === psnTitleId)) escribirPendientes(l.filter((x) => x.titulo !== psnTitleId));
}
export const emparejamientosPendientes = () => leerPendientes();
let reintentando = false;
/** Tras llegar datos del servidor: guardar lo que quedó pendiente. → cuántos se han guardado. */
export async function reintentarPendientes() {
  if (reintentando) return 0;
  reintentando = true;
  let hechos = 0;
  try {
    for (const p of leerPendientes()) {
      const actual = emparejamiento(p.titulo);
      // Si ya está confirmado con ese juego (se guardó desde otro dispositivo), nada que hacer.
      if (actual?.confirmado && Number(actual.igdb_id) === Number(p.juego.igdb_id)) { quitarPendiente(p.titulo); continue; }
      if (await guardarEmparejamiento(p.titulo, p.juego, null)) { quitarPendiente(p.titulo); hechos++; }
      else break; // sigue sin conexión: se probará en el siguiente refresco
    }
  } finally { reintentando = false; }
  return hechos;
}

function guardarEmparejamiento(psnTitleId, juegoElegido, onError) {
  const id = Number(juegoElegido.igdb_id);
  const con006 = (estado.psnIgdb ?? []).some((x) => 'tipo' in x);
  const fila = {
    psn_title_id: psnTitleId,
    igdb_id: id,
    confirmado: true,
    nombre_psn: filaBiblioteca(psnTitleId)?.nombre_psn ?? null,
    actualizado_en: new Date().toISOString(),
    ...(con006 ? { tipo: 'juego', juegos: null, confianza: 100, propuesta_id: null } : {}),
  };
  const faltaJuego = !juego(id);
  const yo = (estado.biblioteca ?? []).find((b) => b.psn_title_id === psnTitleId && 'por_revisar' in b)?.usuario_id;
  return escribirOptimista(
    (s) => {
      if (faltaJuego) s.juegos = [...s.juegos, filaJuego(juegoElegido)];
      s.psnIgdb = [...(s.psnIgdb ?? []).filter((x) => x.psn_title_id !== psnTitleId), fila];
      s.biblioteca = (s.biblioteca ?? []).map((b) => (b.psn_title_id === psnTitleId && 'por_revisar' in b ? { ...b, por_revisar: false } : b));
    },
    async (sb) => {
      if (faltaJuego) comprobar(await sb.from('juegos').upsert(filaJuego(juegoElegido), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('psn_igdb').upsert(fila, { onConflict: 'psn_title_id' }));
      if (yo) comprobar(await sb.from('biblioteca').update({ por_revisar: false }).eq('psn_title_id', psnTitleId));
    },
    onError,
    'No se ha podido guardar el emparejamiento. Se ha deshecho.',
  );
}

/**
 * "Revisa tu biblioteca" → Confirmar: lo propuesto queda confirmado a mano (para todo
 * el grupo, y la sincronización ya no lo toca) y deja de estar por revisar.
 * @param {{ titulo: string, igdbId: number|null, tipo: string, juegos?: number[]|null }[]} items
 */
export function confirmarRevision(usuarioId, items, onError) {
  const ahora = new Date().toISOString();
  const filas = items.filter((x) => x.tipo === 'coleccion' || x.igdbId != null).map((x) => ({
    psn_title_id: x.titulo,
    igdb_id: x.tipo === 'coleccion' ? (x.igdbId ?? null) : x.igdbId,
    confirmado: true,
    nombre_psn: filaBiblioteca(x.titulo)?.nombre_psn ?? null,
    tipo: x.tipo,
    juegos: x.juegos ?? null,
    confianza: 100,
    propuesta_id: null,
    actualizado_en: ahora,
  }));
  const titulos = new Set(items.map((x) => x.titulo));
  return escribirOptimista(
    (s) => {
      const nuevas = new Map(filas.map((f) => [f.psn_title_id, f]));
      s.psnIgdb = (s.psnIgdb ?? []).filter((x) => !nuevas.has(x.psn_title_id)).concat(filas);
      s.biblioteca = (s.biblioteca ?? []).map((b) => (b.usuario_id === usuarioId && titulos.has(b.psn_title_id) ? { ...b, por_revisar: false } : b));
    },
    async (sb) => {
      if (filas.length) comprobar(await sb.from('psn_igdb').upsert(filas, { onConflict: 'psn_title_id' }));
      comprobar(await sb.from('biblioteca').update({ por_revisar: false }).eq('usuario_id', usuarioId).in('psn_title_id', [...titulos]));
    },
    onError,
    'No se ha podido confirmar. Se ha deshecho el cambio.',
  );
}

/**
 * Fusiona dos versiones del mismo juego: para todo el grupo, "alias" cuenta como
 * "principal" (si alguno ya era parte de una fusión, se respeta la que había). Mi
 * valoración queda una sola, en el principal, con la nota elegida.
 * @param {{ usuarioId, principal, alias, notaDe: 'principal'|'alias' }} f
 */
export function fusionar({ usuarioId, principal, alias, notaDe = 'principal' }, onError) {
  let p = canonico(principal);
  let a = canonico(alias);
  // Si "alias" ya es el principal de otras versiones y "principal" no, se respeta el que existía.
  if (aliasDe(a).length && !aliasDe(p).length) [p, a] = [a, p];
  if (p === a) return Promise.resolve(true);
  const ahora = new Date().toISOString();
  const filaAlias = { alias_id: a, principal_id: p, creado_por: usuarioId, creado_en: ahora };
  const reapuntar = aliasDe(a); // las que apuntaban al que deja de ser principal

  // Valoraciones de este usuario en las dos versiones (sin efectivas: las de verdad).
  const deVersion = (id) => estado.valoraciones.filter((v) => v.usuario_id === usuarioId && [id, ...aliasDe(id)].includes(Number(v.juego_id)))
    .sort((x, y) => new Date(y.actualizado_en) - new Date(x.actualizado_en))[0] ?? null;
  const vp = deVersion(p);
  const va = deVersion(a);
  const base = notaDe === 'alias' ? (va ?? vp) : (vp ?? va);
  const quedan = base ? {
    ...base,
    id: vp?.id ?? crypto.randomUUID(),
    juego_id: p,
    actualizado_en: ahora,
  } : null;
  const borrar = [vp, va].filter((x) => x && x.id !== quedan?.id).map((x) => x.id);
  return escribirOptimista(
    (s) => {
      s.alias = [...(s.alias ?? []).filter((x) => Number(x.alias_id) !== a).map((x) => (reapuntar.includes(Number(x.alias_id)) ? { ...x, principal_id: p } : x)), filaAlias];
      if (quedan) s.valoraciones = [...s.valoraciones.filter((x) => x.id !== quedan.id && !borrar.includes(x.id)), quedan];
    },
    async (sb) => {
      comprobar(await sb.from('juegos_alias').upsert(filaAlias, { onConflict: 'alias_id' }));
      if (reapuntar.length) comprobar(await sb.from('juegos_alias').update({ principal_id: p }).in('alias_id', reapuntar));
      if (borrar.length) comprobar(await sb.from('valoraciones').delete().in('id', borrar));
      if (quedan) {
        // Sin columnas que ya no existen (horas y plataforma, migración 017).
        const { juego_origen: _, horas: _h, plataforma: _p, ...fila } = quedan;
        comprobar(await sb.from('valoraciones').upsert(fila, { onConflict: 'usuario_id,juego_id' }));
      }
    },
    onError,
    'No se ha podido fusionar. Se ha deshecho el cambio.',
  );
}

/** Deshace una fusión (la versión vuelve a contar por separado; las valoraciones se quedan donde están). */
export function deshacerFusion(aliasId, onError) {
  const a = Number(aliasId);
  return escribirOptimista(
    (s) => { s.alias = (s.alias ?? []).filter((x) => Number(x.alias_id) !== a); },
    async (sb) => { comprobar(await sb.from('juegos_alias').delete().eq('alias_id', a)); },
    onError,
    'No se ha podido deshacer. Se ha vuelto a como estaba.',
  );
}

/** Que los juegos existan en la tabla antes de apuntar a ellos (los conocidos solo por Buscar). */
function juegosQueFaltan(ids) {
  return ids.map((id) => (!juego(id) ? juegoConocido(id) : null)).filter(Boolean);
}

/** Crea una colección con unos juegos (que salen de la colección en la que estuvieran). Devuelve su id. */
export function crearColeccion({ nombre, juegos: ids = [], igdbColeccionId = null, usuarioId }, onError) {
  const id = crypto.randomUUID();
  const ahora = new Date().toISOString();
  const lista = [...new Set(ids.map((x) => canonico(x)))];
  const faltan = juegosQueFaltan(lista);
  const fila = { id, nombre: String(nombre).trim().slice(0, 80) || 'Colección', cover_id: null, igdb_coleccion_id: igdbColeccionId, creado_por: usuarioId, creado_en: ahora, actualizado_en: ahora };
  const filasJ = lista.map((j, i) => ({ juego_id: j, coleccion_id: id, orden: i + 1, creado_en: ahora }));
  escribirOptimista(
    (s) => {
      if (faltan.length) s.juegos = [...s.juegos, ...faltan.map(filaJuego)];
      s.coleccionesG = [...(s.coleccionesG ?? []), fila];
      s.coleccionesJuegos = [...(s.coleccionesJuegos ?? []).filter((x) => !lista.includes(canonico(x.juego_id))), ...filasJ];
    },
    async (sb) => {
      if (faltan.length) comprobar(await sb.from('juegos').upsert(faltan.map(filaJuego), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('colecciones').insert(fila));
      if (filasJ.length) comprobar(await sb.from('colecciones_juegos').upsert(filasJ, { onConflict: 'juego_id' }));
    },
    onError,
    'No se ha podido crear la colección. Se ha deshecho el cambio.',
  );
  return id;
}

/** Cambia el nombre o la portada de una colección. */
export function editarColeccion(coleccionId, cambios, onError) {
  const c = { ...cambios, actualizado_en: new Date().toISOString() };
  if ('nombre' in c) c.nombre = String(c.nombre).trim().slice(0, 80);
  if (c.nombre === '') return Promise.resolve(false);
  return escribirOptimista(
    (s) => { s.coleccionesG = (s.coleccionesG ?? []).map((x) => (x.id === coleccionId ? { ...x, ...c } : x)); },
    async (sb) => { comprobar(await sb.from('colecciones').update(c).eq('id', coleccionId)); },
    onError,
    'No se ha podido guardar la colección. Se ha deshecho el cambio.',
  );
}

/** Añade juegos al final de una colección (si estaban en otra, se cambian a esta). */
export function anadirAColeccion(coleccionId, ids, onError) {
  const ahora = new Date().toISOString();
  const lista = [...new Set(ids.map((x) => canonico(x)))].filter((j) => indices.coleccionDeJuego.get(j) !== coleccionId);
  if (!lista.length) return Promise.resolve(true);
  const faltan = juegosQueFaltan(lista);
  // Al final de verdad: tras el mayor "orden" (si se quitó alguno, quedan huecos y contar
  // los juegos daría un número ya usado: dos juegos en el mismo puesto).
  const max = ordenMaximo(coleccionId);
  const filas = lista.map((j, i) => ({ juego_id: j, coleccion_id: coleccionId, orden: max + i + 1, creado_en: ahora }));
  return escribirOptimista(
    (s) => {
      if (faltan.length) s.juegos = [...s.juegos, ...faltan.map(filaJuego)];
      s.coleccionesJuegos = [...(s.coleccionesJuegos ?? []).filter((x) => !lista.includes(canonico(x.juego_id))), ...filas];
    },
    async (sb) => {
      if (faltan.length) comprobar(await sb.from('juegos').upsert(faltan.map(filaJuego), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('colecciones_juegos').upsert(filas, { onConflict: 'juego_id' }));
    },
    onError,
    'No se han podido añadir. Se ha deshecho el cambio.',
  );
}

/** Saca un juego de su colección. */
export function quitarDeColeccion(igdbId, onError) {
  const id = canonico(igdbId);
  const ids = [id, ...aliasDe(id)];
  return escribirOptimista(
    (s) => { s.coleccionesJuegos = (s.coleccionesJuegos ?? []).filter((x) => !ids.includes(Number(x.juego_id))); },
    async (sb) => { comprobar(await sb.from('colecciones_juegos').delete().in('juego_id', ids)); },
    onError,
    'No se ha podido quitar de la colección. Se ha deshecho el cambio.',
  );
}

/** Nuevo orden de los juegos de una colección. */
export function ordenarColeccion(coleccionId, ids, onError) {
  const orden = new Map(ids.map((j, i) => [Number(j), i + 1]));
  return escribirOptimista(
    (s) => { s.coleccionesJuegos = (s.coleccionesJuegos ?? []).map((x) => (x.coleccion_id === coleccionId && orden.has(canonico(x.juego_id)) ? { ...x, orden: orden.get(canonico(x.juego_id)) } : x)); },
    async (sb) => {
      const filas = (estado.coleccionesJuegos ?? []).filter((x) => x.coleccion_id === coleccionId);
      comprobar(await sb.from('colecciones_juegos').upsert(filas, { onConflict: 'juego_id' }));
    },
    onError,
    'No se ha podido reordenar. Se ha deshecho el cambio.',
  );
}

/** El mayor "orden" de una colección (0 si está vacía). */
const ordenMaximo = (coleccionId) => Math.max(0, ...(estado.coleccionesJuegos ?? []).filter((x) => x.coleccion_id === coleccionId).map((x) => Number(x.orden) || 0));

/** Junta la colección "origen" dentro de "destino" (sus juegos van al final). */
export function fusionarColecciones(destino, origen, onError) {
  // Como en el servidor (fusionar_colecciones): tras el mayor orden del destino.
  const max = ordenMaximo(destino) + 1;
  return escribirOptimista(
    (s) => {
      s.coleccionesJuegos = (s.coleccionesJuegos ?? []).map((x) => (x.coleccion_id === origen ? { ...x, coleccion_id: destino, orden: max + x.orden } : x));
      const enDestino = new Set((s.valColecciones ?? []).filter((v) => v.coleccion_id === destino).map((v) => v.usuario_id));
      s.valColecciones = (s.valColecciones ?? []).filter((v) => !(v.coleccion_id === origen && enDestino.has(v.usuario_id))).map((v) => (v.coleccion_id === origen ? { ...v, coleccion_id: destino } : v));
      s.coleccionesG = (s.coleccionesG ?? []).filter((x) => x.id !== origen);
    },
    async (sb) => { comprobar(await sb.rpc('fusionar_colecciones', { p_destino: destino, p_origen: origen })); },
    onError,
    'No se han podido fusionar las colecciones. Se ha deshecho el cambio.',
  );
}

/** Borra una colección (sus juegos vuelven a verse sueltos; las valoraciones de la colección se borran). */
export function eliminarColeccion(coleccionId, onError) {
  return escribirOptimista(
    (s) => {
      s.coleccionesG = (s.coleccionesG ?? []).filter((x) => x.id !== coleccionId);
      s.coleccionesJuegos = (s.coleccionesJuegos ?? []).filter((x) => x.coleccion_id !== coleccionId);
      s.valColecciones = (s.valColecciones ?? []).filter((x) => x.coleccion_id !== coleccionId);
    },
    async (sb) => { comprobar(await sb.from('colecciones').delete().eq('id', coleccionId)); },
    onError,
    'No se ha podido eliminar la colección. Se ha deshecho el cambio.',
  );
}

/** Valorar una colección (La sigo / La dejé / Pendiente, nota, recomendación, reseña y horas extra). */
export function guardarValoracionColeccion(v, onError) {
  const antes = miValoracionColeccion(v.usuarioId, v.coleccionId);
  const ahora = new Date().toISOString();
  const pendiente = v.estado === 'pendiente';
  const fila = {
    id: antes?.id ?? crypto.randomUUID(),
    usuario_id: v.usuarioId,
    coleccion_id: v.coleccionId,
    estado: v.estado,
    nota: pendiente ? null : redondear(v.nota),
    recomendado: pendiente ? null : (v.recomendado ?? null),
    resena: (v.resena || '').trim() || null,
    horas_extra: v.horasExtra !== undefined ? (v.horasExtra > 0 ? Math.round(v.horasExtra * 10) / 10 : null) : (antes?.horas_extra ?? null),
    cuenta_ranking: typeof v.cuentaRanking === 'boolean' ? v.cuentaRanking
      : typeof antes?.cuenta_ranking === 'boolean' ? antes.cuenta_ranking : !coleccion(v.coleccionId)?.es_online,
    hace_mucho: typeof v.haceMucho === 'boolean' ? v.haceMucho : (v.nota != null && !pendiente ? false : antes?.hace_mucho === true),
    creado_en: antes?.creado_en ?? ahora,
    actualizado_en: ahora,
  };
  // Actividad: UNA entrada por la colección ("Marcos valoró la colección FIFA").
  let tipo = null;
  if (!antes || antes.estado !== fila.estado) tipo = fila.nota != null ? 'valoro' : TIPO_POR_ESTADO[fila.estado];
  else if (redondear(antes.nota) !== fila.nota || (antes.recomendado ?? null) !== fila.recomendado || (antes.resena || null) !== fila.resena) tipo = 'valoro';
  let act = null;
  let actualizarAct = false;
  if (tipo) {
    const reciente = estado.actividad.find((a) => a.usuario_id === v.usuarioId && a.coleccion_id === v.coleccionId
      && Date.now() - new Date(a.creado_en).getTime() < VENTANA_ACTIVIDAD_MS);
    const comun = { nota: fila.nota, recomendado: fila.recomendado, texto: fila.resena, creado_en: ahora };
    if (reciente) { act = { ...reciente, ...comun, tipo: tipo === 'valoro' && reciente.tipo !== 'valoro' && fila.nota == null ? reciente.tipo : tipo }; actualizarAct = true; }
    else act = { id: crypto.randomUUID(), usuario_id: v.usuarioId, juego_id: null, coleccion_id: v.coleccionId, tipo, ...comun };
  }
  return escribirOptimista(
    (s) => {
      s.valColecciones = [...(s.valColecciones ?? []).filter((x) => x.id !== fila.id), fila];
      if (act) s.actividad = [act, ...s.actividad.filter((x) => x.id !== act.id)];
    },
    async (sb) => {
      comprobar(await sb.from('valoraciones_coleccion').upsert(fila, { onConflict: 'usuario_id,coleccion_id' }));
      if (act) {
        if (actualizarAct) { const { id: idAct, ...cambios } = act; comprobar(await sb.from('actividad').update(cambios).eq('id', idAct)); }
        else comprobar(await sb.from('actividad').insert(act));
      }
    },
    onError,
  );
}

export function quitarValoracionColeccion(usuarioId, coleccionId, onError) {
  return escribirOptimista(
    (s) => {
      s.valColecciones = (s.valColecciones ?? []).filter((x) => !(x.usuario_id === usuarioId && x.coleccion_id === coleccionId));
      s.actividad = s.actividad.filter((x) => !(x.usuario_id === usuarioId && x.coleccion_id === coleccionId));
    },
    async (sb) => {
      comprobar(await sb.from('valoraciones_coleccion').delete().eq('usuario_id', usuarioId).eq('coleccion_id', coleccionId));
      comprobar(await sb.from('actividad').delete().eq('usuario_id', usuarioId).eq('coleccion_id', coleccionId));
    },
    onError,
    'No se ha podido quitar. Se ha deshecho el cambio.',
  );
}

/** Separa una versión fusionada (solo admin): vuelve a contar aparte y no se fusiona sola otra vez. */
export function separarVersion(aliasId, usuarioId, onError) {
  const a = Number(aliasId);
  return escribirOptimista(
    (s) => { s.alias = (s.alias ?? []).filter((x) => Number(x.alias_id) !== a); },
    async (sb) => {
      const r = await sb.rpc('separar_version', { p_alias: a, p_usuario: usuarioId });
      comprobar(r);
    },
    onError,
    'No se ha podido separar. Se ha vuelto a como estaba.',
  );
}

/** Mis avisos sin leer (p. ej. "tenías valoración en dos versiones"). */
export const avisosDe = (usuarioId) => (estado.avisos ?? []).filter((x) => x.usuario_id === usuarioId && !x.leido);
export function marcarAvisoLeido(id, onError) {
  return escribirOptimista(
    (s) => { s.avisos = (s.avisos ?? []).filter((x) => x.id !== id); },
    async (sb) => { comprobar(await sb.from('avisos').update({ leido: true }).eq('id', id)); },
    onError,
  );
}

/** "No, son distintos": no se vuelve a preguntar por esa pareja a este usuario. */
export function rechazarFusion(usuarioId, a, b, onError) {
  const [x, y] = [Number(a), Number(b)].sort((m, n) => m - n);
  const fila = { usuario_id: usuarioId, juego_a: x, juego_b: y, creado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => { s.rechazadas = [...(s.rechazadas ?? []), fila]; },
    async (sb) => { comprobar(await sb.from('fusiones_rechazadas').upsert(fila, { onConflict: 'usuario_id,juego_a,juego_b', ignoreDuplicates: true })); },
    onError,
  );
}

/** Agrupar (o "no, son distintos") una colección en la biblioteca y el historial de un usuario. */
export function guardarSugerenciaColeccion(usuarioId, igdbColeccionId, nombre, agrupada, onError) {
  const fila = { usuario_id: usuarioId, coleccion_id: Number(igdbColeccionId), nombre, agrupada, creado_en: new Date().toISOString() };
  return escribirOptimista(
    (s) => { s.sugRechazadas = [...(s.sugRechazadas ?? []).filter((x) => !(x.usuario_id === usuarioId && Number(x.coleccion_id) === fila.coleccion_id)), fila]; },
    async (sb) => { comprobar(await sb.from('sagas_usuario').upsert(fila, { onConflict: 'usuario_id,coleccion_id' })); },
    onError,
  );
}

/** Quita mi valoración de un juego (y mis entradas de actividad de ese juego). */
export function quitarValoracion(usuarioId, igdbId, onError) {
  const id = canonico(igdbId);
  const ids = [id, ...aliasDe(id)];
  const mia = (x) => x.usuario_id === usuarioId && ids.includes(Number(x.juego_id));
  return escribirOptimista(
    (s) => {
      s.valoraciones = s.valoraciones.filter((x) => !mia(x));
      s.actividad = s.actividad.filter((x) => !mia(x));
    },
    async (sb) => {
      comprobar(await sb.from('valoraciones').delete().eq('usuario_id', usuarioId).in('juego_id', ids));
      comprobar(await sb.from('actividad').delete().eq('usuario_id', usuarioId).in('juego_id', ids));
    },
    onError,
    'No se ha podido quitar. Se ha deshecho el cambio.',
  );
}

// ---------------------------------------------------------------------------
// Cambios en lote (selección múltiple): pocas peticiones para todos los juegos
// y una función para deshacerlo todo de golpe.
// Cada función devuelve { ok: Promise<boolean>, deshacer: () => Promise<boolean> }.
// ---------------------------------------------------------------------------
const sinColumnasViejas = ({ juego_origen: _o, horas: _h, plataforma: _p, ...fila }) => fila;

/** Mi fila de verdad (no la "efectiva") de un juego, en cualquiera de sus versiones. */
function filaValoracion(usuarioId, igdbId) {
  const v = miValoracion(usuarioId, igdbId);
  return v ? estado.valoraciones.find((x) => x.id === v.id) ?? null : null;
}

/**
 * Cambia mis valoraciones de varios juegos con una sola escritura.
 * @param {(antes: object|null, id: number) => object|null} cambiar  devuelve los campos
 *   nuevos (o null para no tocar ese juego). Si no había valoración y devuelve algo, se crea.
 */
export function valoracionesEnLote(usuarioId, igdbIds, cambiar, onError) {
  const ahora = new Date().toISOString();
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = [];
  const nuevas = [];
  const creadas = [];
  for (const id of ids) {
    const previa = filaValoracion(usuarioId, id);
    const cambios = cambiar(previa, id);
    if (!cambios) continue;
    const base = previa ?? {
      id: crypto.randomUUID(), usuario_id: usuarioId, juego_id: id, estado: 'pendiente', nota: null, recomendado: null,
      plataformas: null, resena: null, cuenta_ranking: !esOnline(id), creado_en: ahora,
    };
    const fila = { ...base, ...cambios, actualizado_en: ahora };
    if (cambios.estado) {
      // "Jugando" sobre uno ya completado = rejugarlo (no se pierde el completado y queda la
      // marca "Rejugado"); "Completado" sobre uno que se estaba rejugando = vuelve a Completado.
      const eraRejugando = previa?.estado === 'completado' && previa.rejugando === true;
      if (cambios.estado === 'jugando' && previa?.estado === 'completado') { fila.estado = 'completado'; fila.rejugando = true; fila.rejugado = true; }
      else { fila.rejugando = false; if (eraRejugando) fila.rejugado = true; }
      const enJuego = fila.estado === 'jugando' || fila.rejugando;
      fila.jugando_desde = enJuego ? (previa?.jugando_desde && (previa.estado === 'jugando' || eraRejugando) ? previa.jugando_desde : ahora) : null;
    }
    if (fila.estado === 'pendiente') { fila.nota = null; fila.recomendado = null; }
    if (Array.isArray(fila.plataformas) && !fila.plataformas.length) fila.plataformas = null;
    nuevas.push(fila);
    if (previa) antes.push(previa); else creadas.push(fila.id);
  }
  // Actividad: los cambios de estado. Si son varios, una sola entrada agrupada (mismo "lote").
  const conCambio = nuevas.filter((f) => !antes.some((a) => a.id === f.id && a.estado === f.estado && !!a.rejugando === !!f.rejugando));
  const lote = conCambio.length > 1 ? crypto.randomUUID() : null;
  const acts = conCambio.map((f) => ({
    id: crypto.randomUUID(), usuario_id: usuarioId, juego_id: canonico(f.juego_id), tipo: f.rejugando ? 'rejuega' : TIPO_POR_ESTADO[f.estado],
    nota: f.nota, recomendado: f.recomendado, texto: null, creado_en: ahora, ...(lote ? { lote } : {}),
  })).filter((a) => a.tipo);
  const faltan = juegosQueFaltan(creadas.map((cid) => Number(nuevas.find((f) => f.id === cid).juego_id)));
  const tocadas = new Set(nuevas.map((f) => f.id));
  const idsActs = new Set(acts.map((a) => a.id));

  if (!nuevas.length) return { ok: Promise.resolve(true), deshacer: () => Promise.resolve(true), cuantos: 0 };
  const ok = escribirOptimista(
    (s) => {
      if (faltan.length) s.juegos = [...s.juegos, ...faltan.map(filaJuego)];
      s.valoraciones = [...s.valoraciones.filter((x) => !tocadas.has(x.id)), ...nuevas];
      if (acts.length) s.actividad = [...acts, ...s.actividad];
    },
    async (sb) => {
      if (faltan.length) comprobar(await sb.from('juegos').upsert(faltan.map(filaJuego), { onConflict: 'igdb_id', ignoreDuplicates: true }));
      comprobar(await sb.from('valoraciones').upsert(nuevas.map(sinColumnasViejas), { onConflict: 'usuario_id,juego_id' }));
      if (acts.length) comprobar(await sb.from('actividad').insert(acts));
    },
    onError,
    'No se han podido guardar los cambios. Se han deshecho.',
  );
  const deshacer = () => escribirOptimista(
    (s) => {
      s.valoraciones = [...s.valoraciones.filter((x) => !tocadas.has(x.id)), ...antes];
      s.actividad = s.actividad.filter((x) => !idsActs.has(x.id));
    },
    async (sb) => {
      if (antes.length) comprobar(await sb.from('valoraciones').upsert(antes.map(sinColumnasViejas), { onConflict: 'usuario_id,juego_id' }));
      if (creadas.length) comprobar(await sb.from('valoraciones').delete().in('id', creadas));
      if (idsActs.size) comprobar(await sb.from('actividad').delete().in('id', [...idsActs]));
    },
    onError,
    'No se ha podido deshacer.',
  );
  return { ok, deshacer, cuantos: nuevas.length };
}

/** Lo que se guarda al ocultar o mostrar algo de la biblioteca. */
function cambiosOcultar(oculto) {
  const con006 = (estado.biblioteca ?? []).some((b) => 'oculto_usuario' in b);
  return con006 ? { oculto, oculto_usuario: oculto, por_revisar: false } : { oculto };
}

/**
 * Cambia filas de mi biblioteca (Probados / Mis juegos, ocultar / mostrar) y guarda
 * cómo estaban para deshacerlo (agrupadas por valor: una petición por cada combinación).
 */
export function bibliotecaEnLote(usuarioId, psnTitleIds, que, onError) {
  const ids = new Set(psnTitleIds);
  const cambios = que === 'ocultar' ? cambiosOcultar(true) : que === 'mostrar' ? cambiosOcultar(false)
    : { en_mis_juegos: que === 'mis', por_revisar: false };
  const campos = Object.keys(cambios);
  const mias = (estado.biblioteca ?? []).filter((b) => b.usuario_id === usuarioId && ids.has(b.psn_title_id));
  const previos = new Map(); // JSON de los valores anteriores → títulos
  for (const b of mias) {
    const v = JSON.stringify(Object.fromEntries(campos.map((c) => [c, b[c] ?? null])));
    if (!previos.has(v)) previos.set(v, new Set());
    previos.get(v).add(b.psn_title_id);
  }
  const ok = escribirOptimista(
    (s) => { s.biblioteca = (s.biblioteca ?? []).map((b) => (b.usuario_id === usuarioId && ids.has(b.psn_title_id) ? { ...b, ...cambios } : b)); },
    async (sb) => { comprobar(await sb.from('biblioteca').update(cambios).eq('usuario_id', usuarioId).in('psn_title_id', [...ids])); },
    onError,
    'No se ha podido guardar. Se ha deshecho el cambio.',
  );
  const deshacer = () => escribirOptimista(
    (s) => {
      s.biblioteca = (s.biblioteca ?? []).map((b) => {
        if (b.usuario_id !== usuarioId || !ids.has(b.psn_title_id)) return b;
        for (const [v, tits] of previos) if (tits.has(b.psn_title_id)) return { ...b, ...JSON.parse(v) };
        return b;
      });
    },
    async (sb) => {
      for (const [v, tits] of previos) comprobar(await sb.from('biblioteca').update(JSON.parse(v)).eq('usuario_id', usuarioId).in('psn_title_id', [...tits]));
    },
    onError,
    'No se ha podido deshacer.',
  );
  return { ok, deshacer };
}

/** Admin: marcar o desmarcar varios juegos como "sin final" (una petición). */
export function marcarOnlineEnLote(igdbIds, valor, onError) {
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))].filter((id) => juego(id));
  const cambios = { es_online: !!valor, es_online_manual: !!valor };
  const previos = new Map();
  for (const id of ids) {
    const j = juego(id);
    const v = JSON.stringify({ es_online: j.es_online ?? false, es_online_manual: j.es_online_manual ?? null });
    if (!previos.has(v)) previos.set(v, []);
    previos.get(v).push(id);
  }
  const ok = escribirOptimista(
    (s) => { s.juegos = s.juegos.map((x) => (ids.includes(Number(x.igdb_id)) ? { ...x, ...cambios } : x)); },
    async (sb) => { comprobar(await sb.from('juegos').update(cambios).in('igdb_id', ids)); },
    onError,
    'No se ha podido cambiar. Se ha deshecho el cambio.',
  );
  const deshacer = () => escribirOptimista(
    (s) => {
      s.juegos = s.juegos.map((x) => {
        for (const [v, lista] of previos) if (lista.includes(Number(x.igdb_id))) return { ...x, ...JSON.parse(v) };
        return x;
      });
    },
    async (sb) => { for (const [v, lista] of previos) comprobar(await sb.from('juegos').update(JSON.parse(v)).in('igdb_id', lista)); },
    onError,
    'No se ha podido deshacer.',
  );
  return { ok, deshacer, cuantos: ids.length };
}

/** Filas de colecciones_juegos de esos juegos (y sus versiones), para deshacer. */
const filasColeccion = (ids) => {
  const todos = new Set(ids.flatMap((id) => [id, ...aliasDe(id)]));
  return (estado.coleccionesJuegos ?? []).filter((x) => todos.has(Number(x.juego_id)));
};
const restaurarColecciones = (ids, antes, onError) => {
  const todos = [...new Set(ids.flatMap((id) => [id, ...aliasDe(id)]))];
  return escribirOptimista(
    (s) => { s.coleccionesJuegos = [...(s.coleccionesJuegos ?? []).filter((x) => !todos.includes(Number(x.juego_id))), ...antes]; },
    async (sb) => {
      comprobar(await sb.from('colecciones_juegos').delete().in('juego_id', todos));
      if (antes.length) comprobar(await sb.from('colecciones_juegos').upsert(antes, { onConflict: 'juego_id' }));
    },
    onError,
    'No se ha podido deshacer.',
  );
};

/** Admin: varios juegos a una colección (sacándolos de la que tuvieran). */
export function anadirAColeccionEnLote(coleccionId, igdbIds, onError) {
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = filasColeccion(ids);
  return { ok: anadirAColeccion(coleccionId, ids, onError), deshacer: () => restaurarColecciones(ids, antes, onError) };
}

/** Admin: sacar varios juegos de su colección (una petición). */
export function quitarDeColeccionEnLote(igdbIds, onError) {
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = filasColeccion(ids);
  const todos = [...new Set(antes.map((x) => Number(x.juego_id)))];
  const ok = !todos.length ? Promise.resolve(true) : escribirOptimista(
    (s) => { s.coleccionesJuegos = (s.coleccionesJuegos ?? []).filter((x) => !todos.includes(Number(x.juego_id))); },
    async (sb) => { comprobar(await sb.from('colecciones_juegos').delete().in('juego_id', todos)); },
    onError,
    'No se ha podido quitar de la colección. Se ha deshecho el cambio.',
  );
  return { ok, deshacer: () => restaurarColecciones(ids, antes, onError), cuantos: todos.length };
}

/** Filas de sagas_juegos de una saga para esos juegos (y sus versiones). */
const filasSaga = (sagaId, ids) => {
  const todos = new Set(ids.flatMap((id) => [id, ...aliasDe(id)]));
  return (estado.sagasJuegos ?? []).filter((x) => x.saga_id === sagaId && todos.has(Number(x.juego_id)));
};
const restaurarSaga = (sagaId, ids, antes, onError) => {
  const todos = [...new Set(ids.flatMap((id) => [id, ...aliasDe(id)]))];
  const nuevas = todos.filter((j) => !antes.some((x) => Number(x.juego_id) === j));
  return escribirOptimista(
    (s) => { s.sagasJuegos = [...(s.sagasJuegos ?? []).filter((x) => !(x.saga_id === sagaId && todos.includes(Number(x.juego_id)))), ...antes]; },
    async (sb) => {
      if (antes.length) comprobar(await sb.from('sagas_juegos').upsert(antes, { onConflict: 'saga_id,juego_id' }));
      if (nuevas.length) comprobar(await sb.from('sagas_juegos').delete().eq('saga_id', sagaId).in('juego_id', nuevas));
    },
    onError,
    'No se ha podido deshacer.',
  );
};

/** Admin: varios juegos a una saga. */
export function anadirASagaEnLote(sagaId, igdbIds, onError) {
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = filasSaga(sagaId, ids);
  return { ok: anadirASaga(sagaId, ids, onError), deshacer: () => restaurarSaga(sagaId, ids, antes, onError) };
}

/** Admin: quitar varios juegos de una saga (IGDB no los vuelve a poner). */
export function quitarDeSagaEnLote(sagaId, igdbIds, onError) {
  const ids = [...new Set(igdbIds.map((x) => canonico(x)))];
  const antes = filasSaga(sagaId, ids);
  const filas = antes.map((x) => ({ ...x, excluido: true, manual: false }));
  const ok = !filas.length ? Promise.resolve(true) : escribirOptimista(
    (s) => {
      const quitar = new Set(filas.map((x) => Number(x.juego_id)));
      s.sagasJuegos = (s.sagasJuegos ?? []).map((x) => (x.saga_id === sagaId && quitar.has(Number(x.juego_id)) ? { ...x, excluido: true, manual: false } : x));
    },
    async (sb) => { comprobar(await sb.from('sagas_juegos').upsert(filas, { onConflict: 'saga_id,juego_id' })); },
    onError,
    'No se ha podido quitar. Se ha deshecho el cambio.',
  );
  return { ok, deshacer: () => restaurarSaga(sagaId, ids, antes, onError), cuantos: filas.length };
}

// Para probar a mano desde la consola sin Supabase (no se usa en la app).
export const _interno = {
  cargar(datos) {
    Object.assign(estado, vacio(), datos);
    indices = construirIndices(estado);
    avisar();
  },
};
