// "Soy ese" (migración 060): personajes de sagas repartidos entre amigos, con pactos. La misma
// mecánica en CVJ (ambito 'cvj') y en CP ('cp'), cada uno con lo suyo. Aquí, los datos y las piezas
// que usan las fichas, los perfiles y la actividad; la pantalla está en js/soyese-pantalla.js.
//  · grupos: g{saga} y j{juego} (CVJ); c{colección TMDB}, s{serie} y p{película} (CP).
//  · un personaje con una asignación es de esa persona; con dos o más, está en disputa.
import { SUPABASE_URL, SUPABASE_BASE, SUPABASE_KEY, URL_FUNCION_IGDB } from './config.js';
import { icono } from './icons.js';
import { esc, avatar, tiempoRelativo, aviso } from './ui.js';
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';
import * as sinc from './sincronizar.js';
import { alCambiar } from './tiempo-real.js';

const CLAVE = 'cvj.soyese.v1';
const FRESCO = 60000;
const VIEJO = 14 * 86400000; // los personajes de un grupo se vuelven a pedir pasado este tiempo

const vacio = () => ({ asignaciones: [], propuestas: [], grupos: [], solicitudes: [], apoyos: [], permisos: [] });
let estado = vacio();
try { estado = { ...vacio(), ...JSON.parse(localStorage.getItem(CLAVE) || '{}') }; } catch { /* nada */ }
const personajesDe = new Map(); // grupo → [personaje]
let pedidoEn = 0;
let cargando = null;
let frescos = false;
let fallo = false;
const oyentes = new Set();
const avisar = () => { for (const fn of [...oyentes]) { try { fn(); } catch (e) { console.error(e); } } };

export function suscribir(fn) {
  oyentes.add(fn);
  if (Date.now() - pedidoEn > FRESCO) refrescar();
  return () => oyentes.delete(fn);
}
setInterval(() => { if (oyentes.size && document.visibilityState === 'visible') refrescar(); }, FRESCO);

async function leer(ruta) {
  const r = await fetch(`${SUPABASE_URL}${ruta}`, { headers: { apikey: SUPABASE_KEY }, signal: datos.senalConLimite(20000) });
  if (!r.ok) throw new Error(`${ruta.split('?')[0]}: ${r.status}`);
  return r.json();
}

export function refrescar() {
  if (cargando) return cargando;
  pedidoEn = Date.now();
  cargando = (async () => {
    try {
      const [asignaciones, propuestas, grupos, solicitudes, apoyos, permisos] = await Promise.all([
        leer('se_asignaciones?select=*,personaje:se_personajes(*)&order=creado_en,id'),
        leer('se_propuestas?select=*,personaje:se_personajes!se_propuestas_personaje_id_fkey(*),otro:se_personajes!se_propuestas_de_personaje_fkey(*)&order=creado_en.desc&limit=400'),
        leer('se_grupos?select=*'),
        leer('se_solicitudes?select=*,personaje:se_personajes(*)&estado=eq.pendiente&order=creado_en').catch(() => estado.solicitudes),
        leer('se_apoyos?select=*&order=creado_en').catch(() => estado.apoyos),
        leer('se_permisos?select=*&order=creado_en').catch(() => estado.permisos),
      ]);
      // Una solicitud puede pedir varios personajes: sus datos, aparte.
      const ids = [...new Set(solicitudes.flatMap((s) => ((s.personajes?.length ?? 0) > 1 ? s.personajes : [])))];
      if (ids.length) {
        const l = new Map((await leer(`se_personajes?select=*&id=in.(${ids.join(',')})`)).map((p) => [p.id, p]));
        for (const s of solicitudes) if (s.personajes?.length > 1) s.lista = s.personajes.map((x) => l.get(x)).filter(Boolean);
      }
      const antes = JSON.stringify(estado);
      estado = { asignaciones, propuestas, grupos, solicitudes, apoyos, permisos };
      pedirArtes();
      const era = frescos;
      frescos = true;
      fallo = false;
      const ahora = JSON.stringify(estado);
      if (ahora !== antes) { try { localStorage.setItem(CLAVE, ahora); } catch { /* sin sitio */ } }
      if (ahora !== antes || !era) avisar();
    } catch (e) {
      console.warn('[soy ese]', e.message);
      fallo = true;
      avisar();
    } finally { cargando = null; }
  })();
  return cargando;
}
// Al abrir una solicitud o un pacto: hasta que llega lo del servidor, "Cargando…" y no "no hay".
let alDia = 0;
export async function refrescarYa() {
  alDia++;
  try {
    if (cargando) await cargando;
    await refrescar();
  } finally { alDia--; avisar(); }
}
// Si nadie lo está mirando, se pide al abrirlo.
alCambiar(['se_asignaciones', 'se_propuestas', 'se_solicitudes', 'se_apoyos', 'se_permisos'], async () => {
  if (!oyentes.size) { pedidoEn = 0; return; }
  if (cargando) await cargando;
  await refrescar();
});
export const estadoCarga = () => (alDia ? 'cargando' : fallo ? 'fallo' : frescos ? 'frescos' : 'cargando');

async function rpc(nombre, cuerpo) {
  const r = await fetch(`${SUPABASE_URL}rpc/${nombre}`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: datos.senalConLimite(20000) });
  if (!r.ok) { const d = await r.json().catch(() => null); throw new Error(d?.message && r.status === 400 ? d.message : 'No se ha podido guardar. Revisa la conexión.'); }
  const dato = await r.json().catch(() => null); // las que no devuelven nada, sin cuerpo
  await cargando;
  await Promise.all([refrescar(), datos.refrescar()]); // también los avisos
  window.dispatchEvent(new Event('cvj:soyese')); // CP, los suyos (js/cp/datos.js)
  return dato;
}
// modo: 'cambiar' (deja el que tenía) | 'otro' (los dos: lo aprueba el admin, salvo con permiso abierto). → 'puesto' | 'pedido'
export const reclamar = (uid, personajeId, modo = 'cambiar') => rpc('se_reclamar', { p_usuario: uid, p_personaje: personajeId, p_modo: modo }).then((r) => { buscarFoto(personajeId); return r; });
/** Ser también varios personajes libres de una saga: una sola solicitud (o ya, con permiso). → 'puesto' | 'pedido' */
export const pedirVarios = (uid, grupoId, ids) => rpc('se_pedir_varios', { p_usuario: uid, p_grupo: grupoId, p_personajes: ids }).then((r) => { for (const x of ids) buscarFoto(x); return r; });
export const renunciar = (uid, grupoId, personajeId) => rpc('se_renunciar', { p_usuario: uid, p_grupo: grupoId, p_personaje: personajeId });
export const proponer = (de, para, personajeId) => rpc('se_proponer', { p_de: de, p_para: para, p_personaje: personajeId }).then(() => buscarFoto(personajeId));
export const responder = (uid, propuestaId, acepta, modo = 'cambiar') => rpc('se_responder', { p_usuario: uid, p_propuesta: propuestaId, p_acepta: acepta, p_modo: modo });
/** Apoyar a alguien en una disputa (a null = retirarlo). Se ve al momento; si falla, se deshace. */
export async function apoyar(personajeId, a) {
  const yo = usuarioActual()?.id;
  const antes = estado.apoyos ?? [];
  const sin = antes.filter((x) => !(x.personaje_id === personajeId && x.usuario_id === yo));
  estado.apoyos = a ? [...sin, { personaje_id: personajeId, usuario_id: yo, a }] : sin;
  avisar();
  try { await rpc('se_apoyar', { p_usuario: yo, p_personaje: personajeId, p_a: a }); } catch (e) { estado.apoyos = antes; avisar(); throw e; }
}
/** Quién apoya a uno en una disputa. */
export const apoyosA = (personajeId, uid) => (estado.apoyos ?? []).filter((x) => x.personaje_id === personajeId && x.a === uid && vale(x.usuario_id, ambitoDe(personaje(personajeId)?.grupo ?? 'g'))).map((x) => x.usuario_id);
export const miApoyo = (personajeId) => (estado.apoyos ?? []).find((x) => x.personaje_id === personajeId && x.usuario_id === usuarioActual()?.id)?.a ?? null;
export const solicitar = (cuerpo) => rpc('se_solicitar', cuerpo);
/** Las solicitudes sin resolver (las resuelve el admin). */
export const solicitudes = (ambito = null) => (estado.solicitudes ?? []).filter((s) => (!ambito || s.ambito === ambito) && datos.usuario(s.de));
/** Los personajes que pide una solicitud. */
export const pedidos = (s) => s.lista ?? (s.personaje ? [s.personaje] : []);
/** Permisos abiertos: quién puede coger más personajes libres de una saga sin pedirlo. */
export const permisos = (g = null) => (estado.permisos ?? []).filter((p) => (!g || p.grupo === g) && datos.usuario(p.usuario_id));
export const sinPedir = (uid, g) => !!datos.usuario(uid)?.es_admin || permisos(g).some((p) => p.usuario_id === uid);
/** Quién ha jugado o visto algo de esa saga (solo ellos pueden ser un personaje). null = aún no se sabe. */
const aptos = new Map();
export const aptosDe = (g) => aptos.get(g) ?? null;
export async function cargarAptos(g) {
  const r = await fetch(`${SUPABASE_URL}rpc/se_aptos`, { method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_grupo: g }), signal: datos.senalConLimite(20000) });
  if (!r.ok) throw new Error(`se_aptos: ${r.status}`);
  aptos.set(g, new Set(await r.json()));
  avisar();
}
export const verbo = (g) => (ambitoDe(g) === 'cvj' ? 'jugado' : 'visto');
/** Por qué no se le puede proponer un personaje a alguien ('' = se puede). */
export function noProponer(uid, g) {
  const ya = mias(uid, g).map((a) => a.personaje.nombre);
  if (ya.length) return `Ya es ${ya.join(' y ')}`;
  if (estado.propuestas.some((p) => p.grupo === g && p.para === uid && p.estado === 'pendiente')) return 'Ya tiene una propuesta pendiente';
  return '';
}
/** Vuelve a traer los personajes de la fuente (IGDB o TMDB). */
export const reimportar = (g) => llamarFuncion(ambitoDe(g), { accion: 'personajes', grupo: g });
/** Tras cambiar un personaje: sus datos en todas partes. */
export async function refrescarTodo(g) {
  await cargando;
  await Promise.all([refrescar(), leerPersonajes(g).then((l) => { personajesDe.set(g, l); }).catch(() => {})]);
  avisar();
}
/** Imágenes para elegir la foto: { anilist, wiki, etiquetadas, obra, actor } (URL, rutas de TMDB o 'igdb:id'). */
export async function imagenesPara(g, personajeId, nombre = '') {
  if (ambitoDe(g) === 'cp') return llamarFuncion('cp', { accion: 'imagenes_personaje', id: personajeId });
  const d = await llamarFuncion('cvj', { accion: 'imagenes_personaje', id: personajeId ?? null, grupo: g, nombre });
  return { wiki: d.wiki ?? [], obra: (d.obra ?? []).map((x) => `igdb:${x}`) };
}
// Videojuegos: las wikis de Fandom (función igdb).
/** En vivo: IGDB, Fandom (inglés y español) y los nombres de Wikidata. → { ya, igdb, fandom, es } */
export const buscar = (g, texto) => llamarFuncion('cvj', { accion: 'buscar_personaje', grupo: g, texto });
/** Cualquiera puede añadir uno encontrado en una fuente. */
export const anadir = (g, ref) => llamarFuncion('cvj', { accion: 'anadir_personaje', grupo: g, usuario: usuarioActual()?.id, ...ref });
export const candidatas = (g) => llamarFuncion('cvj', { accion: 'candidatas_fotos', grupo: g });
export const buscarFotos = (g) => llamarFuncion('cvj', { accion: 'se_fotos', grupo: g });
export const ficha = (id) => llamarFuncion('cvj', { accion: 'se_ficha', id });
/** Cualquiera: la foto, de entre las que ofrece la app (url null = solo reencuadrar). El admin recibe un aviso. */
export const cambiarFoto = (p, url, encuadre) => rpc('se_cambiar_foto', { p_usuario: usuarioActual()?.id, p_personaje: p.id, p_foto: url, p_encuadre: encuadre ?? null }).then(() => refrescarTodo(p.grupo));
export const retirar = (uid, propuestaId) => rpc('se_retirar', { p_usuario: uid, p_propuesta: propuestaId });

// ---------------------------------------------------------------------------
// Grupos y personajes
// ---------------------------------------------------------------------------
export const ambitoDe = (g) => (/^[gj]/.test(g) ? 'cvj' : 'cp');
const llamarFuncion = (ambito, cuerpo) => fetch(ambito === 'cp' ? `${SUPABASE_BASE}/functions/v1/tmdb` : URL_FUNCION_IGDB, {
  method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo), signal: datos.senalConLimite(100000), // la primera vez de una saga grande tarda
}).then(async (r) => { if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `Error ${r.status}`); return r.json(); });
/** Un personaje poco conocido: su foto del papel se busca al elegirlo. */
function buscarFoto(personajeId) {
  const p = personaje(personajeId);
  if (!p || p.foto_mirada || ambitoDe(p.grupo) !== 'cp') return;
  llamarFuncion('cp', { accion: 'foto_personaje', id: personajeId }).then(() => { personajesDe.delete(p.grupo); return cargarPersonajes(p.grupo); }).then(refrescar).catch(() => {});
}

/** Los protagonistas primero, después por el reparto y por nombre. */
export const porImportancia = (a, b) => (b?.protagonista === true) - (a?.protagonista === true) || (a?.orden ?? 5000) - (b?.orden ?? 5000) || String(a?.nombre ?? '').localeCompare(String(b?.nombre ?? ''), 'es');
const leerPersonajes = (g) => leer(`se_personajes?grupo=eq.${g}&oculto=is.false&order=orden,nombre&limit=300`).then((l) => l.sort(porImportancia));
/** Los personajes de un grupo (los pide a TMDB o IGDB si aún no están o son viejos). */
export async function cargarPersonajes(g) {
  let lista = await leerPersonajes(g);
  if (lista.length) { personajesDe.set(g, lista); avisar(); }
  const [guardado] = await leer(`se_grupos?id=eq.${g}`);
  if (!guardado?.personajes_en || Date.now() - new Date(guardado.personajes_en).getTime() > VIEJO) {
    try {
      await llamarFuncion(ambitoDe(g), { accion: 'personajes', grupo: g });
      lista = await leerPersonajes(g);
      const [nuevo] = await leer(`se_grupos?id=eq.${g}`);
      if (nuevo) estado.grupos = [...estado.grupos.filter((x) => x.id !== g), nuevo];
    } catch (e) { if (!lista.length) throw e; }
  }
  personajesDe.set(g, lista);
  avisar();
  return lista;
}
export const personajes = (g) => personajesDe.get(g) ?? null;
export const grupo = (id) => estado.grupos.find((g) => g.id === id) ?? null;
export function nombreGrupo(id) {
  if (id[0] === 'g') return datos.saga(id.slice(1))?.nombre ?? grupo(id)?.nombre ?? 'Saga';
  if (id[0] === 'j') return datos.juegoConocido(Number(id.slice(1)))?.nombre ?? grupo(id)?.nombre ?? 'Juego';
  return grupo(id)?.nombre ?? 'Saga';
}
export function personaje(id) {
  for (const l of personajesDe.values()) { const p = l.find((x) => x.id === id); if (p) return p; }
  return estado.asignaciones.find((a) => a.personaje_id === id)?.personaje ?? estado.propuestas.find((p) => p.personaje_id === id)?.personaje ?? null;
}

// Quien ya no tiene CP no sale en lo de CP.
const vale = (uid, ambito) => { const u = datos.usuario(uid); return !!u && (ambito !== 'cp' || u.cp_activo); };
export const asignaciones = (ambito) => estado.asignaciones.filter((a) => a.ambito === ambito && a.personaje && vale(a.usuario_id, ambito));
export const deGrupo = (g) => asignaciones(ambitoDe(g)).filter((a) => a.grupo === g);
export const dePersonaje = (id) => estado.asignaciones.filter((a) => a.personaje_id === id && a.personaje && vale(a.usuario_id, a.ambito));
export const enDisputa = (id) => dePersonaje(id).length > 1;
export const mia = (uid, g) => deGrupo(g).find((a) => a.usuario_id === uid) ?? null;
export const mias = (uid, g) => deGrupo(g).filter((a) => a.usuario_id === uid);
/** ¿Puede ser uno más? Sin una plataforma conectada, como mucho 3 en total (migración 077); cambiar el
 * suyo de una saga por otro no suma. */
export const cabeOtro = (uid, g, modo = 'cambiar') => !sinc.bloqueado(uid)
  || (modo !== 'otro' && !!mia(uid, g)) || estado.asignaciones.filter((a) => a.usuario_id === uid).length < sinc.MAX_PERSONAJES;
/** ¿Cuántos más le caben? (con una plataforma conectada, los que quiera) */
export const huecos = (uid) => (sinc.bloqueado(uid) ? Math.max(0, sinc.MAX_PERSONAJES - estado.asignaciones.filter((a) => a.usuario_id === uid).length) : Infinity);
/** ¿He pedido ser también ese personaje? */
export const pedido = (uid, personajeId) => (estado.solicitudes ?? []).some((s) => s.tipo === 'segundo' && s.de === uid && (s.personajes ?? [s.personaje_id]).includes(personajeId));
/** Cuánta gente toca un personaje: quién lo tiene y las propuestas sin responder. */
export const usos = (id) => ({ tienen: estado.asignaciones.filter((a) => a.personaje_id === id), propuestas: estado.propuestas.filter((p) => p.personaje_id === id && p.estado === 'pendiente') });
export const propuestas = (ambito) => estado.propuestas.filter((p) => p.ambito === ambito && p.personaje && vale(p.de, ambito)
  && (vale(p.para, ambito) || (p.estado === 'pendiente' && p.de === usuarioActual()?.id && datos.usuario(p.para)))); // a quien no tiene CP, solo lo ve quien lo propuso
export const sinCp = (uid, ambito) => ambito === 'cp' && !datos.usuario(uid)?.cp_activo;
export const propuesta = (id) => estado.propuestas.find((p) => p.id === id) ?? null;
export const pendientesPara = (uid, ambito) => propuestas(ambito).filter((p) => p.estado === 'pendiente' && p.para === uid);
export const gente = () => (datos.estado.usuarios ?? []).filter((u) => u.activo !== false);

// ---------------------------------------------------------------------------
// Piezas
// ---------------------------------------------------------------------------
export const base = (ambito) => (ambito === 'cp' ? '#cp/soyese' : '#soyese');
/** portal: desde dónde se abre (desde CVJ se gestionan también los de CP, sin entrar en CP). */
export const rutaGrupo = (g, portal = ambitoDe(g)) => `${base(portal)}/grupo/${g}`;
/** La saga con la hoja de ese personaje abierta. */
export const rutaPersonaje = (a, portal = ambitoDe(a.grupo)) => `${rutaGrupo(a.grupo, portal)}/${a.personaje_id}`;
export const conCp = () => !!datos.usuario(usuarioActual()?.id)?.cp_activo;
/** Lo que se ve en cada portal: en CP, lo suyo; en CVJ, los juegos y, con CP activado, también CP. */
export const ambitosDe = (portal) => (portal === 'cp' ? ['cp'] : conCp() ? ['cvj', 'cp'] : ['cvj']);
export const marcaCp = (ambito, portal) => (ambito === 'cp' && portal === 'cvj' ? '<i class="se-cp">CP</i>' : '');

/** La foto de un resultado ('igdb:id' o la URL de Fandom). */
export const fotoDe = (x, px) => foto({ nombre: x.nombre, foto_auto: x.foto ? (x.foto.startsWith('igdb:') ? x.foto : `fandom:${x.foto}`) : null, encuadre: x.encuadre }, px);
function urlFoto(p, px) {
  // El tamaño justo para el hueco (más si está ampliada).
  const ancho = px * Math.min(2, window.devicePixelRatio || 1) * Math.max(1, Number(p?.encuadre?.zoom) || 1);
  return aTamano(urlOriginal(p), ancho);
}
/** La imagen entera de un personaje (la que se encuadra), o null. */
export function urlOriginal(p) {
  if (p?.foto?.url) return p.foto.url;
  const [t, ...resto] = String(p?.foto_auto ?? '').split(':');
  const r = resto.join(':');
  if (t === 'tmdb') return `https://image.tmdb.org/t/p/w1280${r}`;
  if (t === 'igdb') return `https://images.igdb.com/igdb/image/upload/t_1080p/${r}.jpg`;
  if (t === 'fandom' || t === 'anilist') return r;
  return null;
}
export const hayFoto = (p) => !!urlOriginal(p);
function aTamano(u, ancho) {
  if (!u) return null;
  if (/static\.wikia\.nocookie\.net/.test(u)) return `${u.replace(/\/revision\/latest.*$/, '/revision/latest')}/scale-to-width-down/${ancho <= 220 ? 220 : ancho <= 480 ? 480 : 1000}`;
  if (/image\.tmdb\.org/.test(u)) return u.replace(/\/t\/p\/\w+\//, `/t/p/${ancho <= 340 ? 'w500' : ancho <= 780 ? 'w780' : 'w1280'}/`);
  if (/images\.igdb\.com/.test(u)) return u.replace(/t_\w+\//, ancho <= 700 ? 't_720p/' : 't_1080p/');
  return u;
}
/** Estilo de la imagen según su encuadre { x, y, zoom } (el trozo de la original que se ve). */
function estiloEnc(e) {
  if (!e) return '';
  const x = Number(e.x ?? 50);
  const y = Number(e.y ?? 18);
  const z = Math.max(1, Number(e.zoom) || 1);
  return ` style="object-position:${x}% ${y}%;transform:scale(${z});transform-origin:${x}% ${y}%"`;
}
/** La foto del personaje, cuadrada y con marco (sin foto: su inicial). clase 'alta' = retrato 4:5. */
export function foto(p, px = 64, clase = '') {
  const url = urlFoto(p, px);
  return `<span class="se-foto${clase ? ` ${clase}` : ''}" style="--se:${px}px"><b aria-hidden="true">${esc((p?.nombre ?? '?').trim()[0]?.toUpperCase() ?? '?')}</b>${url ? `<img src="${esc(url)}" alt="" loading="lazy" decoding="async"${estiloEnc(p.encuadre)} onload="this.classList.add('ok')" onerror="this.remove()">` : ''}</span>`;
}
const nombreU = (uid, yo) => (uid === yo ? 'Tú' : datos.usuario(uid)?.nombre ?? 'Alguien');
export const es = (uid, yo) => `<strong>${esc(nombreU(uid, yo))}</strong> ${uid === yo ? 'eres' : 'es'}`;

// El arte de fondo de una saga: en CVJ, el de sus juegos; en CP, el de sus películas o su serie (tabla medios).
const fondos = new Map(); // id de medio → ruta de TMDB
let artesPedidas = '';
const obrasDe = (g) => (/^[sp]/.test(g) ? [g] : [...new Set(deGrupo(g).flatMap((a) => a.personaje.obras ?? []))].slice(0, 8));
function pedirArtes() {
  const ids = [...new Set(estado.asignaciones.filter((a) => a.ambito === 'cp').flatMap((a) => obrasDe(a.grupo)))].filter((x) => /^[ps]\d+$/.test(x) && !fondos.has(x));
  const k = ids.join();
  if (!ids.length || k === artesPedidas) return;
  artesPedidas = k;
  leer(`medios?select=id,fondo&id=in.(${ids.join(',')})`).then((l) => { for (const m of l) fondos.set(m.id, m.fondo ?? null); avisar(); }).catch(() => { artesPedidas = ''; });
}
export function arte(g, ancho = 780) {
  if (ambitoDe(g) === 'cp') {
    if (/^[sp]/.test(g) && !fondos.has(g)) { fondos.set(g, null); leer(`medios?select=id,fondo&id=eq.${g}`).then(([m]) => { if (m?.fondo) { fondos.set(g, m.fondo); avisar(); } }).catch(() => {}); }
    const r = obrasDe(g).map((x) => fondos.get(x)).find(Boolean);
    return r ? `https://image.tmdb.org/t/p/${ancho > 780 ? 'w1280' : 'w780'}${r}` : null;
  }
  const ids = g[0] === 'g' ? datos.juegosDeSaga(g.slice(1)) : [Number(g.slice(1))];
  const j = ids.map((x) => datos.juegoConocido(x)).filter((x) => x?.arte_id).pop(); // el más reciente con arte
  return j ? `https://images.igdb.com/igdb/image/upload/${ancho > 780 ? 't_1080p' : 't_720p'}/${j.arte_id}.jpg` : null;
}
export const fondoHtml = (g, ancho) => { const u = arte(g, ancho); return `<span class="se-arte" aria-hidden="true">${u ? `<img src="${esc(u)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : ''}</span>`; };
/** Cuántas obras tiene: "6 películas", "3 juegos", "Serie". */
export function obrasTexto(g) {
  if (g[0] === 's') return 'Serie';
  if (g[0] === 'p') return 'Película';
  if (g[0] === 'j') return 'Juego';
  const n = g[0] === 'g' ? datos.juegosDeSaga(g.slice(1)).length : new Set((personajes(g) ?? []).flatMap((p) => p.obras ?? [])).size;
  return n ? `${n} ${g[0] === 'g' ? (n === 1 ? 'juego' : 'juegos') : n === 1 ? 'película' : 'películas'}` : 'Saga';
}
/** "Tú y Pablo", "Javi, Nico y Pablo" (yo, el primero). */
export function listaNombres(uids) {
  const yo = usuarioActual()?.id;
  const n = [...uids].sort((a, b) => (b === yo) - (a === yo)).map((u) => nombreU(u, yo));
  return n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`;
}
/** Un personaje asignado en un cartel: su retrato y, encima, quién es. */
export const cara = (a, px = 68) => `
  <span class="se-cara${a.usuario_id === usuarioActual()?.id ? ' mia' : ''}" style="--se-cara:${px}px">
    <span>${foto(a.personaje, px, 'alta')}${avatar(datos.usuario(a.usuario_id), 26)}</span>
    <strong>${esc(a.personaje.nombre)}</strong><small>${esc(nombreU(a.usuario_id, usuarioActual()?.id))}</small>
  </span>`;

/** Una disputa, cara a cara, con los apoyos. compacta = la de la página (con Renunciar). */
export function htmlDisputa(personajeId, { compacta = true } = {}) {
  const l = dePersonaje(personajeId);
  const p = l[0]?.personaje;
  if (!p) return '';
  const yo = usuarioActual()?.id;
  const dentro = l.some((a) => a.usuario_id === yo);
  const mio = miApoyo(personajeId);
  const orden = [...l].sort((a, b) => (b.usuario_id === yo) - (a.usuario_id === yo));
  const apoyos = new Map(orden.map((a) => [a.usuario_id, apoyosA(personajeId, a.usuario_id)]));
  const total = [...apoyos.values()].reduce((n, x) => n + x.length, 0);
  const color = (u) => (u === yo ? 'var(--acento-base, var(--acento))' : datos.usuario(u)?.color ?? '#888');
  const lado = (a) => {
    const ap = apoyos.get(a.usuario_id);
    const et = dentro ? 'span' : 'button';
    return `
      <${et} class="se-lado${mio === a.usuario_id ? ' apoyado' : ''}${a.usuario_id === yo ? ' yo' : ''}"${dentro ? '' : ` type="button" data-se-apoyar="${esc(personajeId)}" data-a="${esc(a.usuario_id)}" aria-pressed="${mio === a.usuario_id}"`}>
        ${mio === a.usuario_id ? '<em>Tu apoyo</em>' : ''}
        ${avatar(datos.usuario(a.usuario_id), 52)}<strong>${esc(nombreU(a.usuario_id, yo))}</strong>
        <span class="se-apoyos">${ap.slice(0, 5).map((u) => avatar(datos.usuario(u), 22)).join('')}</span>
        <small>${ap.length === 1 ? '1 apoyo' : ap.length ? `${ap.length} apoyos` : 'Sin apoyos'}</small>
      </${et}>`;
  };
  const barra = `<span class="se-barra-apoyos" aria-hidden="true">${orden.map((a) => `<i style="flex:${total ? apoyos.get(a.usuario_id).length || 0.0001 : 1};background:${total ? color(a.usuario_id) : 'transparent'}"></i>`).join('')}</span>`;
  const nota = dentro ? 'El resto del grupo apoya a quien prefiera. No decide nada: el personaje sigue en disputa hasta que uno renuncie.'
    : mio ? 'Toca al otro para cambiar tu apoyo, o toca otra vez el mismo para retirarlo. No es vinculante.' : 'Toca a quien prefieras para apoyarle. No es vinculante.';
  return `
    <article class="se-vs${compacta ? '' : ' grande'}" data-k="vs-${esc(personajeId)}" style="--c1:${color(orden[0].usuario_id)};--c2:${color(orden[orden.length - 1].usuario_id)}">
      ${compacta ? '' : `<header>${foto(p, 56, 'alta')}<span><strong>${esc(p.nombre)}</strong><small>${esc(listaNombres(orden.map((a) => a.usuario_id)))} ${dentro ? 'lo queréis' : 'lo quieren'}. Los demás dicen a quién apoyan.</small></span></header>`}
      <div class="se-vs-lados${orden.length > 2 ? ' varios' : ''}">
        ${compacta && orden.length === 2 ? `${lado(orden[0])}<a class="se-vs-centro" href="#" data-se-ir="${esc(p.grupo)}">${foto(p, 64, 'alta')}<strong>${esc(p.nombre)}</strong><b>VS</b></a>${lado(orden[1])}`
    : `${compacta ? `<a class="se-vs-centro" href="#" data-se-ir="${esc(p.grupo)}">${foto(p, 64, 'alta')}<strong>${esc(p.nombre)}</strong></a>` : ''}${orden.map(lado).join('')}`}
      </div>
      ${barra}
      <div class="se-vs-pie"><small>${nota}</small>${dentro ? `<button type="button" class="se-boton" data-se-ceder="${esc(personajeId)}">Renunciar</button>` : ''}</div>
    </article>`;
}

/** En una ficha: "En el grupo: Marcos es Rocky · Nico es Apollo Creed". ids = sus grupos. */
export function htmlEnFicha(ids, titulo, nombres = {}) {
  const yo = usuarioActual()?.id;
  return ids.map((g) => {
    const porPersonaje = new Map();
    for (const a of deGrupo(g).sort((x, y) => porImportancia(x.personaje, y.personaje))) porPersonaje.set(a.personaje_id, [...(porPersonaje.get(a.personaje_id) ?? []), a]);
    return `
      <section class="se-ficha" data-k="se-${esc(g)}">
        ${titulo(ids.length > 1 ? `Soy ese · ${nombres[g] ?? nombreGrupo(g)}` : 'Soy ese')}
        ${porPersonaje.size ? `<span class="se-engrupo">En el grupo</span><div class="se-fila" data-scroll="se-${esc(g)}">${[...porPersonaje.values()].map((as) => `
          <a class="se-mini${as.length > 1 ? ' disputa' : ''}" href="${rutaGrupo(g)}" data-k="${esc(as[0].personaje_id)}">
            ${foto(as[0].personaje, 72)}
            <span>${as.length > 1 ? 'En disputa' : es(as[0].usuario_id, yo)}</span><small>${esc(as[0].personaje.nombre)}</small>
          </a>`).join('')}</div>` : ''}
        <a class="se-entrar" href="${rutaGrupo(g)}">${icono('pacto', { tam: 22, color: 'currentColor' })}<span>${mia(yo, g) ? 'Ver los personajes' : 'Elegir personaje'}</span>${icono('adelante', { tam: 16, color: 'currentColor' })}</a>
      </section>`;
  }).join('');
}

// Su orden (modo "Ordenar", migración 076): usuarios.se_orden = { g: [grupos], p: [personajes] }.
// Lo que no está, detrás y en el orden de siempre.
const ordenDe = (uid) => datos.usuario(uid)?.se_orden ?? {};
const puesto = (lista, id) => { const i = Array.isArray(lista) ? lista.indexOf(id) : -1; return i < 0 ? 1e9 : i; };
/** Sus personajes en su orden (CP: la tarjeta de Mi sala). */
export const enSuOrden = (uid, lista) => { const o = ordenDe(uid).p; return [...lista].sort((x, y) => puesto(o, x.personaje_id) - puesto(o, y.personaje_id) || porImportancia(x.personaje, y.personaje)); };

/** Los personajes de alguien en un perfil: en el de CVJ, también los de CP (si lo tiene activado). */
const suyos = (uid, portal) => enSuOrden(uid, [...asignaciones(portal), ...(portal === 'cvj' ? asignaciones('cp') : [])].filter((a) => a.usuario_id === uid));
export const misPersonajes = suyos;
/** Sus sagas en su orden: sin orden propio, primero las que comparte con más gente. */
const sagasEnOrden = (uid, grupos) => { const o = ordenDe(uid).g; return [...grupos].sort((a, b) => puesto(o, a) - puesto(o, b) || deGrupo(b).length - deGrupo(a).length || nombreGrupo(a).localeCompare(nombreGrupo(b), 'es')); };
const miniSuyo = (a, portal) => `
  <a class="se-mini${enDisputa(a.personaje_id) ? ' disputa' : ''}" href="${rutaPersonaje(a, portal)}" data-k="${esc(a.id)}">
    ${foto(a.personaje, 72)}${marcaCp(a.ambito, portal)}<span><strong>${esc(a.personaje.nombre)}</strong></span><small>${enDisputa(a.personaje_id) ? 'En disputa' : esc(nombreGrupo(a.grupo))}</small>
  </a>`;

/** Todos los de alguien, en rejilla. */
export const htmlPersonajesDe = (uid, portal) => { const l = suyos(uid, portal); return l.length ? `<div class="se-rejilla se-hoja-todos">${l.map((a) => miniSuyo(a, portal)).join('')}</div>` : ''; };

/** En el perfil de CVJ (cp-diseno-v2 15): las sagas que comparte con el grupo, en cartel, y el resto en fichas. */
export function htmlVitrina(uid, portal, titulo) {
  const yo = usuarioActual()?.id;
  const l = suyos(uid, portal);
  const pend = uid === yo ? ambitosDe(portal).flatMap((a) => pendientesPara(yo, a)).length : 0;
  if (!l.length && uid !== yo) return '';
  const compartidas = sagasEnOrden(uid, new Set(l.map((a) => a.grupo))).map((g) => ({ g, as: deGrupo(g) })).filter((x) => x.as.length > 1);
  const bloques = compartidas.slice(0, 3);
  const enBloque = new Set(bloques.map((x) => x.g));
  const resto = l.filter((a) => !enBloque.has(a.grupo));
  const frase = (as) => {
    const disputa = as.find((a) => a.usuario_id === uid && enDisputa(a.personaje_id));
    if (disputa) {
      const quienes = dePersonaje(disputa.personaje_id).map((a) => a.usuario_id);
      return quienes.includes(yo) ? `${listaNombres(quienes.filter((u) => u !== yo))} y tú os disputáis a ${disputa.personaje.nombre}` : `${listaNombres(quienes)} se disputan a ${disputa.personaje.nombre}`;
    }
    return as.slice(0, 3).map((a) => `${nombreU(a.usuario_id, yo)} ${a.usuario_id === yo ? 'eres' : 'es'} ${a.personaje.nombre}`).join(' · ');
  };
  return `
    <section class="se-vitrina" data-k="se-vitrina">
      <div class="se-vit-cab">${titulo('Soy ese')}${pend ? `<a class="se-vit-n" href="${base(portal)}">${pend === 1 ? '1 propuesta' : `${pend} propuestas`}</a>` : ''}${portal === 'cp' && uid === yo && l.length > 1 ? `<button type="button" class="se-vit-ordenar" data-se-ordenar data-portal="${portal}">Ordenar</button>` : ''}<a class="se-vit-todo" href="${base(portal)}">Ver todo ›</a></div>
      ${bloques.map(({ g, as }) => {
    const orden = [...as].sort((a, b) => (b.usuario_id === uid) - (a.usuario_id === uid) || porImportancia(a.personaje, b.personaje));
    return `
        <div class="se-vit-bloque" data-k="vb-${esc(g)}">
          ${fondoHtml(g, 780)}
          <a class="se-vit-fondo" href="${rutaGrupo(g, portal)}" aria-label="${esc(nombreGrupo(g))}"></a>
          <span class="se-vit-texto"><strong>${esc(nombreGrupo(g))}${ambitoDe(g) !== portal ? '<i class="se-cp en-linea">CP</i>' : ''}</strong><small>${esc(frase(orden))}</small></span>
          <span class="se-vit-caras">${orden.slice(0, 2).map((a) => `<a class="se-cara${a.usuario_id === uid ? ' mia' : ''}" href="${rutaPersonaje(a, portal)}" style="--se-cara:62px"><span>${foto(a.personaje, 62, 'alta')}${avatar(datos.usuario(a.usuario_id), 24)}</span><strong>${esc(a.personaje.nombre)}</strong></a>`).join('')}</span>
        </div>`;
  }).join('')}
      ${resto.length ? `<div class="se-vit-fichas">${resto.slice(0, 6).map((a) => `<a href="${rutaPersonaje(a, portal)}" data-k="vf-${esc(a.id)}">${foto(a.personaje, 28)}<strong>${esc(a.personaje.nombre)}</strong>${a.ambito !== portal ? '<i class="se-cp en-linea">CP</i>' : ''}</a>`).join('')}${resto.length > 6 ? `<button type="button" data-se-todos="${esc(uid)}" data-portal="${portal}">+${resto.length - 6}</button>` : ''}</div>` : ''}
      ${!l.length ? '<p class="se-nota">Aún no eres nadie. Elige personaje en la ficha de un juego o en «Ver todo».</p>' : ''}
    </section>`;
}
// "Ver todos": la lista completa en una hoja.
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-se-todos]');
  if (!b) return;
  const l = suyos(b.dataset.seTodos, b.dataset.portal);
  import('./hoja.js').then((m) => m.abrirHoja({
    titulo: 'Soy ese',
    antetitulo: datos.usuario(b.dataset.seTodos)?.nombre ?? '',
    html: `<div class="se-rejilla se-hoja-todos">${l.map((a) => miniSuyo(a, b.dataset.portal)).join('')}</div>`,
    alMontar(cuerpo, cerrar) { cuerpo.addEventListener('click', (ev) => { if (ev.target.closest('a[href]')) cerrar(true); }); },
  }));
});

// ---------------------------------------------------------------------------
// Ordenar mis sagas y mis personajes (arrastrando por el tirador, o con ↑/↓)
// ---------------------------------------------------------------------------
function abrirOrdenar(portal) {
  const yo = usuarioActual()?.id;
  if (!yo) return;
  const mios = suyos(yo, portal);
  const sagas = sagasEnOrden(yo, new Set(mios.map((a) => a.grupo)));
  const fila = (k, cara, nombre, sub) => `
    <li class="se-ord-fila" data-id="${esc(k)}">
      <span class="se-ord-tirador" aria-hidden="true">${icono('arrastrar', { tam: 18, color: 'currentColor' })}</span>
      ${cara}<span class="se-ord-texto"><strong>${esc(nombre)}</strong>${sub ? `<small>${esc(sub)}</small>` : ''}</span>
      <button type="button" class="se-ord-mover" data-mover="-1" aria-label="Subir">${icono('desplegable', { tam: 12, color: 'currentColor' })}</button>
      <button type="button" class="se-ord-mover abajo" data-mover="1" aria-label="Bajar">${icono('desplegable', { tam: 12, color: 'currentColor' })}</button>
    </li>`;
  import('./hoja.js').then((m) => m.abrirHoja({
    titulo: 'Ordenar',
    antetitulo: 'Soy ese',
    html: `
      <div class="se-ordenar">
        <p class="ajustes-nota">Así los verán todos en tu perfil. Arrastra o usa las flechas.</p>
        ${sagas.length > 1 ? `<h3 class="se-ord-titulo">Sagas</h3><ol class="se-ord-lista" data-lista-orden="g">${sagas.map((g) => fila(g, fondoMini(g), nombreGrupo(g), ambitoDe(g) !== portal ? 'CP' : '')).join('')}</ol>` : ''}
        <h3 class="se-ord-titulo">Personajes</h3>
        <ol class="se-ord-lista" data-lista-orden="p">${mios.map((a) => fila(a.personaje_id, foto(a.personaje, 40), a.personaje.nombre, nombreGrupo(a.grupo))).join('')}</ol>
      </div>`,
    alMontar(cuerpo) {
      const guardar = () => {
        const leer = (k) => [...cuerpo.querySelectorAll(`[data-lista-orden="${k}"] > [data-id]`)].map((x) => x.dataset.id);
        const antes = ordenDe(yo);
        // Lo de otro portal que no sale aquí (CP sin activar) conserva su sitio, detrás.
        const g = leer('g').length ? leer('g') : sagas;
        const p = leer('p');
        const nuevo = { g: [...g, ...(antes.g ?? []).filter((x) => !g.includes(x))].slice(0, 300), p: [...p, ...(antes.p ?? []).filter((x) => !p.includes(x))].slice(0, 300) };
        datos.actualizarUsuario(yo, { se_orden: nuevo }, aviso, 'No se ha podido guardar el orden. Se ha deshecho el cambio.');
      };
      cuerpo.addEventListener('click', (e) => {
        const b = e.target.closest('[data-mover]');
        if (!b) return;
        const li = b.closest('[data-id]');
        const otro = b.dataset.mover === '-1' ? li.previousElementSibling : li.nextElementSibling;
        if (!otro) return;
        if (b.dataset.mover === '-1') otro.before(li); else otro.after(li);
        b.focus();
        guardar();
      });
      // Arrastrar por el tirador (ratón y táctil): la fila sigue al dedo entre sus hermanas.
      let arr = null;
      cuerpo.addEventListener('pointerdown', (e) => {
        const t = e.target.closest('.se-ord-tirador');
        if (!t) return;
        e.preventDefault();
        const li = t.closest('[data-id]');
        arr = { li, id: e.pointerId };
        li.classList.add('arrastrando');
        t.setPointerCapture?.(e.pointerId);
      });
      cuerpo.addEventListener('pointermove', (e) => {
        if (!arr || e.pointerId !== arr.id) return;
        const hermanas = [...arr.li.parentElement.children].filter((x) => x !== arr.li);
        const debajo = hermanas.find((x) => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
        if (debajo) { if (debajo !== arr.li.nextElementSibling) debajo.before(arr.li); } else if (arr.li.nextElementSibling) arr.li.parentElement.append(arr.li);
      });
      const soltar = () => { if (!arr) return; arr.li.classList.remove('arrastrando'); arr = null; guardar(); };
      cuerpo.addEventListener('pointerup', soltar);
      cuerpo.addEventListener('pointercancel', soltar);
    },
  }));
}
/** La miniatura de una saga en "Ordenar": su arte o, sin él, un cuadro con la inicial. */
function fondoMini(g) {
  const u = arte(g, 300);
  return u ? `<img class="se-ord-arte" src="${esc(u)}" alt="" loading="lazy">` : `<span class="se-ord-arte">${esc(nombreGrupo(g).slice(0, 1))}</span>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-se-ordenar]');
  if (!b) return;
  e.preventDefault();
  abrirOrdenar(b.dataset.portal || 'cvj');
});

/** Acceso redondo (como "Proponer" en Inicio), con los pactos que me esperan. */
export function acceso(ambito) {
  const n = ambitosDe(ambito).flatMap((a) => pendientesPara(usuarioActual()?.id, a)).length;
  return `<a class="el-grupo-persona el-grupo-propuestas" href="${base(ambito)}" data-k="se-acceso"><span class="propuestas-acceso" aria-hidden="true">${icono('pacto', { tam: 28, color: 'currentColor' })}${n ? `<b class="propuestas-acceso-n">${n}</b>` : ''}</span><span>Soy ese</span></a>`;
}

// ---------------------------------------------------------------------------
// Actividad y avisos
// ---------------------------------------------------------------------------
export const pactos = (ambito) => propuestas(ambito).filter((p) => p.estado === 'aceptada' && p.respondida_en);
export const eventosActividad = (ambito) => pactos(ambito).map((p) => ({ p, fecha: p.respondida_en }));

/** "Marcos y Nico han sellado un pacto: Rocky y Apollo Creed". */
export function frasePacto(p) {
  const de = `<strong>${esc(datos.usuario(p.de)?.nombre ?? '')}</strong>`;
  const para = `<strong>${esc(datos.usuario(p.para)?.nombre ?? '')}</strong>`;
  return p.otro ? `${de} y ${para} han sellado un pacto: ${esc(p.otro.nombre)} y ${esc(p.personaje.nombre)}`
    : `${de} y ${para} han sellado un pacto: ${para} es ${esc(p.personaje.nombre)}`;
}
export function filaActividad({ p, fecha }, ahora = new Date()) {
  return `
    <a class="actividad-fila se-actividad" href="${rutaGrupo(p.grupo)}" data-k="pacto-${esc(p.id)}">
      <span class="se-actividad-fotos">${p.otro ? foto(p.otro, 40) : avatar(datos.usuario(p.de), 40)}${foto(p.personaje, 40)}</span>
      <div class="actividad-texto"><span class="actividad-frase">${frasePacto(p)}</span><span class="actividad-cementerio-extra">${esc(nombreGrupo(p.grupo))}</span><span class="actividad-tiempo" data-fecha="${esc(fecha)}">${tiempoRelativo(fecha, ahora)}</span></div>
      ${icono('lacre', { tam: 28, color: 'var(--se-lacre)', trazo: 'var(--se-papel)' })}
    </a>`;
}

/** Un aviso de "Soy ese": { titulo (html), extra }, o null si no lo es. */
export function textoAviso(tipo, quien, d = {}) {
  const p = `<strong>${esc(d.personaje ?? 'un personaje')}</strong>`;
  const t = {
    se_propuesta: `¿Pacto? ${quien} te propone ser ${p}`,
    se_aceptada: `${quien} ha aceptado el pacto: es ${p}`,
    se_rechazada: `${quien} ha rechazado el pacto: no será ${p}`,
    se_disputa: `${quien} también quiere ser ${p}: está en disputa`,
    se_renuncia: `${quien} ha renunciado a ser ${p}`,
    se_resuelta: `${quien} se retira: ${p} es tuyo`,
    se_anulado: d.lineas?.length > 1 ? 'Se han anulado cosas tuyas de «Soy ese»' : esc(d.lineas?.[0] ?? 'Se ha anulado algo tuyo de «Soy ese»'),
    se_foto: `${quien} ha ${d.reencuadre ? 'reencuadrado' : 'cambiado'} la foto de ${p}`,
    se_eliminado: `Se ha eliminado el personaje ${p}`,
    se_solicitud: d.solicitud === 'segundo' ? `${quien} ya es <strong>${esc(d.ya ?? '')}</strong> y pide ser también ${p}` : d.solicitud === 'foto' ? `${quien} pide cambiar la foto de ${p}` : `${quien} pide crear el personaje ${p}`,
    se_solicitud_si: d.solicitud === 'segundo' ? `Aprobado: también eres ${p}` : d.solicitud === 'foto' ? `Aprobada tu petición: nueva foto de ${p}` : `Aprobada tu petición: ya existe ${p}`,
    se_solicitud_no: d.solicitud === 'segundo' ? (d.n_negados > 1 ? `No se ha aprobado ninguno: ${p}` : `No puedes ser también ${p}`) : `Tu petición sobre ${p} no ha salido adelante`,
  }[tipo];
  if (tipo === 'se_solicitud_si' && (d.negados || d.permiso)) {
    return { titulo: t, extra: [d.saga, d.negados && `Sin aprobar: ${d.negados}`, d.permiso && 'Puedes elegir más de esta saga sin pedir permiso'].filter(Boolean).map(esc).join(' · ') };
  }
  if (tipo === 'se_foto') return { titulo: t, extra: `<span class="se-antes"><span>${foto({ ...d.antes, nombre: d.personaje }, 64)}<i>Antes</i></span>${icono('adelante', { tam: 16, color: 'currentColor' })}<span>${foto({ ...d.despues, nombre: d.personaje }, 64)}<i>Ahora</i></span></span>` };
  return t ? { titulo: t, extra: d.lineas?.length > 1 ? d.lineas.map((x) => `<span class="se-anulado">${esc(x)}</span>`).join('') : esc(d.saga ?? '') } : null;
}
export const ICONO_AVISO = { se_propuesta: 'pacto', se_aceptada: 'lacre', se_rechazada: 'abandonado', se_disputa: 'pacto', se_renuncia: 'abandonado', se_resuelta: 'lacre', se_solicitud: 'imagen', se_foto: 'imagen', se_solicitud_si: 'lacre', se_solicitud_no: 'abandonado', se_eliminado: 'abandonado', se_anulado: 'abandonado' };
