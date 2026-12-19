// =============================================================================
// CVJ · Edge Function "igdb": proxy de la API de IGDB (Twitch).
// Todo en un archivo para poder pegarlo en el editor de funciones del panel de
// Supabase. Secretos necesarios: TWITCH_CLIENT_ID y TWITCH_CLIENT_SECRET.
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase solo.
// Desplegar con "Verify JWT" / "Enforce JWT verification" DESACTIVADO.
//
// Peticiones (POST, JSON):
//   { "accion": "buscar", "texto": "ghost" }
//   { "accion": "juego",  "igdb_id": 1942 }
//   { "accion": "tipos" }   (depuración: tipos de juego de IGDB y los que se usan)
//   { "accion": "depurar", "texto": "cyberpunk" }   (depuración: qué devuelve cada consulta)
//   { "accion": "emparejar", "nombre": "Ghost of Tsushima™", "title_id": "CUSA13323", "plataforma": "PS4",
//     "primera_vez": "2021-03-01T...", "valorados": [1, 2] }
//       (lo usa la función psn: juego o colección de IGDB de un título de PlayStation, con su
//        confianza 0-100; por debajo de 75 no se acepta y se devuelve como propuesta)
//   { "accion": "clasificar" }   (temas, modos, perspectiva, desarrolladoras y franquicia de los que no los tienen; 500 por llamada)
//   { "accion": "revisar_juegos" }   (rellena es_online y relaciones en los juegos que no las tienen)
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import * as fandom from "./fandom.ts";
import * as wikidata from "./wikidata.ts";
import { datosEnlace } from "./musica.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

const CLIENT_ID = Deno.env.get("TWITCH_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("TWITCH_CLIENT_SECRET") ?? "";

const sb = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);

// -----------------------------------------------------------------------------
// Utilidades de respuesta
// -----------------------------------------------------------------------------
function json(cuerpo: unknown, estado = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status: estado,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });
}

class ErrorPublico extends Error {
  constructor(mensaje: string, public estado = 400) {
    super(mensaje);
  }
}

// -----------------------------------------------------------------------------
// Token de Twitch (client_credentials), guardado en la tabla igdb_token
// -----------------------------------------------------------------------------
let tokenMemoria: { token: string; expira: number } | null = null;
const MARGEN_MS = 5 * 60 * 1000; // renovar 5 min antes de que caduque

async function obtenerToken(forzarNuevo = false): Promise<string> {
  const ahora = Date.now();
  if (!forzarNuevo && tokenMemoria && tokenMemoria.expira - MARGEN_MS > ahora) {
    return tokenMemoria.token;
  }

  if (!forzarNuevo) {
    const { data, error } = await sb
      .from("igdb_token")
      .select("access_token, expira_en")
      .eq("id", 1)
      .maybeSingle();
    if (error) console.error("Leyendo igdb_token:", error.message);
    if (data) {
      const expira = new Date(data.expira_en).getTime();
      if (expira - MARGEN_MS > ahora) {
        tokenMemoria = { token: data.access_token, expira };
        return data.access_token;
      }
    }
  }

  if (!CLIENT_ID || !CLIENT_SECRET) {
    throw new ErrorPublico("Faltan los secretos TWITCH_CLIENT_ID / TWITCH_CLIENT_SECRET", 500);
  }

  const url = new URL("https://id.twitch.tv/oauth2/token");
  url.searchParams.set("client_id", CLIENT_ID);
  url.searchParams.set("client_secret", CLIENT_SECRET);
  url.searchParams.set("grant_type", "client_credentials");
  const r = await fetch(url, { method: "POST" });
  if (!r.ok) {
    console.error("Twitch token:", r.status, await r.text());
    throw new ErrorPublico("Twitch no ha dado el token (revisa los secretos)", 502);
  }
  const t = await r.json() as { access_token: string; expires_in: number };
  const expira = ahora + t.expires_in * 1000;
  tokenMemoria = { token: t.access_token, expira };

  const { error } = await sb.from("igdb_token").upsert({
    id: 1,
    access_token: t.access_token,
    expira_en: new Date(expira).toISOString(),
  });
  if (error) console.error("Guardando igdb_token:", error.message);

  return t.access_token;
}

// IGDB admite 4 peticiones por segundo. Se espacian (en esta instancia) y, si aun así
// responde 429, se espera y se reintenta (hasta 4 veces) en vez de fallar.
const ESPACIO_MS = 280;
let siguienteHueco = 0;
async function turno() {
  const ahora = Date.now();
  const espera = Math.max(0, siguienteHueco - ahora);
  siguienteHueco = Math.max(ahora, siguienteHueco) + ESPACIO_MS;
  if (espera) await new Promise((r) => setTimeout(r, espera));
}

async function igdb<T = unknown>(endpoint: string, consulta: string): Promise<T> {
  let token = await obtenerToken();
  const pedir = (tk: string) =>
    fetch(`https://api.igdb.com/v4/${endpoint}`, {
      method: "POST",
      headers: {
        "Client-ID": CLIENT_ID,
        "Authorization": `Bearer ${tk}`,
        "Accept": "application/json",
        "Content-Type": "text/plain",
      },
      body: consulta,
    });

  await turno();
  let r = await pedir(token);
  if (r.status === 401 || r.status === 403) {
    token = await obtenerToken(true); // token revocado o caducado: pedir otro
    await turno();
    r = await pedir(token);
  }
  for (let intento = 1; r.status === 429 && intento <= 4; intento++) {
    await new Promise((res) => setTimeout(res, 600 * intento));
    await turno();
    r = await pedir(token);
  }
  if (!r.ok) {
    const txt = await r.text();
    console.error(`IGDB ${endpoint}:`, r.status, txt);
    throw new ErrorPublico(r.status === 429 ? "IGDB está saturado, prueba en un momento" : "IGDB ha fallado", 502);
  }
  return await r.json() as T;
}

// -----------------------------------------------------------------------------
// Normalizado de datos
// -----------------------------------------------------------------------------
// Abreviaturas de IGDB → nombres cortos de la app.
const PLATAFORMAS: Record<string, string> = {
  "PS5": "PS5", "PS4": "PS4", "PS3": "PS3", "PS2": "PS2", "PS1": "PS1", "PSX": "PS1",
  "PSV": "PS Vita", "Vita": "PS Vita", "PSP": "PSP",
  "PC": "PC", "Win": "PC", "Mac": "Mac", "Linux": "Linux",
  "Series X|S": "Xbox", "XSX": "Xbox", "XONE": "Xbox", "XBOX": "Xbox", "X360": "Xbox 360",
  "Switch": "Switch", "NSW": "Switch", "Switch 2": "Switch 2", "NSW2": "Switch 2",
  "WiiU": "Wii U", "Wii": "Wii", "3DS": "3DS", "NDS": "DS",
  "iOS": "iOS", "Android": "Android", "Stadia": "Stadia",
};
const ORDEN_PLATAFORMAS = ["PS5", "PS4", "PC", "Xbox", "Switch 2", "Switch"];

type PlataformaIGDB = { abbreviation?: string; name?: string };

function normalizarPlataformas(lista?: PlataformaIGDB[]): string[] {
  const salida = new Set<string>();
  for (const p of lista ?? []) {
    const abr = (p.abbreviation ?? "").trim();
    const nombre = PLATAFORMAS[abr] ?? (abr || (p.name ?? "").trim());
    if (nombre) salida.add(nombre);
  }
  return [...salida].sort((a, b) => {
    const ia = ORDEN_PLATAFORMAS.indexOf(a);
    const ib = ORDEN_PLATAFORMAS.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
}

const GENEROS: Record<string, string> = {
  "Adventure": "Aventura", "Role-playing (RPG)": "RPG", "Shooter": "Shooter",
  "Platform": "Plataformas", "Puzzle": "Puzle", "Racing": "Carreras",
  "Strategy": "Estrategia", "Real Time Strategy (RTS)": "Estrategia en tiempo real",
  "Turn-based strategy (TBS)": "Estrategia por turnos", "Tactical": "Táctico",
  "Sport": "Deportes", "Fighting": "Lucha", "Simulator": "Simulación", "Indie": "Indie",
  "Arcade": "Arcade", "Hack and slash/Beat 'em up": "Hack and slash", "Music": "Música",
  "Point-and-click": "Point and click", "Card & Board Game": "Cartas y tablero",
  "MOBA": "MOBA", "Pinball": "Pinball", "Quiz/Trivia": "Preguntas", "Visual Novel": "Novela visual",
};

// Temas, modos de juego y perspectivas de IGDB, en español (la app agrupa los finos).
const TEMAS: Record<string, string> = {
  "Action": "Acción", "Fantasy": "Fantasía", "Science fiction": "Ciencia ficción", "Horror": "Terror",
  "Thriller": "Suspense", "Survival": "Supervivencia", "Historical": "Histórico", "Stealth": "Sigilo",
  "Comedy": "Comedia", "Business": "Gestión", "Drama": "Drama", "Non-fiction": "No ficción",
  "Sandbox": "Sandbox", "Educational": "Educativo", "Kids": "Infantil", "Open world": "Mundo abierto",
  "Warfare": "Bélico", "Party": "Party", "4X (explore, expand, exploit, and exterminate)": "4X",
  "Erotic": "Erótico", "Mystery": "Misterio", "Romance": "Romance",
};
const MODOS: Record<string, string> = {
  "Single player": "Un jugador", "Multiplayer": "Multijugador", "Co-operative": "Cooperativo",
  "Split screen": "Pantalla dividida", "Massively Multiplayer Online (MMO)": "MMO", "Battle Royale": "Battle royale",
};
const PERSPECTIVAS: Record<string, string> = {
  "First person": "Primera persona", "Third person": "Tercera persona", "Bird view / Isometric": "Cenital o isométrica",
  "Side view": "Lateral", "Text": "Texto", "Auditory": "Auditiva", "Virtual Reality": "Realidad virtual",
};
const traducir = (lista: { name?: string }[] | undefined, mapa: Record<string, string>) =>
  [...new Set((lista ?? []).map((x) => (x.name ? mapa[x.name] ?? x.name : "")).filter(Boolean))];

function anio(fecha?: number): number | null {
  return fecha ? new Date(fecha * 1000).getUTCFullYear() : null;
}

function escaparTexto(t: string): string {
  return t.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

// -----------------------------------------------------------------------------
// Acciones
// -----------------------------------------------------------------------------
type JuegoIGDB = {
  id: number;
  name: string;
  slug?: string;
  first_release_date?: number;
  cover?: { image_id?: string };
  platforms?: PlataformaIGDB[];
  genres?: { name: string }[];
  involved_companies?: { developer?: boolean; company?: { name?: string } }[];
  summary?: string;
  total_rating_count?: number;
  hypes?: number;
  rating?: number;
  game_type?: number | { id: number } | null;
  game_modes?: { name?: string }[];
  themes?: { name?: string }[];
  keywords?: { name?: string }[];
  alternative_names?: { name?: string }[];
  version_parent?: number | null;
  parent_game?: number | null;
  remakes?: number[];
  remasters?: number[];
  ports?: number[];
  expanded_games?: number[];
  bundles?: number[];
  collections?: { id: number; name?: string }[];
  franchises?: { id: number; name?: string }[];
  franchise?: { id: number; name?: string } | null;
  player_perspectives?: { name?: string }[];
};

/** Lo que usan las estadísticas: géneros, temas, modos, perspectiva, desarrolladoras y franquicia. */
function clasificacionDe(j: JuegoIGDB) {
  const devs = [...new Set((j.involved_companies ?? []).filter((c) => c.developer).map((c) => c.company?.name ?? "").filter(Boolean))];
  return {
    generos: traducir(j.genres, GENEROS),
    temas: traducir(j.themes, TEMAS),
    modos: traducir(j.game_modes, MODOS),
    perspectivas: traducir(j.player_perspectives, PERSPECTIVAS),
    desarrolladora: devs[0] ?? null,
    desarrolladoras: devs.slice(0, 3),
    franquicia: j.franchise?.name ?? j.franchises?.[0]?.name ?? null,
  };
}

// -----------------------------------------------------------------------------
// Tipos de juego (game_type sustituye al antiguo "category").
// Los ids se leen de /v4/game_types por su nombre y se guardan en memoria; si esa
// consulta falla, se usan los de respaldo (comprobados con la acción "tipos").
// Se aceptan: juego principal, remake, remaster, port, expansión independiente y
// juego ampliado (p. ej. Persona 5 Royal). Fuera: DLC, expansiones, bundles,
// packs, mods, episodios, temporadas, forks y actualizaciones.
// -----------------------------------------------------------------------------
const NOMBRES_TIPOS_VALIDOS = ["main game", "remake", "remaster", "port", "standalone expansion", "expanded game"];
const IDS_RESPALDO = [0, 4, 8, 9, 10, 11];
let tiposCache: { ids: number[]; todos: { id: number; type: string }[]; origen: string } | null = null;

/** Id del tipo "bundle" (colecciones): Buscar las excluye, el emparejamiento de PSN no. */
async function idBundle(): Promise<number> {
  const t = await tiposValidos();
  return t.todos.find((x) => String(x.type).trim().toLowerCase() === "bundle")?.id ?? 3;
}

async function tiposValidos() {
  if (tiposCache) return tiposCache;
  try {
    const todos = await igdb<{ id: number; type: string }[]>("game_types", "fields id,type; limit 50; sort id asc;");
    const ids = todos
      .filter((t) => NOMBRES_TIPOS_VALIDOS.includes(String(t.type).trim().toLowerCase()))
      .map((t) => t.id);
    if (ids.length >= 3) {
      tiposCache = { ids, todos, origen: "game_types" };
      return tiposCache;
    }
    console.error("game_types sin los nombres esperados:", JSON.stringify(todos));
  } catch (e) {
    console.error("No se han podido leer los game_types:", (e as Error).message);
  }
  // Sin cachear el respaldo: se reintenta en la próxima búsqueda.
  return { ids: IDS_RESPALDO, todos: [], origen: "respaldo" };
}

const CAMPOS_LISTA =
  "name,first_release_date,cover.image_id,platforms.abbreviation,platforms.name,total_rating_count,hypes,rating,game_type";
const CAMPOS_RELACIONES =
  "game_type,version_parent,parent_game,remakes,remasters,ports,expanded_games,bundles,collections.name,franchises.name,franchise.name";
const CAMPOS_FICHA =
  `name,slug,first_release_date,summary,cover.image_id,platforms.abbreviation,platforms.name,genres.name,involved_companies.developer,involved_companies.company.name,game_modes.name,themes.name,keywords.name,player_perspectives.name,${CAMPOS_RELACIONES}`;
const CAMPOS_EMPAREJAR = `${CAMPOS_LISTA},alternative_names.name,game_localizations.name,version_parent,parent_game`;

// <puntuacion> (bloque sin dependencias: se prueba en local con node)
/** minúsculas, sin tildes ni signos: "Ghost of Yōtei!" → "ghost of yotei" */
export function normalizar(t: string): string {
  return String(t ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type Candidato = {
  name: string;
  first_release_date?: number;
  cover?: { image_id?: string };
  total_rating_count?: number;
  hypes?: number;
  posicionBusqueda?: number; // posición en el "search" de IGDB (0 = la mejor)
  game_type?: number | { id: number } | null;
};

const ANIO_SEG = 365 * 86400;
const TIPO_JUEGO_AMPLIADO = 10; // "Expanded Game": Director's Cut, Royal...

/**
 * Puntuación propia para ordenar resultados:
 *  - popularidad (log del número de valoraciones en IGDB) pesa mucho;
 *  - extra por novedad (últimos 3 años) y "hypes" de lo reciente o por salir;
 *  - las ediciones ampliadas (Director's Cut...) bajan un poco;
 *  - bonus si el nombre empieza por el texto, más si coincide exactamente;
 *  - un poco por la relevancia de IGDB y por contener todas las palabras;
 *  - ligera penalización sin portada o sin fecha.
 */
export function puntuar(j: Candidato, texto: string, ahoraSeg = Date.now() / 1000): number {
  const q = normalizar(texto);
  const n = normalizar(j.name);
  const palabras = q.split(" ").filter(Boolean);
  let p = 0;

  p += 3 * Math.log10(1 + (j.total_rating_count ?? 0));

  // Novedad: lo de los últimos 3 años sube (tiene menos valoraciones solo por ser nuevo)
  // y lo que aún no ha salido o salió hace menos de 2 años cuenta sus "hypes".
  const fecha = j.first_release_date;
  const edad = fecha ? (ahoraSeg - fecha) / ANIO_SEG : null;
  if (edad !== null && edad < 3) p += 2.5 * (1 - Math.max(0, edad) / 3);
  if ((edad === null || edad < 2) && j.hypes) p += 1.5 * Math.log10(1 + j.hypes);

  // Ediciones ampliadas (Director's Cut...) por debajo del juego original.
  const tipo = typeof j.game_type === "object" && j.game_type !== null ? j.game_type.id : j.game_type;
  if (tipo === TIPO_JUEGO_AMPLIADO) p -= 2;

  if (n === q) p += 6;
  else if (n.startsWith(q)) p += 3;
  else if (n.split(" ").some((w, i, ws) => ws.slice(i).join(" ").startsWith(q))) p += 1.5; // "the legend of zelda" con "zelda"

  // Todas las palabras presentes (la última puede estar a medias).
  const ws = n.split(" ");
  const todas = palabras.every((w, i) =>
    i === palabras.length - 1 ? ws.some((x) => x.startsWith(w)) : ws.includes(w) || ws.some((x) => x.startsWith(w))
  );
  if (todas) p += 1;

  if (j.posicionBusqueda !== undefined) p += 1.2 * (1 - j.posicionBusqueda / 50);

  if (!j.cover?.image_id) p -= 1.5;
  if (!fecha) p -= 1;

  return p;
}

/** Une las dos listas sin duplicados y las ordena por puntuación. */
export function ordenar<T extends Candidato & { id: number }>(busqueda: T[], parcial: T[], texto: string, max = 20): T[] {
  const porId = new Map<number, T>();
  busqueda.forEach((j, i) => porId.set(j.id, { ...j, posicionBusqueda: i }));
  for (const j of parcial) if (!porId.has(j.id)) porId.set(j.id, j);
  const ahora = Date.now() / 1000;
  return [...porId.values()]
    .map((j) => ({ j, p: puntuar(j, texto, ahora) }))
    .sort((a, b) => b.p - a.p)
    .slice(0, max)
    .map((x) => x.j);
}

/**
 * ¿Juego online / sin final? (Fortnite, Rocket League, Warzone...)
 *  - modo MMO o Battle Royale;
 *  - multijugador sin modo de un jugador;
 *  - multijugador y etiquetado como free-to-play / juego como servicio / esports.
 */
export function detectarOnline(j: { game_modes?: { name?: string }[]; themes?: { name?: string }[]; keywords?: { name?: string }[] }): boolean {
  const modos = (j.game_modes ?? []).map((m) => normalizar(m.name ?? ""));
  const etiquetas = [...(j.themes ?? []), ...(j.keywords ?? [])].map((k) => normalizar(k.name ?? ""));
  const unJugador = modos.some((m) => m.includes("single player"));
  const masivo = modos.some((m) => m.includes("massively multiplayer") || m.includes("mmo") || m.includes("battle royale"));
  const multi = modos.some((m) => m.includes("multiplayer") || m.includes("co operative") || m.includes("split screen"));
  const servicio = etiquetas.some((k) =>
    /^(free to play|games as a service|game as a service|live service|live service game|esports|e sports|battle royale)$/.test(k)
  );
  if (masivo) return true;
  if (multi && !unJugador) return true;
  return multi && servicio;
}

// ----- Emparejar títulos de PlayStation --------------------------------------
const EDICIONES = /\b(standard|digital|deluxe|ultimate|gold|complete|definitive|premium|special|collector s|game of the year|goty|launch|day one|cross gen|estandar|digital deluxe|completa|definitiva|del juego del ano)\s+(edition|edicion|bundle)\b/g;

/** "Ghost of Tsushima™ PS4 & PS5 Edición Estándar" → "ghost of tsushima" */
export function limpiarNombrePsn(nombre: string, sinRemaster = false): string {
  let n = String(nombre ?? "")
    .replace(/[™®©]/g, "")
    .replace(/['’`´]/g, "") // "Tom Clancy's" → "tom clancys"
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(ps4|ps5)\s+version\b/g, " ")
    .replace(/\bversion\s+(ps4|ps5)\b/g, " ")
    .replace(/\bplay\s*station\s*(4|5)\b/g, " ")
    .replace(/\b(ps4|ps5)(\s+(and|y)?\s*(ps4|ps5))?\b/g, " ")
    .replace(EDICIONES, " ")
    .replace(/\b(edition|edicion)\s+(estandar|standard|digital|deluxe|completa|definitiva)\b/g, " ")
    .replace(/\s+(edition|edicion)\s*$/g, " ")
    .replace(/\bremasterizad[oa]\b/g, "remastered");
  if (sinRemaster) n = n.replace(/\b(remastered|remasterizado|remaster)\b/g, " ");
  return n.replace(/\s+/g, " ").trim();
}

/** ¿Es claramente el mismo juego? (nombres ya limpios). Nunca empareja secuelas numeradas. */
export function claramenteIgual(a: string, b: string): boolean {
  if (!a || !b) return false;
  if (a === b) return true;
  const sinArticulo = (x: string) => x.replace(/^(the|el|la|los|las)\s+/, "");
  if (sinArticulo(a) === sinArticulo(b)) return true;
  const [corto, largo] = a.length <= b.length ? [a, b] : [b, a];
  if (corto.length >= 6 && largo.startsWith(corto + " ") && corto.length / largo.length >= 0.8) {
    const resto = largo.slice(corto.length + 1);
    if (!/^(\d+|[ivx]+)\b/.test(resto)) return true;
  }
  const ta = new Set(a.split(" "));
  const tb = new Set(b.split(" "));
  const comunes = [...ta].filter((x) => tb.has(x)).length;
  const numeros = (t: Set<string>) => [...t].filter((x) => /^(\d+|[ivx]+)$/.test(x)).sort().join(",");
  if (numeros(ta) !== numeros(tb)) return false; // "spider man 2" ≠ "spider man"
  return comunes / new Set([...ta, ...tb]).size >= 0.85 && Math.min(ta.size, tb.size) >= 2;
}

type CandidatoEmparejar = Candidato & {
  id: number;
  alternative_names?: { name?: string }[];
  game_localizations?: { name?: string }[];
  platforms?: { abbreviation?: string; name?: string }[];
  version_parent?: number | null;
  parent_game?: number | null;
};

const TIPO_BUNDLE_RESPALDO = 3;
const UMBRAL_ACEPTAR = 75;
const SINONIMOS: [RegExp, string][] = [
  [/\btrilogia\b/g, "trilogy"], [/\bcoleccion\b/g, "collection"], [/\bantologia\b/g, "anthology"],
  [/\blegado\b/g, "legacy"], [/\bladrones\b/g, "thieves"], [/\bedicion\b/g, "edition"],
];
const VACIAS = /^(the|of|de|del|la|el|los|las|and|y|a)$/;
const sinArt = (x: string) => x.replace(/^(the|el|la|los|las)\s+/, "");

// ----- Simplificar títulos (emparejar y buscador) ------------------------------
// Palabras de edición, en español e inglés, y de plataforma, que sobran para buscar.
const PALABRAS_EDICION = new Set(("edicion edition ediciones deluxe gold ultimate complete completa goty definitive definitiva " +
  "standard estandar digital bundle pack premium special especial collectors coleccionista anniversary aniversario " +
  "enhanced mejorada directors cut corte director royal legendary legendaria ultra super deluxe launch day one " +
  "season pass cross gen version").split(" "));
const PLATAFORMA_EN_TITULO = /\b(ps4|ps5|playstation \d|xbox series x s|xbox series x|xbox series|xbox one|xbox 360|xbox|for windows 10|for windows|windows 10|windows|pc|para xbox series x s|para xbox one|para xbox)\b/g;
const PARECE_EDICION = /\b(edicion|edition|deluxe|gold|ultimate|complete|completa|goty|definitive|definitiva|standard|estandar|digital|bundle|premium|special|especial|anniversary|aniversario|enhanced|directors cut|royal|legendary|ps4|ps5|xbox|windows|pc|remastered|remasterizad[oa]|vacio)\b/;

/** Sin lo que va detrás de ":", " - " o "–" si parece una edición ("Hollow Knight: Edición Corazón Vacío" → "Hollow Knight"). */
export function sinSufijoEdicion(nombre: string): string {
  const crudo = String(nombre ?? "").replace(/[™®©]/g, "");
  const m = crudo.match(/^(.*?)\s*(?::|\s[-–—]\s|\s[-–—]|[-–—]\s)\s*(.+)$/);
  if (!m) return limpiarNombrePsn(crudo);
  const resto = limpiarNombrePsn(m[2]);
  return PARECE_EDICION.test(resto) || !resto ? limpiarNombrePsn(m[1]) : limpiarNombrePsn(crudo);
}

/** Sin palabras de edición ni de plataforma en ningún sitio (con cuidado: "remastered" se queda). */
export function sinPalabrasEdicion(limpio: string): string {
  const sinPlat = limpio.replace(PLATAFORMA_EN_TITULO, " ").replace(/\s+/g, " ").trim();
  const quedan = sinPlat.split(" ").filter((w) => !PALABRAS_EDICION.has(w));
  return quedan.join(" ").trim();
}

const VACIA = /^(the|of|de|del|la|el|los|las|and|y|a|en|to|for|para)$/;
/**
 * Textos que se van probando, de más a menos exacto:
 *  1) el nombre limpio; 2) sin el sufijo de edición; 3) sin palabras de edición ni
 *  plataforma; 4) quitando palabras del final una a una (quedan al menos 2
 *  significativas, o 1 si es larga). Sin repetidos.
 */
export function variantesBusqueda(nombre: string): string[] {
  const limpio = limpiarNombrePsn(nombre);
  const salida = [limpio, sinSufijoEdicion(nombre), sinPalabrasEdicion(sinSufijoEdicion(nombre)), sinPalabrasEdicion(limpio)];
  const base = salida[2] || salida[0];
  const palabras = base.split(" ").filter(Boolean);
  // Quitando palabras del principio ("tom clancys rainbow six siege" → "rainbow six siege"),
  // antes que los recortes del final: suelen ser marcas o sagas que IGDB no pone.
  for (let n = 1; n <= 2 && palabras.length - n >= 2; n++) salida.push(palabras.slice(n).join(" "));
  for (let n = palabras.length - 1; n >= 1; n--) {
    const trozo = palabras.slice(0, n);
    const significativas = trozo.filter((w) => !VACIA.test(w) && w.length >= 3);
    if (significativas.length >= 2 || (significativas.length === 1 && significativas[0].length >= 5 && n === 1)) salida.push(trozo.join(" "));
    if (salida.length >= 12) break;
  }
  // Colecciones en español con la palabra al final, como suelen llamarse en inglés
  // ("trilogia mafia" → "mafia trilogy").
  const t = base.match(/^(trilogia|coleccion|antologia|trilogy|collection|anthology)\s+(.+)$/);
  if (t) salida.splice(1, 0, `${t[2]} ${({ trilogia: "trilogy", coleccion: "collection", antologia: "anthology" } as Record<string, string>)[t[1]] ?? t[1]}`);
  return [...new Set(salida.map((x) => x.trim()).filter((x) => x.length >= 2))];
}

/**
 * Para BUSCAR en IGDB, las palabras que llevaban apóstrofo lo recuperan: el nombre limpio
 * ("thats you", para comparar) no lo encuentra el buscador de IGDB, que sí encuentra
 * "that's you" ("That's You!", "Don't Starve", "Assassin's Creed"). Cualquier apóstrofo
 * (' ’ ` ´ ʼ) vale como '. → q con esas palabras cambiadas.
 */
export function conApostrofos(nombre: string, q: string): string {
  const mapa = new Map<string, string>();
  const crudo = String(nombre ?? "").replace(/[™®©]/g, "").replace(/[’‘`´ʼ]/g, "'")
    .normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  for (const w of crudo.match(/[a-z0-9]+(?:'[a-z0-9]+)+/g) ?? []) mapa.set(w.replace(/'/g, ""), w);
  return mapa.size ? q.split(" ").map((w) => mapa.get(w) ?? w).join(" ") : q;
}

/** Bolsa de palabras (sin orden ni artículos, con sinónimos): "trilogia mafia" = "mafia trilogy". */
export function bolsa(limpio: string): string {
  let x = limpio;
  for (const [r, t] of SINONIMOS) x = x.replace(r, t);
  return x.split(" ").filter((w) => w && !VACIAS.test(w)).sort().join(" ");
}

export const pareceColeccion = (limpio: string) =>
  /\b(trilogy|trilogia|collection|coleccion|bundle|pack|anthology|antologia|compilation|double pack|2 in 1|3 in 1)\b/.test(limpio);

/** Año que se deduce del nombre: "f1 2021" → 2021, "nba 2k24" → 2024, "fifa 22" → 2022. */
export function anioDelNombre(limpio: string): number | null {
  const a = limpio.match(/\b(19[89]\d|20[0-4]\d)\b/);
  if (a) return Number(a[1]);
  const k = limpio.match(/\b2k(\d\d)\b/);
  if (k) return 2000 + Number(k[1]);
  const d = limpio.match(/^(fifa|madden nfl|nhl|ea sports fc|fc|pes|pro evolution soccer|nba live|mlb the show|f1|wrc|efootball pes|ufc|pga tour|nba)\s(\d\d)$/);
  return d ? 2000 + Number(d[2]) : null;
}

/**
 * Parecido de nombre (0-60). Solo cuentan nombres iguales tras limpiarlos (o con
 * otro orden de palabras, o un nombre alternativo de IGDB). Que coincidan algunas
 * palabras da 30 como mucho: nunca basta para aceptar.
 */
/** Alguna letra que no es del alfabeto latino (cirílico, coreano, japonés...). */
const OTRO_ALFABETO = /(?!\p{Script=Latin})\p{L}/u;

export function puntuarNombre(limpio: string, c: { name: string; alternative_names?: { name?: string }[]; game_localizations?: { name?: string }[] }): number {
  const nc = limpiarNombrePsn(c.name);
  if (nc === limpio) return 60;
  if (sinArt(nc) === sinArt(limpio)) return 58;
  // Nombres alternativos solo en alfabeto latino: al limpiar "Assassin's Creed: Единство" se
  // quedaba en "assassins creed" y Unity pasaba por el primer Assassin's Creed.
  const alts = [...(c.alternative_names ?? []), ...((c as { game_localizations?: { name?: string }[] }).game_localizations ?? [])]
    .map((x) => x.name ?? "").filter((x) => !OTRO_ALFABETO.test(x))
    .map((x) => limpiarNombrePsn(x)).filter(Boolean);
  if (alts.some((x) => x === limpio || sinArt(x) === sinArt(limpio))) return 55;
  const bl = bolsa(limpio);
  if (bl.includes(" ") && bolsa(nc) === bl) return 50;
  if (bl.includes(" ") && alts.some((x) => bolsa(x) === bl)) return 48;
  if (limpiarNombrePsn(c.name, true) === limpiarNombrePsn(limpio, true)) return 45; // solo cambia "remastered"
  if (claramenteIgual(limpio, nc) || alts.some((x) => claramenteIgual(limpio, x))) return 30;
  return 0;
}

export type EntradaPsn = { nombre: string; plataforma?: string; primeraVez?: string | null; valorados?: number[] };

const tipoDe = (c: { game_type?: number | { id: number } | null }) =>
  typeof c.game_type === "object" && c.game_type !== null ? c.game_type.id : c.game_type;

/**
 * Confianza (0-100) de que un candidato de IGDB sea ese título de PSN:
 * nombre (hasta 60) + disponible en PS4/PS5 (+20 / +10 / −25 si no está en PlayStation)
 * + año (−40 si salió después de jugarlo por primera vez; ±10/−20 si el nombre lleva año)
 * + colecciones (+10 si el título lo parece, −15 si no) + +15 si ya lo tiene valorado.
 */
/** Textos con los que se compara el nombre: el limpio, sin sufijo y sin palabras de edición. */
function textosNombre(nombre: string) {
  return [...new Set([limpiarNombrePsn(nombre), sinSufijoEdicion(nombre), sinPalabrasEdicion(sinSufijoEdicion(nombre))].filter((x) => x.length >= 2))];
}
/**
 * Parecido de nombre usando todas las simplificaciones. Si nada coincide, que el
 * candidato EMPIECE por una versión recortada del título (con 2+ palabras
 * significativas y sin perder sus números) da 35: parcial, nunca basta por sí solo.
 */
function mejorNombre(nombre: string, c: CandidatoEmparejar) {
  const directo = Math.max(0, ...textosNombre(nombre).map((t) => puntuarNombre(t, c)));
  if (directo) return directo;
  const nc = limpiarNombrePsn(c.name);
  const variantes = variantesBusqueda(nombre).slice(1);
  // Igual a una versión del título sin palabras del principio ("rainbow six siege"): casi exacto.
  if (variantes.some((v) => v.split(" ").length >= 2 && (nc === v || sinArt(nc) === sinArt(v)))) return 50;
  const numeros = (x: string) => (x.match(/\b(\d+|[ivx]+)\b/g) ?? []).join(",");
  for (const v of variantes) {
    if (v.split(" ").filter((w) => w.length >= 3).length < 2) continue;
    if (nc.startsWith(v + " ") && numeros(nc.slice(0, v.length)) === numeros(v)) return 35;
  }
  return 0;
}

/** ¿Está en una plataforma compatible con la fuente? (consola de esa familia, retrocompatibles o PC) */
export function plataformaCompatible(plataforma: string | undefined, c: { platforms?: { abbreviation?: string; name?: string }[] }): boolean | null {
  const plats = (c.platforms ?? []).map((x) => `${x.abbreviation ?? ""}|${x.name ?? ""}`.toUpperCase().replace(/\s+/g, ""));
  if (!plats.length) return null;
  const pl = String(plataforma ?? "");
  if (/^PS/.test(pl)) return plats.some((x) => /PS4|PS5|PLAYSTATION[45]/.test(x));
  if (/^Xbox|^PC$/.test(pl)) return plats.some((x) => /XBOX|XONE|XSX|SERIESX|X360|^PC\||WIN/.test(x));
  return null;
}

export function confianza(e: EntradaPsn, c: CandidatoEmparejar, idBundleTipo = TIPO_BUNDLE_RESPALDO): number {
  const limpio = limpiarNombrePsn(e.nombre);
  const nombre = mejorNombre(e.nombre, c);
  if (!nombre) return 0;
  let p = nombre;
  const plats = (c.platforms ?? []).map((x) => `${x.abbreviation ?? ""}|${x.name ?? ""}`.toUpperCase().replace(/\s+/g, ""));
  if (plats.length) {
    const tiene = (re: RegExp) => plats.some((x) => re.test(x));
    const ps5 = tiene(/PS5|PLAYSTATION5/);
    const ps4 = tiene(/PS4|PLAYSTATION4/);
    const series = tiene(/SERIESX|XSX|XBOXSERIES/);
    const one = tiene(/XONE|XBOXONE/);
    const x360 = tiene(/X360|XBOX360/);
    const pc = tiene(/^PC\||WIN|PC\(MICROSOFTWINDOWS\)|MICROSOFTWINDOWS/);
    const pl = String(e.plataforma ?? "");
    let misma = false, otra = false, familia = false;
    if (pl === "PS5" || pl === "PS4") {
      misma = pl === "PS5" ? ps5 || ps4 : ps4; otra = pl === "PS5" ? false : ps5; // la PS5 juega a lo de PS4
      familia = tiene(/PS\d|PSVITA|PSP|PLAYSTATION/);
    } else if (pl === "Xbox Series" || pl === "Xbox One") {
      // Retrocompatibles: la Series juega a lo de One y 360; la One, a lo de 360. PC Game Pass, "otra".
      misma = pl === "Xbox Series" ? series || one || x360 : one || x360; otra = pl === "Xbox Series" ? pc : series || pc;
      familia = tiene(/XBOX|XONE|XSX|X360/);
    } else if (pl === "Xbox 360") {
      misma = x360; otra = one || series; familia = tiene(/XBOX|XONE|XSX|X360/);
    } else if (pl === "PC") {
      misma = pc; otra = one || series; familia = pc;
    }
    if (misma) p += 20;
    else if (otra) p += 10;
    else if (!familia) p -= 25;
  }
  const anio = c.first_release_date ? new Date(c.first_release_date * 1000).getUTCFullYear() : null;
  if (anio && e.primeraVez) {
    const jugado = new Date(e.primeraVez).getUTCFullYear();
    if (Number.isFinite(jugado) && anio > jugado) p -= 40; // no pudo jugarlo antes de que saliera
  }
  const delNombre = anioDelNombre(limpio);
  if (delNombre && anio) p += Math.abs(anio - delNombre) <= 1 ? 10 : -20;
  if (tipoDe(c) === idBundleTipo) p += pareceColeccion(limpio) ? 10 : -15;
  if (e.valorados?.includes(c.id)) p += 15;
  // Coincidencia parcial de palabras: como mucho "por revisar".
  if (nombre <= 30) p = Math.min(p, UMBRAL_ACEPTAR - 15);
  return Math.max(0, Math.min(100, p));
}

/**
 * Elige entre candidatos: { id } si la confianza llega a 75; si no, { propuesta }
 * con la mejor (para revisarla a mano). Dos candidatos con nombre igual y
 * puntuación parecida restan 20 (es ambiguo).
 */
export function elegirCandidato(e: EntradaPsn, candidatos: CandidatoEmparejar[], idBundleTipo = TIPO_BUNDLE_RESPALDO) {
  // Una edición o versión de otro candidato de la lista es el mismo juego: fuera (queda el original).
  const ids = new Set(candidatos.map((c) => c.id));
  const lista = candidatos
    .filter((c) => !(c.version_parent && ids.has(Number(c.version_parent))))
    .map((c) => ({ c, p: confianza(e, c, idBundleTipo), n: mejorNombre(e.nombre, c) }))
    .sort((a, b) => b.p - a.p);
  if (!lista.length) return { id: null as number | null, propuesta: null as number | null, confianza: 0, candidato: null as CandidatoEmparejar | null };
  const conNombre = lista.filter((x) => x.p > 0);
  // Sin ningún parecido de nombre: el primero que comparta alguna palabra importante queda
  // como propuesta (confianza baja). Si ninguno comparte nada, sin propuesta: mejor elegir a mano.
  if (!conNombre.length) {
    const importantes = new Set(variantesBusqueda(e.nombre)[0].split(" ").filter((w) => w.length >= 4 && !/^(edition|edicion|game|juego|the)$/.test(w)));
    const comparte = lista.find((x) => limpiarNombrePsn(x.c.name).split(" ").some((w) => importantes.has(w)));
    return comparte
      ? { id: null, propuesta: comparte.c.id, confianza: 10, candidato: comparte.c }
      : { id: null as number | null, propuesta: null as number | null, confianza: 0, candidato: null as CandidatoEmparejar | null };
  }
  const [primero, segundo] = conNombre;
  let conf = primero.p;
  if (segundo && segundo.n >= 45 && segundo.p >= primero.p - 10) conf -= 20;
  // Un único resultado razonable (con el nombre parecido y en una plataforma compatible): se acepta.
  // (Que solo coincida el principio del nombre no cuenta: "rainbow six" no es "Rainbow Six Extraction".)
  const razonables = conNombre.filter((x) => x.n >= 45 && plataformaCompatible(e.plataforma, x.c) !== false);
  // (Nunca si algo lo contradice: p. ej. que se jugara antes de salir.)
  const sinPegas = primero.p >= 55;
  if (sinPegas && razonables.length === 1 && razonables[0] === primero) conf = Math.max(conf, UMBRAL_ACEPTAR);
  // El nombre del candidato es justo el título sin la edición, y está en su plataforma: se acepta.
  if (sinPegas && primero.n >= 55 && plataformaCompatible(e.plataforma, primero.c) === true && !(segundo && segundo.n >= 55 && segundo.p >= primero.p - 10)) {
    conf = Math.max(conf, UMBRAL_ACEPTAR);
  }
  conf = Math.max(0, Math.min(100, conf));
  return conf >= UMBRAL_ACEPTAR
    ? { id: primero.c.id, propuesta: null, confianza: conf, candidato: primero.c }
    : { id: null, propuesta: primero.c.id, confianza: conf, candidato: primero.c };
}
// </puntuacion>

/** Filtro de coincidencia parcial: el nombre contiene cada palabra (sin mayúsculas). */
function filtroNombre(texto: string): string {
  // Con apóstrofo, el trozo más largo ("that's" → "that"): IGDB puede escribirlo con ' o ’.
  const trozo = (w: string) => w.split("'").sort((x, y) => y.length - x.length)[0];
  const palabras = texto.trim().split(/\s+/).filter(Boolean).map(trozo).filter(Boolean).slice(0, 6);
  return palabras.map((w) => `name ~ *"${escaparTexto(w)}"*`).join(" & ");
}

const idTipo = (j: JuegoIGDB) =>
  typeof j.game_type === "object" && j.game_type !== null ? j.game_type.id : j.game_type;

/** Quita DLC, bundles, mods... mirando el game_type de cada juego (si lo trae). */
function soloJuegosPrincipales(lista: JuegoIGDB[], ids: number[]) {
  return lista.filter((j) => idTipo(j) == null || ids.includes(Number(idTipo(j))));
}

const cuerpoBusqueda = (q: string, where: string) =>
  `search "${escaparTexto(q)}"; fields ${CAMPOS_LISTA}; ${where ? `where ${where}; ` : ""}limit 50;`;
const cuerpoParcial = (q: string, where: string) =>
  `fields ${CAMPOS_LISTA}; where ${filtroNombre(q)}${where ? ` & ${where}` : ""}; sort total_rating_count desc; limit 50;`;

/**
 * Las dos consultas, en paralelo (tardan lo mismo que una):
 *  a) "search" de IGDB (relevancia; no encuentra palabras a medias)
 *  b) nombre que contiene cada palabra, por popularidad (encuentra "rocket le")
 * Nota: se probó /v4/multiquery para hacerlo en una sola petición, pero con esta
 * cuenta IGDB responde siempre "[]" (incluso sin filtros), así que no se usa.
 */
async function dosConsultas(q: string, where: string) {
  const [busqueda, parcial] = await Promise.all([
    igdb<JuegoIGDB[]>("games", cuerpoBusqueda(q, where)),
    igdb<JuegoIGDB[]>("games", cuerpoParcial(q, where)),
  ]);
  return { busqueda, parcial };
}

async function obtenerCandidatos(q: string) {
  const { ids } = await tiposValidos();
  const r = await dosConsultas(q, `version_parent = null & game_type = (${ids.join(",")})`);
  // Por si algún día IGDB deja de aceptar el filtro de tipo: se repite sin él
  // y se filtra aquí con el campo game_type.
  if (!r.busqueda.length && !r.parcial.length) {
    const s = await dosConsultas(q, "version_parent = null");
    return { busqueda: soloJuegosPrincipales(s.busqueda, ids), parcial: soloJuegosPrincipales(s.parcial, ids) };
  }
  return r;
}

/** ¿Algún resultado comparte al menos la mitad de las palabras del texto? (si no, son flojos) */
function resultadosFlojos(lista: JuegoIGDB[], q: string) {
  const palabras = normalizar(q).split(" ").filter((w) => w.length >= 3);
  if (!lista.length) return true;
  if (!palabras.length) return false;
  return !lista.slice(0, 5).some((j) => {
    const n = normalizar(j.name);
    return palabras.filter((w) => n.includes(w)).length / palabras.length >= 0.5;
  });
}

async function buscar(texto: string) {
  const q = texto.trim().slice(0, 100);
  if (q.length < 2) return { resultados: [] };
  let { busqueda, parcial } = await obtenerCandidatos(q);
  let qFinal = q;
  // Palabras de más ("hollow knight edicion corazon vacio"): se prueba simplificando.
  if (resultadosFlojos(ordenar(busqueda, parcial, q, 20), q)) {
    for (const v of variantesBusqueda(q).slice(1)) {
      const r = await obtenerCandidatos(v);
      if (!resultadosFlojos(ordenar(r.busqueda, r.parcial, v, 20), v)) {
        busqueda = [...r.busqueda, ...busqueda];
        parcial = [...r.parcial, ...parcial];
        qFinal = v;
        break;
      }
    }
  }

  return {
    resultados: ordenar(busqueda, parcial, qFinal, 20).map((j) => ({
      igdb_id: j.id,
      nombre: j.name,
      anio: anio(j.first_release_date),
      cover_id: j.cover?.image_id ?? null,
      plataformas: normalizarPlataformas(j.platforms),
    })),
  };
}

/** Depuración: tipos de juego de IGDB y los que se están usando. */
async function tipos() {
  tiposCache = null;
  const t = await tiposValidos();
  return { usados: t.ids, origen: t.origen, todos: t.todos };
}

/** Depuración: qué devuelve cada consulta para un texto y la puntuación final. */
async function depurar(texto: string) {
  const q = texto.trim().slice(0, 100) || "cyberpunk";
  const { ids } = await tiposValidos();
  const conTipo = `version_parent = null & game_type = (${ids.join(",")})`;
  const nombres = (l: JuegoIGDB[]) =>
    l.slice(0, 8).map((j) => `${j.name} [tipo ${idTipo(j) ?? "?"}, ${j.total_rating_count ?? 0} val., ${anio(j.first_release_date) ?? "s/f"}]`);
  const r = await dosConsultas(q, conTipo);
  const ahora = Date.now() / 1000;
  return {
    texto: q,
    ids,
    search: nombres(r.busqueda),
    parcial: nombres(r.parcial),
    final: ordenar(r.busqueda, r.parcial, q, 10).map((j) => `${j.name} (${puntuar(j, q, ahora).toFixed(2)})`),
  };
}

/** Lo que alguien eligió a mano en la ficha (manda sobre la detección automática). */
async function onlineManual(ids: number[]) {
  const m = new Map<number, boolean>();
  const { data, error } = await sb.from("juegos").select("igdb_id, es_online_manual").in("igdb_id", ids);
  if (error) return null; // sin la migración 005
  for (const x of data ?? []) if (x.es_online_manual !== null) m.set(Number(x.igdb_id), x.es_online_manual);
  return m;
}

/** Guarda filas en juegos; sin la migración 005 (columna es_online), las guarda sin ella. */
async function guardarJuegos(filas: Record<string, unknown>[]) {
  let { error } = await sb.from("juegos").upsert(filas, { onConflict: "igdb_id" });
  if (error && /temas|modos|perspectivas|desarrolladoras|franquicia/.test(error.message)) {
    ({ error } = await sb.from("juegos").upsert(filas.map(({ temas: _a, modos: _b, perspectivas: _c, desarrolladoras: _d, franquicia: _e, ...r }) => r), { onConflict: "igdb_id" }));
  }
  if (error && /relaciones/.test(error.message)) {
    ({ error } = await sb.from("juegos").upsert(filas.map(({ relaciones: _, ...r }) => r), { onConflict: "igdb_id" }));
  }
  if (error && /es_online/.test(error.message)) {
    ({ error } = await sb.from("juegos").upsert(filas.map(({ es_online: _, relaciones: __, ...r }) => r), { onConflict: "igdb_id" }));
  }
  if (error) console.error("Upsert juegos:", error.message);
}

/**
 * Tiempo para terminar (game_time_to_beats, en segundos): se guarda en juegos.ttb_*, en
 * horas. Se piden los que nunca se han mirado; se refrescan cada 30 días (los que no
 * tenían datos, cada 7: a los juegos nuevos les llegan más tarde).
 */
async function actualizarTiempos(limite = 500) {
  const dias = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  const sinDatos = "ttb_historia.is.null,ttb_extras.is.null,ttb_completo.is.null";
  const { data, error } = await sb.from("juegos").select("igdb_id")
    .or(`ttb_en.is.null,ttb_en.lt.${dias(30)},and(${sinDatos},ttb_en.lt.${dias(7)})`)
    .order("ttb_en", { ascending: true, nullsFirst: true }).limit(limite);
  if (error) throw new Error("tiempos: " + error.message);
  const ids = (data ?? []).map((x) => Number(x.igdb_id));
  // Los tiempos imposibles (datos basura de IGDB: "73 266 h" de historia) no se guardan.
  const MAX = { historia: 300, extras: 600, completo: 1500 };
  const horas = (seg: unknown, k: keyof typeof MAX) => {
    const h = Number(seg) > 0 ? Math.round((Number(seg) / 3600) * 10) / 10 : null;
    return h != null && h <= MAX[k] ? h : null;
  };
  const ahora = new Date().toISOString();
  let conDatos = 0;
  for (let i = 0; i < ids.length; i += 200) {
    const trozo = ids.slice(i, i + 200);
    const r = await igdb<Record<string, unknown>[]>("game_time_to_beats", `fields game_id,hastily,normally,completely; where game_id = (${trozo.join(",")}); limit 500;`);
    const porJuego = new Map(r.map((t) => [Number(t.game_id), t]));
    const nada = trozo.filter((id) => !porJuego.has(id));
    if (nada.length) {
      const { error: e } = await sb.from("juegos").update({ ttb_historia: null, ttb_extras: null, ttb_completo: null, ttb_en: ahora }).in("igdb_id", nada);
      if (e) throw new Error("tiempos: " + e.message);
    }
    for (const [id, t] of porJuego) {
      const { error: e } = await sb.from("juegos").update({
        ttb_historia: horas(t.hastily, "historia"), ttb_extras: horas(t.normally, "extras"), ttb_completo: horas(t.completely, "completo"), ttb_en: ahora,
      }).eq("igdb_id", id);
      if (e) throw new Error("tiempos: " + e.message);
      conDatos++;
    }
  }
  return { ok: true, mirados: ids.length, con_datos: conDatos };
}

/**
 * Arte horizontal (para cabeceras panorámicas): el "artwork" más ancho y apaisado de cada
 * juego y, si no tiene, la captura más ancha. → Map(igdb_id → { id, tipo })
 */
type Imagen = { game?: number; image_id?: string; width?: number; height?: number };
async function arteDe(ids: number[]): Promise<Map<number, { id: string; tipo: "artwork" | "screenshot" }>> {
  const mejor = (lista: Imagen[]) => {
    const porJuego = new Map<number, Imagen>();
    for (const x of lista) {
      if (!x.game || !x.image_id) continue;
      const w = Number(x.width) || 0;
      const h = Number(x.height) || 0;
      if (h && w < h * 1.2) continue; // solo apaisadas
      const prev = porJuego.get(x.game);
      if (!prev || w > (Number(prev.width) || 0)) porJuego.set(x.game, x);
    }
    return porJuego;
  };
  const r = new Map<number, { id: string; tipo: "artwork" | "screenshot" }>();
  for (let i = 0; i < ids.length; i += 50) {
    const trozo = ids.slice(i, i + 50);
    const arts = mejor(await igdb<Imagen[]>("artworks", `fields game,image_id,width,height; where game = (${trozo.join(",")}); limit 500;`));
    for (const [g, x] of arts) r.set(g, { id: String(x.image_id), tipo: "artwork" });
    const faltan = trozo.filter((id) => !r.has(id));
    if (!faltan.length) continue;
    const caps = mejor(await igdb<Imagen[]>("screenshots", `fields game,image_id,width,height; where game = (${faltan.join(",")}); limit 500;`));
    for (const [g, x] of caps) r.set(g, { id: String(x.image_id), tipo: "screenshot" });
  }
  return r;
}

/**
 * Todas las imágenes horizontales de un juego (para elegir la cabecera del perfil): sus
 * artworks y después sus capturas, apaisadas, de la más ancha a la más estrecha (hasta 12).
 * Se guardan en juegos.artes (caché de 30 días). → [{ id, tipo, w, h }]
 */
async function artesDe(igdbId: number) {
  const { data: fila } = await sb.from("juegos").select("artes, artes_en").eq("igdb_id", igdbId).maybeSingle();
  const fresca = fila?.artes_en && Date.now() - new Date(fila.artes_en).getTime() < 30 * 86400000;
  if (fresca && Array.isArray(fila?.artes)) return { artes: fila.artes };
  const apaisadas = (lista: Imagen[], tipo: "artwork" | "screenshot") => lista
    .filter((x) => x.image_id && (!x.height || Number(x.width) >= Number(x.height) * 1.2))
    .sort((a, b) => (Number(b.width) || 0) - (Number(a.width) || 0))
    .map((x) => ({ id: String(x.image_id), tipo, w: Number(x.width) || null, h: Number(x.height) || null }));
  const [arts, caps] = await Promise.all([
    igdb<Imagen[]>("artworks", `fields image_id,width,height; where game = ${igdbId}; limit 50;`),
    igdb<Imagen[]>("screenshots", `fields image_id,width,height; where game = ${igdbId}; limit 50;`),
  ]);
  const artes = [...apaisadas(arts, "artwork"), ...apaisadas(caps, "screenshot")].slice(0, 12);
  await sb.from("juegos").update({ artes, artes_en: new Date().toISOString() }).eq("igdb_id", igdbId);
  return { artes };
}

/**
 * Rellena juegos.arte_* poco a poco (tarea de cada hora): los que nunca se han mirado y,
 * cada 30 días, los que no tenían arte (a los juegos nuevos les llega más tarde).
 */
async function actualizarArte(limite = 400) {
  const hace30 = new Date(Date.now() - 30 * 86400000).toISOString();
  const { data, error } = await sb.from("juegos").select("igdb_id")
    .or(`arte_en.is.null,and(arte_id.is.null,arte_en.lt.${hace30})`)
    .order("arte_en", { ascending: true, nullsFirst: true }).limit(limite);
  if (error) throw new Error("arte: " + error.message);
  const ids = (data ?? []).map((x) => Number(x.igdb_id));
  const arte = await arteDe(ids);
  const ahora = new Date().toISOString();
  const sin = ids.filter((id) => !arte.has(id));
  for (let i = 0; i < sin.length; i += 200) {
    const { error: e } = await sb.from("juegos").update({ arte_id: null, arte_tipo: null, arte_en: ahora }).in("igdb_id", sin.slice(i, i + 200));
    if (e) throw new Error("arte: " + e.message);
  }
  for (const [id, a] of arte) {
    const { error: e } = await sb.from("juegos").update({ arte_id: a.id, arte_tipo: a.tipo, arte_en: ahora }).eq("igdb_id", id);
    if (e) throw new Error("arte: " + e.message);
  }
  const { count } = await sb.from("juegos").select("igdb_id", { count: "exact", head: true }).is("arte_en", null);
  return { ok: true, mirados: ids.length, con_arte: arte.size, artworks: [...arte.values()].filter((a) => a.tipo === "artwork").length, quedan: count ?? null };
}

async function juego(igdbId: number) {
  const [j] = await igdb<JuegoIGDB[]>("games", `fields ${CAMPOS_FICHA}; where id = ${igdbId}; limit 1;`);
  if (!j) throw new ErrorPublico("Ese juego no existe en IGDB", 404);
  const manual = await onlineManual([j.id]);

  const fila: Record<string, unknown> = {
    igdb_id: j.id,
    nombre: j.name,
    slug: j.slug ?? null,
    cover_id: j.cover?.image_id ?? null,
    anio: anio(j.first_release_date),
    plataformas: normalizarPlataformas(j.platforms),
    ...clasificacionDe(j),
    resumen: j.summary ?? null,
    actualizado_en: new Date().toISOString(),
  };
  if (manual) fila.es_online = manual.get(j.id) ?? detectarOnline(j);
  fila.relaciones = relacionesDe(j);
  // Arte horizontal (si falla, no impide guardar el juego; lo recoge la tarea de cada hora).
  try {
    const a = (await arteDe([j.id])).get(j.id);
    Object.assign(fila, { arte_id: a?.id ?? null, arte_tipo: a?.tipo ?? null, arte_en: new Date().toISOString() });
  } catch (e) { console.warn("arte", e); }

  await guardarJuegos([fila]);
  await asegurarPadres([fila]);
  return { juego: fila };
}

/**
 * Versiones (remaster, port, edición...): su juego original tiene que estar guardado
 * para que la base las fusione sola (trigger en juegos → fusionar_versiones).
 */
function padreDe(r: Record<string, any> | null | undefined): number | null {
  if (!r) return null;
  const tipo = r.tipo == null ? 0 : Number(r.tipo);
  if ([9, 10, 11].includes(tipo)) return Number(r.version_parent ?? r.parent_game) || null;
  if (tipo === 0) return Number(r.version_parent) || null;
  return null;
}
async function asegurarPadres(filas: Record<string, unknown>[], nivel = 0) {
  if (nivel > 1) return;
  const padres = [...new Set(filas.map((f) => padreDe(f.relaciones as Record<string, any>)).filter((x): x is number => !!x))];
  if (!padres.length) return;
  const { data } = await sb.from("juegos").select("igdb_id").in("igdb_id", padres);
  const hay = new Set((data ?? []).map((x) => Number(x.igdb_id)));
  const faltan = padres.filter((x) => !hay.has(x));
  if (faltan.length) await guardarVarios(faltan, nivel + 1);
}

/**
 * Steam: appid → juego de IGDB con external_games (fuente Steam = 1). Una consulta por
 * cada 500 appids. Guarda esos juegos en la tabla (y sus originales, para las
 * fusiones de versiones). → { juegos: { appid: igdbId } }
 */
async function porAppidSteam(appids: string[]) {
  const lista = [...new Set(appids.map((x) => String(x).replace(/\D/g, "")).filter(Boolean))];
  const juegos: Record<string, number> = {};
  for (let i = 0; i < lista.length; i += 500) {
    const trozo = lista.slice(i, i + 500).map((x) => `"${x}"`).join(",");
    let ext: { game?: number; uid?: string }[] = [];
    try {
      // Campo actual: external_game_source (Steam = 1); el antiguo era category.
      ext = await igdb("external_games", `fields game,uid; where external_game_source = 1 & uid = (${trozo}); limit 500;`);
    } catch {
      ext = await igdb("external_games", `fields game,uid; where category = 1 & uid = (${trozo}); limit 500;`);
    }
    // Si un appid diera varios juegos, se queda sin emparejar (lo hará el nombre).
    const porUid = new Map<string, Set<number>>();
    for (const x of ext) {
      if (!x.uid || !x.game) continue;
      if (!porUid.has(x.uid)) porUid.set(x.uid, new Set());
      porUid.get(x.uid)!.add(Number(x.game));
    }
    for (const [uid, set] of porUid) if (set.size === 1) juegos[uid] = [...set][0];
  }
  const ids = [...new Set(Object.values(juegos))];
  for (let i = 0; i < ids.length; i += 100) await guardarVarios(ids.slice(i, i + 100));
  return { juegos };
}

// -----------------------------------------------------------------------------
// Sagas (Persona, Zelda...): juegos independientes que se ven juntos. Salen de las
// colecciones de IGDB de los juegos que alguien del grupo tiene (valorados o en su
// biblioteca), con TODOS sus juegos principales (jugados o no), en la tabla sagas.
// Lo que el admin cambia (nombre, oculta, fusionada, juegos quitados o añadidos) se
// respeta. Poco a poco: como mucho SAGAS_POR_VUELTA colecciones por llamada.
// -----------------------------------------------------------------------------
const SAGAS_POR_VUELTA = 30;
const TIPOS_SAGA = [0, 4, 8]; // juego principal, expansión independiente, remake
const REFRESCAR_SAGAS_MS = 7 * 86400000;
// Fuera lo menor que IGDB mete en sus colecciones (tragaperras, móviles de Japón...):
// solo lo ya publicado y con algo de relevancia, o lo que alguien del grupo tiene.
const MIN_VALORACIONES_SAGA = 15;

async function generarSagas(todas = false) {
  // 1) Juegos que alguien tiene.
  const tenidos = new Set<number>();
  const leer = async (tabla: string, campo: string) => {
    for (let desde = 0; ; desde += 1000) {
      const { data } = await sb.from(tabla).select(campo).range(desde, desde + 999);
      for (const x of (data ?? []) as Record<string, unknown>[]) if (x[campo] != null) tenidos.add(Number(x[campo]));
      if (!data || data.length < 1000) break;
    }
  };
  await leer("valoraciones", "juego_id");
  await leer("biblioteca", "juego_id");
  await leer("psn_igdb", "igdb_id");
  // 2) Sus colecciones de IGDB (con el nombre que trae la ficha).
  const colecciones = new Map<number, string>();
  for (let desde = 0; ; desde += 1000) {
    const { data } = await sb.from("juegos").select("igdb_id, relaciones").not("relaciones", "is", null).range(desde, desde + 999);
    for (const j of data ?? []) {
      if (!tenidos.has(Number(j.igdb_id))) continue;
      for (const c of (j.relaciones as any)?.colecciones ?? []) if (c?.id) colecciones.set(Number(c.id), String(c.nombre ?? ""));
    }
    if (!data || data.length < 1000) break;
  }
  // 3) Primero las nuevas; luego, las que llevan más de una semana sin repasar.
  const { data: existentes } = await sb.from("sagas").select("id, igdb_coleccion_id, nombre, nombre_manual, fusionada_en, actualizado_en");
  const porColeccion = new Map((existentes ?? []).filter((x) => x.igdb_coleccion_id != null).map((x) => [Number(x.igdb_coleccion_id), x]));
  const limite = Date.now() - REFRESCAR_SAGAS_MS;
  const nuevas = [...colecciones.keys()].filter((c) => !porColeccion.has(c));
  const viejas = [...colecciones.keys()].filter((c) => porColeccion.has(c) && new Date(porColeccion.get(c)!.actualizado_en).getTime() < limite);
  const viejasOTodas = todas ? [...colecciones.keys()].filter((c) => porColeccion.has(c)) : viejas;
  const tanda = [...nuevas, ...viejasOTodas].slice(0, SAGAS_POR_VUELTA);

  let creadas = 0, juegosNuevos = 0;
  for (const cid of tanda) {
    let lista: JuegoIGDB[] = [];
    try {
      lista = await igdb<JuegoIGDB[]>("games", `fields id,name,slug,game_type,version_parent,first_release_date,total_rating_count,cover.image_id,platforms.abbreviation; where collections = (${cid}); limit 200;`);
    } catch (e) {
      console.warn("Saga", cid, (e as Error).message);
      continue;
    }
    const hoy = Date.now() / 1000;
    const principales = lista.filter((j) => !j.version_parent && TIPOS_SAGA.includes(Number(idTipo(j) ?? 0))
      && j.first_release_date && j.first_release_date <= hoy
      && (tenidos.has(j.id) || (j.total_rating_count ?? 0) >= MIN_VALORACIONES_SAGA));
    const ahora = new Date().toISOString();
    let saga = porColeccion.get(cid);
    const nombre = (colecciones.get(cid) || "").trim() || principales[0]?.name || `Saga ${cid}`;
    if (!saga) {
      const { data, error } = await sb.from("sagas").insert({ igdb_coleccion_id: cid, nombre: nombre.slice(0, 80), actualizado_en: ahora })
        .select("id, igdb_coleccion_id, nombre, nombre_manual, fusionada_en, actualizado_en").single();
      if (error || !data) { console.warn("Saga nueva:", error?.message); continue; }
      saga = data;
      creadas++;
    } else {
      const cambios: Record<string, unknown> = { actualizado_en: ahora };
      if (!saga.nombre_manual && nombre && nombre !== saga.nombre) cambios.nombre = nombre.slice(0, 80);
      await sb.from("sagas").update(cambios).eq("id", saga.id);
    }
    if (principales.length < 2) { // con uno solo no es una saga (la fila queda para no repetir)
      if (!saga.fusionada_en) await sb.from("sagas_juegos").delete().eq("saga_id", saga.id).eq("manual", false).eq("excluido", false);
      continue;
    }
    // Los juegos que falten en la tabla (con su ficha), y la relación con la saga.
    const ids = principales.map((j) => j.id);
    const { data: ya } = await sb.from("juegos").select("igdb_id").in("igdb_id", ids);
    const hay = new Set((ya ?? []).map((x) => Number(x.igdb_id)));
    // Los que solo están por la saga, en versión ligera (sin resumen ni relaciones): su
    // ficha completa se pide al abrirlos. Así la app no descarga cientos de fichas.
    const faltan = principales.filter((j) => !hay.has(j.id)).map((j) => ({
      igdb_id: j.id, nombre: j.name, slug: j.slug ?? null, cover_id: j.cover?.image_id ?? null,
      anio: anio(j.first_release_date), plataformas: normalizarPlataformas(j.platforms), es_online: false, relaciones: {},
      actualizado_en: ahora,
    }));
    if (faltan.length) {
      const { error: e1 } = await sb.from("juegos").upsert(faltan, { onConflict: "igdb_id", ignoreDuplicates: true });
      if (e1) console.warn("Juegos de saga:", e1.message);
    }
    juegosNuevos += faltan.length;
    // Si el admin la fusionó con otra, sus juegos van a esa.
    const destino = saga.fusionada_en ?? saga.id;
    const { error } = await sb.from("sagas_juegos").upsert(ids.map((id) => ({ saga_id: destino, juego_id: id })), { onConflict: "saga_id,juego_id", ignoreDuplicates: true });
    if (error) console.warn("sagas_juegos:", error.message);
    // Lo que IGDB ya no pone (o no pasa el filtro) sale, salvo lo que el admin añadió o quitó a mano.
    if (!saga.fusionada_en) {
      await sb.from("sagas_juegos").delete().eq("saga_id", saga.id).eq("manual", false).eq("excluido", false).not("juego_id", "in", `(${ids.join(",")})`);
    }
  }
  return { ok: true, colecciones: colecciones.size, repasadas: tanda.length, creadas, juegos_nuevos: juegosNuevos, quedan: Math.max(0, nuevas.length + viejas.length - tanda.length) };
}

/** Busca los originales que falten de todas las versiones guardadas y fusiona. */
async function fusionarVersiones() {
  const { data } = await sb.from("juegos").select("igdb_id, relaciones").not("relaciones", "is", null);
  await asegurarPadres((data ?? []) as Record<string, unknown>[]);
  const { data: r, error } = await sb.rpc("fusionar_versiones");
  if (error) throw new Error(error.message);
  return r;
}

/** Lo que IGDB sabe de un juego: ediciones, versiones, remasters, colecciones, sagas... */
function relacionesDe(j: JuegoIGDB) {
  const ids = (l?: number[]) => (l ?? []).map(Number).filter(Boolean);
  return {
    tipo: idTipo(j) ?? null,
    version_parent: j.version_parent ?? null,
    parent_game: j.parent_game ?? null,
    remakes: ids(j.remakes),
    remasters: ids(j.remasters),
    ports: ids(j.ports),
    expanded_games: ids(j.expanded_games),
    bundles: ids(j.bundles),
    colecciones: (j.collections ?? []).map((c) => ({ id: c.id, nombre: c.name ?? "" })),
    franquicias: [...(j.franchises ?? []), ...(j.franchise ? [j.franchise] : [])].map((f) => ({ id: f.id, nombre: f.name ?? "" })),
  };
}

/** Guarda varios juegos completos (con es_online y relaciones) de una vez. */
async function guardarVarios(ids: number[], nivel = 0) {
  const unicos = [...new Set(ids.filter(Boolean))];
  if (!unicos.length) return;
  const lista = await igdb<JuegoIGDB[]>("games", `fields ${CAMPOS_FICHA}; where id = (${unicos.join(",")}); limit 100;`);
  const manual = await onlineManual(unicos);
  await guardarJuegos(lista.map((j) => {
    const fila: Record<string, unknown> = {
      igdb_id: j.id, nombre: j.name, slug: j.slug ?? null, cover_id: j.cover?.image_id ?? null,
      anio: anio(j.first_release_date), plataformas: normalizarPlataformas(j.platforms),
      ...clasificacionDe(j), resumen: j.summary ?? null,
      actualizado_en: new Date().toISOString(), relaciones: relacionesDe(j),
    };
    if (manual) fila.es_online = manual.get(j.id) ?? detectarOnline(j);
    return fila;
  }));
  await asegurarPadres(lista.map((j) => ({ relaciones: relacionesDe(j) })), nivel);
}

/**
 * Clasifica los juegos que aún no lo están (temas = null): géneros, temas, modos,
 * perspectiva, desarrolladoras, franquicia y año, en lotes de 500 (una consulta a IGDB por
 * lote). Los que IGDB no conoce se quedan con listas vacías (no se vuelven a pedir).
 * todos = true: vuelve a clasificarlos todos (por si cambia el mapa de traducciones).
 */
async function clasificar(todos = false, limite = 500) {
  if (todos) {
    const { error } = await sb.from("juegos").update({ temas: null }).not("igdb_id", "is", null);
    if (error) throw new Error("clasificar: " + error.message);
  }
  const { data, error } = await sb.from("juegos").select("igdb_id").is("temas", null).order("igdb_id").limit(limite);
  if (error) throw new Error("clasificar: " + error.message);
  const ids = (data ?? []).map((x) => Number(x.igdb_id));
  if (!ids.length) return { ok: true, clasificados: 0, quedan: 0 };
  const lista = await igdb<JuegoIGDB[]>("games",
    `fields first_release_date,genres.name,themes.name,game_modes.name,player_perspectives.name,involved_companies.developer,involved_companies.company.name,franchise.name,franchises.name; where id = (${ids.join(",")}); limit 500;`);
  const porId = new Map(lista.map((j) => [j.id, j]));
  let fallos = 0;
  for (let i = 0; i < ids.length; i += 25) {
    await Promise.all(ids.slice(i, i + 25).map(async (id) => {
      const j = porId.get(id);
      const cambios: Record<string, unknown> = j
        ? { ...clasificacionDe(j), ...(j.first_release_date ? { anio: anio(j.first_release_date) } : {}) }
        : { temas: [], modos: [], perspectivas: [], desarrolladoras: [] };
      // Lo que IGDB no da no borra lo que ya había (géneros, desarrolladora).
      if (j && !(cambios.generos as string[]).length) delete cambios.generos;
      if (j && !cambios.desarrolladora) delete cambios.desarrolladora;
      const { error: e } = await sb.from("juegos").update(cambios).eq("igdb_id", id);
      if (e) { fallos++; console.error("clasificar", id, e.message); }
    }));
  }
  const { count } = await sb.from("juegos").select("igdb_id", { count: "exact", head: true }).is("temas", null);
  return { ok: true, clasificados: ids.length - fallos, sin_datos: ids.length - porId.size, fallos, quedan: count ?? null };
}

/**
 * Rellena es_online y relaciones en los juegos guardados que aún no los tienen
 * (de 100 en 100). Lo pide la app una vez por sesión si hace falta.
 */
async function revisarJuegos() {
  let r = await sb.from("juegos").select("igdb_id, es_online, es_online_manual, relaciones").or("es_online.is.null,relaciones.is.null").limit(100);
  const conRelaciones = !r.error;
  if (r.error) r = await sb.from("juegos").select("igdb_id, es_online, es_online_manual").is("es_online", null).limit(100);
  if (r.error) return { revisados: 0, error: "Falta la migración 005" };
  const data = r.data ?? [];
  if (!data.length) return { revisados: 0, online: 0 };
  const ids = data.map((x) => Number(x.igdb_id));
  const lista = await igdb<JuegoIGDB[]>("games", `fields game_modes.name,themes.name,keywords.name,${CAMPOS_RELACIONES}; where id = (${ids.join(",")}); limit 500;`);
  const porId = new Map(lista.map((j) => [j.id, j]));
  let online = 0;
  await Promise.all(data.map(async (x) => {
    const j = porId.get(Number(x.igdb_id));
    const cambios: Record<string, unknown> = {};
    if (x.es_online === null) {
      cambios.es_online = x.es_online_manual ?? (j ? detectarOnline(j) : false);
      if (cambios.es_online) online++;
    }
    if (conRelaciones && !x.relaciones) cambios.relaciones = j ? relacionesDe(j) : {};
    if (Object.keys(cambios).length) await sb.from("juegos").update(cambios).eq("igdb_id", x.igdb_id);
  }));
  await asegurarPadres(lista.map((j) => ({ relaciones: relacionesDe(j) })));
  return { revisados: data.length, online, quedan: data.length === 100 };
}

/**
 * Juego (o colección) de IGDB de un título de PlayStation, con su confianza:
 *  1) external_games con su id de la tienda (CUSA…/PPSA…), si da un único juego;
 *  2) búsqueda por nombre limpio, nombres alternativos y bundles; si no hay
 *     resultados, se prueba quitando palabras del principio ("Tom Clancy's ...").
 * Ediciones (version_parent) → el juego original. Remaster, port o versión ampliada →
 * el original si es el que ese usuario ya tiene valorado. Bundle → sus juegos.
 * Devuelve { igdb_id (si confianza ≥ 75), propuesta_id, confianza, tipo, juegos }.
 */
async function emparejarPsn(e: EntradaPsn & { titleId?: string; depurar?: boolean }) {
  const limpio = limpiarNombrePsn(e.nombre);
  if (limpio.length < 2) return { igdb_id: null, propuesta_id: null, confianza: 0, tipo: "juego", motivo: "sin_nombre" };
  const { ids } = await tiposValidos();
  const bundle = await idBundle();
  let elegido: ReturnType<typeof elegirCandidato> | null = null;
  let motivo = "nombre";

  // 1) Por id de la PlayStation Store
  const codigo = String(e.titleId ?? "").match(/^(CUSA|PPSA)\d{5}/)?.[0];
  if (codigo) {
    try {
      const ext = await igdb<{ game?: number }[]>("external_games", `fields game,uid; where uid ~ *"${codigo}"*; limit 20;`);
      const juegos = [...new Set(ext.map((x) => Number(x.game)).filter(Boolean))];
      if (juegos.length === 1) {
        const [c] = await igdb<CandidatoEmparejar[]>("games", `fields ${CAMPOS_EMPAREJAR}; where id = ${juegos[0]}; limit 1;`);
        if (c && puntuarNombre(limpio, c) >= 45) {
          const conf = Math.min(100, confianza(e, c, bundle) + 15);
          elegido = conf >= UMBRAL_ACEPTAR ? { id: c.id, propuesta: null, confianza: conf, candidato: c } : null;
          motivo = "tienda";
        }
      }
    } catch (err) {
      console.warn("external_games:", (err as Error).message);
    }
  }

  // 2) Por nombre (con bundles)
  if (!elegido) {
    const where = `version_parent = null & game_type = (${[...ids, bundle].join(",")})`;
    const consultar = async (q0: string) => {
      const q = conApostrofos(e.nombre, q0); // "thats you" → "that's you": si no, IGDB no lo encuentra
      const [busqueda, parcial] = await Promise.all([
        igdb<CandidatoEmparejar[]>("games", `search "${escaparTexto(q)}"; fields ${CAMPOS_EMPAREJAR}; where ${where}; limit 30;`),
        igdb<CandidatoEmparejar[]>("games", `fields ${CAMPOS_EMPAREJAR}; where ${filtroNombre(q)} & ${where}; sort total_rating_count desc; limit 30;`),
      ]);
      return ordenar(busqueda, parcial, q, 15);
    };
    // Búsqueda escalonada: de más exacta a más simplificada, hasta que haya algo bueno.
    let mejor: ReturnType<typeof elegirCandidato> | null = null;
    const vistos = new Map<number, CandidatoEmparejar>();
    for (const variante of variantesBusqueda(e.nombre)) {
      const candidatos = await consultar(variante);
      for (const c of candidatos) if (!vistos.has(c.id)) vistos.set(c.id, c);
      const r = elegirCandidato(e, [...vistos.values()], bundle);
      if (!mejor || r.confianza > mejor.confianza || (!mejor.candidato && r.candidato)) mejor = r;
      if (r.id) break; // aceptado: no hace falta seguir
      if (vistos.size >= 40 && r.confianza >= 65) break; // ya hay uno sólido y muchos vistos
    }
    elegido = mejor;
    // Depuración ({ depurar: true }): los mejores candidatos con su confianza y su parecido de nombre.
    if (e.depurar) {
      return {
        elegido: mejor ? { id: mejor.id, propuesta: mejor.propuesta, confianza: mejor.confianza } : null,
        variantes: variantesBusqueda(e.nombre).map((v) => conApostrofos(e.nombre, v)),
        candidatos: [...vistos.values()].map((c) => ({
          id: c.id, nombre: c.name, tipo: tipoDe(c), version_parent: c.version_parent ?? null,
          plats: (c.platforms ?? []).map((x) => x.abbreviation ?? x.name).join(","),
          alts: [...(c.alternative_names ?? []), ...(c.game_localizations ?? [])].map((x) => x.name).slice(0, 6),
          p: confianza(e, c, bundle), n: mejorNombre(e.nombre, c),
        })).sort((a, b) => b.p - a.p).slice(0, 8),
      };
    }
  }
  if (!elegido?.candidato) return { igdb_id: null, propuesta_id: null, confianza: 0, tipo: "juego", motivo: "sin_resultados" };

  // Ediciones → el original; remaster/port/ampliada → el original si ya lo tiene valorado.
  let id = elegido.candidato.id;
  const c = elegido.candidato;
  if (c.version_parent) id = Number(c.version_parent);
  else if (c.parent_game && e.valorados?.includes(Number(c.parent_game))) id = Number(c.parent_game);

  // Colección: sus juegos.
  let tipo = "juego";
  let juegos: number[] | null = null;
  if (tipoDe(c) === bundle) {
    const dentro = await igdb<{ id: number }[]>("games", `fields id; where bundles = (${c.id}) & version_parent = null; limit 50;`);
    juegos = dentro.map((x) => x.id);
    if (juegos.length) tipo = "coleccion";
  }
  await guardarVarios([id, ...(juegos ?? [])]);
  return {
    igdb_id: elegido.id ? id : null,
    propuesta_id: elegido.id ? null : id,
    confianza: elegido.confianza,
    tipo,
    juegos,
    motivo,
  };
}

// -----------------------------------------------------------------------------
// "Soy ese": personajes de una saga (g{uuid}) o de un juego suelto (j{id})
// -----------------------------------------------------------------------------
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

/** ¿Este encuadre lo puso una persona? (los automáticos son los de encuadreDe) */
const aManoEncuadre = (e: Obj | null) => !!e && !(Number(e.x) === 50 && [3, 10, 25].includes(Number(e.y)) && [1, 1.5].includes(Number(e.zoom)));
/** Guarda los personajes de un grupo: los ya conocidos (mismo alias) se actualizan, no se repiten. */
async function guardarPersonajes(grupo: string, ambito: string, nombre: string, lista: Obj[], wikis: string[] = [], completa = true) {
  const { error: e1 } = await sb.from("se_grupos").upsert({ id: grupo, ambito, nombre, personajes_en: new Date().toISOString() }, { onConflict: "id" });
  if (e1) throw new Error(e1.message);
  const { data: hay, error: e2 } = await sb.from("se_personajes").select("*").eq("grupo", grupo);
  if (e2) throw new Error(e2.message);
  const usados = new Set<string>();
  // Creado a mano por el admin (no viene de la fuente): no se toca.
  const aMano = (x: Obj) => x.manual && !x.persona_id && !(x.alias ?? []).some((a: string) => /^(igdb|fandom):/.test(a));
  const ordenes = new Map<string, number>();
  const filas = lista.flatMap((p) => {
    const iguales = (hay ?? []).filter((x: Obj) => (x.alias ?? []).some((a: string) => p.alias.includes(a)) || p.alias.includes(fandom.norm(x.nombre)));
    const ya = iguales.find((x: Obj) => !usados.has(x.id));
    if (ya && aMano(ya)) ordenes.set(ya.id, p.orden); // solo su sitio en la lista
    if (iguales.length && (!ya || aMano(ya))) return []; // ya está (dos que el admin fusionó) o es suyo
    if (ya) usados.add(ya.id);
    // Lo que se haya puesto a mano (foto o encuadre) no se toca. La automática de Fandom se revisa: si la de
    // ahora no pasa el filtro, fuera (y fotosDeGrupo le busca otra). Sin wikis (no responden), la de antes.
    const suya = !!ya && (!!ya.foto || aManoEncuadre(ya.encuadre));
    const seQueda = !!ya?.foto_auto && (suya || !wikis.length || (!completa && !String(p.foto_auto ?? "").startsWith("fandom:")) || (!p.foto_auto && !String(ya.foto_auto).startsWith("fandom:")));
    const auto = seQueda ? ya!.foto_auto : p.foto_auto ?? null;
    return [{
      id: ya?.id ?? crypto.randomUUID(), grupo, nombre: ya?.manual ? ya.nombre : p.nombre, alias: [...new Set([...(ya?.alias ?? []), ...p.alias])],
      orden: p.orden, foto_auto: auto, foto_tipo: seQueda ? ya!.foto_tipo : p.foto_tipo ?? null, foto_mirada: true, manual: ya?.manual ?? false,
      protagonista: p.protagonista ?? false, descripcion: ya?.descripcion ?? p.descripcion ?? null, juegos: p.juegos ?? [], buscable: p.buscable ?? [], wiki: p.wiki ?? (ya?.wiki && (!wikis.length || wikis.includes(ya.wiki.host)) ? ya.wiki : null),
      wiki_mirado: auto || suya ? ya?.wiki_mirado ?? null : null,
      encuadre: suya || seQueda ? ya!.encuadre : auto ? p.encuadre ?? null : null,
    }];
  });
  for (let i = 0; i < filas.length; i += 100) {
    const { error } = await sb.from("se_personajes").upsert(filas.slice(i, i + 100), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  for (const [id, orden] of ordenes) await sb.from("se_personajes").update({ orden }).eq("id", id);
  if (!completa) return filas.length; // la wiki no ha respondido a todo: no se quita a nadie
  // Los que ya no salen y nadie ha elegido (ni creó el admin), fuera.
  const van = new Set(filas.map((f) => f.id));
  const sobran = (hay ?? []).filter((x: Obj) => !van.has(x.id) && !x.manual && !x.foto && !x.oculto && !x.anadido_por).map((x: Obj) => x.id);
  if (sobran.length) {
    const [{ data: a }, { data: b }] = await Promise.all([
      sb.from("se_asignaciones").select("personaje_id").eq("grupo", grupo),
      sb.from("se_propuestas").select("personaje_id, de_personaje").eq("grupo", grupo),
    ]);
    const usan = new Set([...(a ?? []).map((x: Obj) => x.personaje_id), ...(b ?? []).flatMap((x: Obj) => [x.personaje_id, x.de_personaje])]);
    const borrar = sobran.filter((id: string) => !usan.has(id));
    for (let i = 0; i < borrar.length; i += 50) await sb.from("se_personajes").delete().in("id", borrar.slice(i, i + 50));
  }
  return filas.length;
}

/** Los juegos de un grupo (y sus versiones fusionadas) y su nombre. */
async function juegosDeGrupo(grupo: unknown) {
  const m = /^(?:g([0-9a-f-]{36})|j(\d{1,9}))$/.exec(String(grupo ?? ""));
  if (!m) throw new ErrorPublico("grupo no válido");
  let ids: number[] = [];
  let nombre = "";
  if (m[1]) {
    const { data: s } = await sb.from("sagas").select("nombre, igdb_coleccion_id").eq("id", m[1]).maybeSingle();
    if (!s) throw new ErrorPublico("Esa saga no existe", 404);
    nombre = s.nombre;
    const { data } = await sb.from("sagas_juegos").select("juego_id, excluido").eq("saga_id", m[1]);
    ids = (data ?? []).filter((x: Obj) => !x.excluido).map((x: Obj) => Number(x.juego_id));
    if (s.igdb_coleccion_id) {
      const fuera = new Set((data ?? []).filter((x: Obj) => x.excluido).map((x: Obj) => Number(x.juego_id)));
      const deCol = await igdb<Obj[]>("games", `fields id; where collections = (${Number(s.igdb_coleccion_id)}); limit 200;`).catch(() => [] as Obj[]);
      ids = [...ids, ...deCol.map((x) => Number(x.id)).filter((x) => !fuera.has(x))];
    }
  } else {
    ids = [Number(m[2])];
    const { data } = await sb.from("juegos").select("nombre").eq("igdb_id", ids[0]).maybeSingle();
    nombre = data?.nombre ?? "Juego";
  }
  // Y las versiones fusionadas en ellos.
  const { data: al } = await sb.from("juegos_alias").select("alias_id").in("principal_id", ids);
  ids = [...new Set([...ids, ...(al ?? []).map((x: Obj) => Number(x.alias_id))])].slice(0, 200);
  return { ids, nombre };
}

/** Los juegos de un grupo con su nombre y sus webs (IGDB): para las wikis y "sale en". */
async function fichasDe(ids: number[]) {
  const l: Obj[] = [];
  for (let i = 0; i < ids.length; i += 200) l.push(...await igdb<Obj[]>("games", `fields name, slug, first_release_date, websites.url; where id = (${ids.slice(i, i + 200).join(",")}); limit 500;`));
  return l.sort((a, b) => (a.first_release_date ?? 9e9) - (b.first_release_date ?? 9e9));
}

/** Las wikis de Fandom del grupo (la que puso el admin, siempre; si no, se recuerdan unos días). */
async function wikisDe(grupo: string, nombre: string, fichas: Obj[], dias = 60): Promise<string[]> {
  const { data: g } = await sb.from("se_grupos").select("wikis, wikis_en, wiki_manual").eq("id", grupo).maybeSingle();
  if (g?.wikis && (g.wiki_manual || Date.now() - new Date(g.wikis_en ?? 0).getTime() < dias * 86400000)) return g.wikis;
  const wikis = await fandom.buscarWikis(fichas.flatMap((x) => (x.websites ?? []).map((w: Obj) => String(w.url))), [nombre, ...fichas.map((x) => x.name)]);
  if (!wikis.length && g?.wikis?.length) return g.wikis; // sin respuesta: la de antes
  await sb.from("se_grupos").update({ wikis, wikis_en: new Date().toISOString() }).eq("id", grupo);
  return wikis;
}
async function conWikis(grupo: string, dias = 60) {
  const { ids, nombre } = await juegosDeGrupo(grupo);
  const fichas = ids.length ? await fichasDe(ids) : [];
  const wikis = await wikisDe(grupo, nombre, fichas, dias);
  const juegos = [nombre, ...fichas.map((x) => String(x.name))];
  const deWiki = new Map<string, { todos: Set<string>; protagonistas: Set<string> }>();
  for (const h of wikis) deWiki.set(h, await fandom.personajesDeWiki(h, juegos));
  return { ids, nombre, fichas, wikis, deWiki, juegos };
}

async function personajesDe(grupo: unknown, conFotos = true) {
  const { ids, nombre } = await juegosDeGrupo(grupo);
  const id = String(grupo);
  // De todos los juegos: IGDB da 500 por vez.
  const lista: Obj[] = [];
  for (let off = 0; ids.length && off < 1500; off += 500) {
    const l = await igdb<Obj[]>("characters", `fields name, akas, description, mug_shot.image_id, games; where games = (${ids.join(",")}); limit 500; offset ${off};`);
    lista.push(...l);
    if (l.length < 500) break;
  }
  const { error } = await sb.from("se_grupos").upsert({ id, ambito: "cvj", nombre }, { onConflict: "id" });
  if (error) throw new Error(error.message);
  const fallosAntes = fandom.fallos();
  const c = await conWikis(id, 1).catch((e) => { console.error("Wikis", id, e.message); return null; });
  // Wikidata: nombres y alias en español e inglés de los personajes de estos juegos.
  const wd = await wikidata.personajesDe((c?.fichas ?? []).map((x) => String(x.slug ?? "")));
  const wikisEs = (await Promise.all((c?.wikis ?? []).slice(0, 2).map((h) => fandom.enEspanol(h)))).filter(Boolean);
  await sb.from("se_grupos").update({ wikis_es: wikisEs, ...(wd.length ? { wikidata: wd } : {}) }).eq("id", id);
  // Los principales de cada juego, según la wiki en inglés.
  const propios = await nombresPropios(id, ids);
  const deJuego: { p: fandom.Personaje; pos: number; juego: string }[] = [];
  const host = c?.wikis[0];
  if (host) {
    for (let i = 0; i < propios.length; i += 4) {
      const l = await Promise.all(propios.slice(i, i + 4).map((j) => fandom.principalesDe(host, j.nombre, nombre, propios.map((x) => x.nombre)).catch(() => [] as fandom.Personaje[])));
      l.forEach((ps, k) => ps.forEach((p, pos) => deJuego.push({ p, pos, juego: String(propios[i + k].id) })));
    }
  }
  // Si las páginas de los juegos nombran a pocos, los demás de la wiki (si no es enorme).
  const deLaWiki = host ? [...(c!.deWiki.get(host)?.todos ?? [])] : [];
  const nombrados = new Set(deJuego.map((x) => x.p.titulo)).size;
  if (host && (nombrados < 25 && deLaWiki.length <= 250 || nombrados < 12 && deLaWiki.length <= 400)) {
    const ya = new Set(deJuego.map((x) => x.p.titulo));
    const resto = (await fandom.restoDeWiki(host, deLaWiki, propios.map((x) => x.nombre)).catch(() => [] as fandom.Personaje[])).filter((p) => !ya.has(p.titulo));
    resto.forEach((p, k) => {
      const en = propios.filter((j) => p.juegos.includes(j.nombre));
      for (const j of en.length ? en : [null]) deJuego.push({ p, pos: p.prota && k < 12 ? 3 : 20 + k, juego: j ? String(j.id) : "" });
    });
  }
  // La foto de cada uno: la de su ficha, si es suya y de nadie más.
  const fotosDe = await fandom.conSuFoto(deJuego.map((x) => ({ p: x.p, nombres: [] })), [...deLaWiki, ...deJuego.map((x) => x.p.titulo)], c?.juegos ?? []);
  for (const x of deJuego) x.p = fotosDe.get(`${x.p.host}/${x.p.titulo}`) ?? { ...x.p, url: null };
  const protas = new Set([...(c?.deWiki.values() ?? [])].flatMap((x) => [...x.protagonistas].map((t) => fandom.norm(t.replace(/\s*\([^)]*\)$/, "")))));
  const nombreJuego = new Map((c?.fichas ?? []).map((x) => [Number(x.id), String(x.name)]));
  const dentro = new Set(ids);
  const norm = fandom.norm;
  const basura = /^(cast|((additional|other|extra) )?(character )?voices?|narrator|player|protagonist|unknown)$/i;
  // El mismo personaje, una vez: mismo nombre o "otros nombres" en común.
  const juntos: Obj[] = [];
  for (const x of lista.filter((x) => x.name && !basura.test(x.name) && norm(x.name))) {
    const claves = fandom.variantes(String(x.name)).map(norm).filter(Boolean);
    const gs = (x.games ?? []).map(Number).filter((g: number) => dentro.has(g));
    const ya = juntos.find((y) => y.claves.some((k: string) => claves.includes(k)));
    if (ya) {
      for (const k of claves) if (!ya.claves.includes(k)) ya.claves.push(k);
      for (const g of gs) ya.gs.add(g);
      ya.alias.push(`igdb:${x.id}`);
      ya.foto ??= x.mug_shot?.image_id ?? null;
      ya.descripcion ??= x.description ?? null;
    } else juntos.push({ nombre: String(x.name).slice(0, 80), claves, gs: new Set(gs), alias: [`igdb:${x.id}`], foto: x.mug_shot?.image_id ?? null, descripcion: x.description ?? null });
  }
  for (const x of juntos) x.prota = protas.size <= 40 && x.claves.some((k: string) => protas.has(k));
  // Dos formas del mismo nombre: iguales, o una contiene a la otra entera ("Ezio Auditore" y "Ezio Auditore da Firenze").
  const mismo = (a: string[], b: string[]) => a.some((x) => b.some((y) => { if (x === y) return true; const p = fandom.fuertes(x), q = fandom.fuertes(y); const [m, g] = p.length <= q.length ? [p, q] : [q, p]; return m.length >= 2 && m.every((w) => g.includes(w)); }));
  const deWd = (claves: string[]) => wd.find((w) => [w.en, w.es, ...w.alias].some((n) => n && claves.includes(norm(n))));
  for (const { p, pos, juego } of deJuego) {
    const limpio = p.titulo.replace(/\s*\([^)]*\)$/, "");
    if (basura.test(limpio)) continue;
    const claves = [norm(limpio), ...(deWd([norm(limpio)]) ? [deWd([norm(limpio)])!.en, deWd([norm(limpio)])!.es].filter(Boolean).map((x) => norm(x!)) : [])];
    let x = juntos.find((y) => y.claves.some((k: string) => claves.includes(k))) ?? juntos.find((y) => mismo(y.claves, claves));
    if (!x) { x = { nombre: limpio.slice(0, 80), claves: [], gs: new Set(), alias: [], foto: null, descripcion: null, prota: false }; juntos.push(x); }
    for (const k of claves) if (!x.claves.includes(k)) x.claves.push(k);
    x.alias.push(`fandom:${p.host}/${p.titulo}`);
    if (juego) x.gs.add(Number(juego));
    x.largo = Math.max(x.largo ?? 0, p.largo ?? 0);
    x.pos = Math.min(x.pos ?? 99, pos);
    x.wiki ??= { host: p.host, titulo: p.titulo };
    if (p.url && !x.fandom) x.fandom = p;
    x.prota ||= pos === 0 || (p.prota && pos < 4);
  }
  for (const x of juntos) { const w = deWd(x.claves); x.buscable = w ? [...new Set([w.en, w.es, ...w.alias].filter(Boolean))].slice(0, 24) : []; }
  juntos.sort((a, b) => Number(b.prota) - Number(a.prota) || Number((b.pos ?? 99) < 99) - Number((a.pos ?? 99) < 99) || b.gs.size - a.gs.size || Number(!!b.foto) - Number(!!a.foto) || (b.largo ?? 0) - (a.largo ?? 0) || a.nombre.localeCompare(b.nombre));
  const filas = juntos.slice(0, 320).map((x, i) => ({
    nombre: x.nombre, alias: [...new Set([...x.claves, ...x.alias])], orden: i, protagonista: x.prota, buscable: x.buscable, wiki: x.wiki ?? null,
    descripcion: x.descripcion ? String(x.descripcion).replace(/\s+/g, " ").slice(0, 260) : null,
    juegos: [...x.gs].map((g) => ({ id: g, nombre: nombreJuego.get(g) })).filter((g) => g.nombre).slice(0, 12),
    foto_auto: x.fandom ? `fandom:${x.fandom.url}` : x.foto ? `igdb:${x.foto}` : null, foto_tipo: x.fandom ? "fandom" : x.foto ? "igdb" : null,
    encuadre: x.fandom ? encuadreDe(x.fandom.w, x.fandom.h) : null,
  }));
  const guardados = await guardarPersonajes(id, "cvj", nombre, filas, c?.wikis ?? [], !!c && fandom.fallos() === fallosAntes);
  const fotos = conFotos && c ? await fotosDeGrupo(id, c) : 0;
  return { guardados, fotos, protagonistas: filas.filter((x) => x.protagonista).length, wikis: c?.wikis ?? [] };
}

/** Los juegos que el grupo tiene en la saga (sin ediciones repetidas). */
async function nombresPropios(grupo: string, ids: number[]): Promise<{ id: number; nombre: string }[]> {
  let lista = ids;
  if (grupo[0] === "g") {
    const { data } = await sb.from("sagas_juegos").select("juego_id").eq("saga_id", grupo.slice(1)).eq("excluido", false);
    lista = (data ?? []).map((x: Obj) => Number(x.juego_id));
  }
  const { data } = await sb.from("juegos").select("igdb_id, nombre, anio").in("igdb_id", lista.slice(0, 80)).order("anio");
  const vistos = new Set<string>();
  return (data ?? []).filter((j: Obj) => { const k = fandom.norm(j.nombre); if (vistos.has(k)) return false; vistos.add(k); return true; }).map((j: Obj) => ({ id: Number(j.igdb_id), nombre: j.nombre })).slice(0, 32);
}

// --- Buscar en vivo en todas las fuentes -----------------------------------------
async function buscarPersonaje(c: Obj) {
  const grupo = String(c.grupo ?? "");
  const q = String(c.texto ?? "").replace(/["\\;|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  if (q.length < 2) return { ya: [], igdb: [], fandom: [], es: [] };
  const { ids, nombre } = await juegosDeGrupo(grupo);
  let { data: g } = await sb.from("se_grupos").select("wikis, wikis_es, wikidata").eq("id", grupo).maybeSingle();
  if (!g?.wikis) {
    await sb.from("se_grupos").upsert({ id: grupo, ambito: "cvj", nombre }, { onConflict: "id" });
    const w = await wikisDe(grupo, nombre, ids.length ? await fichasDe(ids) : []);
    g = { wikis: w, wikis_es: g?.wikis_es ?? null, wikidata: g?.wikidata ?? null };
  }
  const { data: hay } = await sb.from("se_personajes").select("id, nombre, alias, buscable, oculto").eq("grupo", grupo);
  // Sus otros nombres: los de Wikidata de la saga o, si no, en vivo.
  let wd: Obj[] = (g!.wikidata ?? []).map((w: Obj) => ({ ...w, n: Math.max(...[w.en, w.es, ...(w.alias ?? [])].filter(Boolean).map((n: string) => fandom.encaje(q, n))) })).filter((w: Obj) => w.n >= 0.6).sort((a: Obj, b: Obj) => b.n - a.n).slice(0, 3);
  if (!wd.length) wd = await wikidata.buscar(q, fandom.fuertes(nombre).slice(0, 2));
  const textos = [...new Set([q, ...wd.flatMap((w) => [w.en, w.es])].filter(Boolean) as string[])].slice(0, 5);
  const dentro = new Set(ids);
  const propios = await nombresPropios(grupo, ids);
  const nombreJ = new Map(propios.map((x) => [x.id, x.nombre]));
  const [deIgdb, ...deWikis] = await Promise.all([
    Promise.all(textos.slice(0, 3).map((t) => igdb<Obj[]>("characters", `search "${t.replace(/"/g, "")}"; fields name, mug_shot.image_id, games; limit 25;`).catch(() => [] as Obj[]))).then((l) => l.flat()),
    ...(g!.wikis ?? []).slice(0, 2).map((h: string) => fandom.buscarEnWiki(h, textos, propios.map((x) => x.nombre)).catch(() => [])),
    ...(g!.wikis_es ?? []).slice(0, 1).map((h: string) => fandom.buscarEnWiki(h, textos, propios.map((x) => x.nombre)).catch(() => [])),
  ]);
  const ya = new Set<string>();
  const ocultos = new Set<string>();
  const nombresDe = (x: Obj) => [x.nombre, ...(x.buscable ?? []), ...(x.alias ?? []).filter((a: string) => !/^(igdb|fandom):/.test(a))];
  for (const x of hay ?? []) if (!x.oculto && Math.max(...nombresDe(x).map((n) => Math.max(...textos.map((t) => fandom.encaje(t, n))))) >= 0.6) ya.add(x.id);
  // Lo que ya está importado no se ofrece otra vez.
  const importado = (clave: string, nom: string) => {
    const x = (hay ?? []).find((y: Obj) => (y.alias ?? []).includes(clave) || nombresDe(y).some((n) => fandom.norm(n) === fandom.norm(nom)));
    if (x) (x.oculto ? ocultos : ya).add(x.oculto ? fandom.norm(nom) : x.id);
    return !!x;
  };
  const vistos: string[] = [];
  const nuevo = (nom: string) => { const k = fandom.norm(nom); if (vistos.includes(k)) return false; vistos.push(k); return true; };
  const limpio = (t: string) => t.replace(/\s*\([^)]*\)$/, "");
  const en = deWikis.slice(0, Math.min(2, (g!.wikis ?? []).length)).flat() as fandom.Personaje[];
  const es = deWikis.slice(Math.min(2, (g!.wikis ?? []).length)).flat() as fandom.Personaje[];
  const pintar = (p: fandom.Personaje) => ({ host: p.host, titulo: p.titulo, nombre: limpio(p.titulo), foto: p.url, encuadre: encuadreDe(p.w, p.h), juegos: p.juegos.slice(0, 3) });
  const rIgdb = deIgdb.filter((x) => (x.games ?? []).some((j: number) => dentro.has(j)) && Math.max(...textos.map((t) => fandom.encaje(t, x.name))) >= 0.5)
    .filter((x) => !importado(`igdb:${x.id}`, x.name) && nuevo(x.name)).slice(0, 8)
    .map((x) => ({ id: x.id, nombre: x.name, foto: x.mug_shot?.image_id ? `igdb:${x.mug_shot.image_id}` : null, juegos: (x.games ?? []).map((j: number) => nombreJ.get(j)).filter(Boolean).slice(0, 3) }));
  const rEn = en.filter((p) => !importado(`fandom:${p.host}/${p.titulo}`, limpio(p.titulo)) && nuevo(limpio(p.titulo))).slice(0, 10).map(pintar);
  // En español, solo lo que no es ya uno de los de antes con otro nombre.
  const otros = (nom: string) => { const a = fandom.fuertes(nom); return [...rEn.map((x) => x.nombre), ...rIgdb.map((x) => x.nombre), ...(hay ?? []).filter((x: Obj) => ya.has(x.id)).map((x: Obj) => x.nombre)].some((n) => { const b = fandom.fuertes(n); const [m, gr] = a.length <= b.length ? [a, b] : [b, a]; return m.length > 0 && m.every((w) => gr.includes(w)); }); };
  const rEs = es.filter((p) => !importado(`fandom:${p.host}/${p.titulo}`, limpio(p.titulo)) && !otros(limpio(p.titulo)) && nuevo(limpio(p.titulo))).slice(0, 6).map(pintar);
  return { ya: [...ya], ocultos: ocultos.size, igdb: rIgdb, fandom: rEn, es: rEs };
}

/** Añadir uno encontrado en una fuente (cualquier usuario). Se vuelve a comprobar en la fuente. */
async function anadirPersonaje(c: Obj) {
  const grupo = String(c.grupo ?? "");
  const { data: u } = await sb.from("usuarios").select("activo").eq("id", String(c.usuario ?? "")).maybeSingle();
  if (!u?.activo) throw new ErrorPublico("No puedes añadirlo", 403);
  const { ids } = await juegosDeGrupo(grupo);
  const { data: hay } = await sb.from("se_personajes").select("id, nombre, alias, buscable, oculto").eq("grupo", grupo);
  const { data: g } = await sb.from("se_grupos").select("wikis, wikis_es, wikidata").eq("id", grupo).maybeSingle();
  if (!g) throw new ErrorPublico("Esa saga no existe", 404);
  const propios = await nombresPropios(grupo, ids);
  let fila: Obj;
  if (c.fuente === "igdb") {
    const [x] = await igdb<Obj[]>("characters", `fields name, description, mug_shot.image_id, games; where id = ${Number(c.id) || 0};`);
    if (!x || !(x.games ?? []).some((j: number) => ids.includes(j))) throw new ErrorPublico("No es de esta saga", 404);
    fila = { nombre: String(x.name).slice(0, 80), clave: `igdb:${x.id}`, foto_auto: x.mug_shot?.image_id ? `igdb:${x.mug_shot.image_id}` : null, foto_tipo: x.mug_shot?.image_id ? "igdb" : null, descripcion: x.description?.slice(0, 260) ?? null, juegos: propios.filter((j) => x.games.includes(j.id)).slice(0, 12) };
  } else {
    const host = String(c.host ?? "");
    if (![...(g.wikis ?? []), ...(g.wikis_es ?? [])].includes(host)) throw new ErrorPublico("Esa wiki no es de esta saga", 400);
    const titulo = String(c.titulo ?? "").slice(0, 120);
    const p = [...(await fandom.detalles(host, [titulo], propios.map((x) => x.nombre))).values()][0];
    if (!p) throw new ErrorPublico("Esa página no es de un personaje", 400);
    fila = { nombre: p.titulo.replace(/\s*\([^)]*\)$/, "").slice(0, 80), clave: `fandom:${p.host}/${p.titulo}`, foto_auto: p.url ? `fandom:${p.url}` : null, foto_tipo: p.url ? "fandom" : null, encuadre: p.url ? encuadreDe(p.w, p.h) : null, wiki: { host: p.host, titulo: p.titulo }, juegos: propios.filter((j) => p.juegos.includes(j.nombre)).slice(0, 12) };
  }
  const k = fandom.norm(fila.nombre);
  const ya = (hay ?? []).find((x: Obj) => (x.alias ?? []).includes(fila.clave) || (x.alias ?? []).includes(k) || fandom.norm(x.nombre) === k);
  if (ya?.oculto) throw new ErrorPublico("El admin quitó ese personaje", 409);
  if (ya) return { id: ya.id, nuevo: false };
  const w = (g.wikidata ?? []).find((x: Obj) => [x.en, x.es, ...(x.alias ?? [])].some((n) => n && fandom.norm(n) === k));
  const { clave, ...resto } = fila;
  const { data, error } = await sb.from("se_personajes").insert({
    grupo, alias: [k, clave], foto_mirada: true, orden: 5000, anadido_por: c.usuario,
    buscable: w ? [...new Set([w.en, w.es, ...(w.alias ?? [])].filter(Boolean))].slice(0, 24) : [], ...resto,
  }).select("id").single();
  if (error) throw new Error(error.message);
  // Sin foto en su fuente: se le busca en Fandom por detrás.
  if (!fila.foto_auto) { try { await fotosDeGrupo(grupo, await conWikis(grupo)); } catch { /* ya lo hará la tarea */ } }
  return { id: data.id, nuevo: true };
}

/** Encuadre de partida: en las verticales, arriba (ahí suele estar la cara). */
const encuadreDe = (w: number, h: number) => ({ x: 50, y: h > w * 1.15 ? 3 : h > w ? 10 : 25, zoom: h > w * 2.2 ? 1.5 : 1 });

/** Cambia la foto de cada página por una que sea suya de verdad (o ninguna). ps: id → página */
async function soloSuFoto(ps: Map<string, fandom.Pagina>, nombres: Map<string, string>, c: Awaited<ReturnType<typeof conWikis>>) {
  const otros = [...c.deWiki.values()].flatMap((x) => [...x.todos]);
  const buenas = await fandom.conSuFoto([...ps].map(([id, p]) => ({ p, nombres: [nombres.get(id) ?? p.titulo] })), otros, c.juegos);
  for (const [id, p] of ps) ps.set(id, buenas.get(`${p.host}/${p.titulo}`) ?? { ...p, url: null });
}
/** Foto de Fandom para los del grupo que no tengan (una, y solo si es fiable). */
async function fotosDeGrupo(grupo: string, c: Awaited<ReturnType<typeof conWikis>>): Promise<number> {
  const { data } = await sb.from("se_personajes").select("id, nombre, alias, wiki_mirado").eq("grupo", grupo).is("foto", null).is("foto_auto", null);
  const lista = (data ?? []).filter((p: Obj) => !p.wiki_mirado || Date.now() - new Date(p.wiki_mirado).getTime() > 30 * 86400000);
  if (!lista.length) return 0;
  const porWiki = new Map([...c.deWiki].map(([h, x]) => [h, x.todos]));
  const ps = c.wikis.length ? await fandom.emparejar(c.wikis, lista.map((p: Obj) => ({ id: p.id, nombres: fandom.variantes(p.nombre) })), porWiki) : new Map<string, fandom.Pagina>();
  await soloSuFoto(ps, new Map(lista.map((p: Obj) => [p.id, p.nombre])), c);
  const usadas = new Set<string>();
  let n = 0;
  for (let i = 0; i < lista.length; i += 20) {
    await Promise.all(lista.slice(i, i + 20).map(async (p: Obj) => {
      const x = ps.get(p.id);
      const foto = x?.url && !usadas.has(x.url) ? x.url : null; // la misma para dos: no es de fiar
      if (foto) { usadas.add(foto); n++; }
      await sb.from("se_personajes").update({
        wiki_mirado: new Date().toISOString(), ...(x ? { wiki: { host: x.host, titulo: x.titulo } } : {}),
        ...(foto ? { foto_auto: `fandom:${foto}`, foto_tipo: "fandom", encuadre: encuadreDe(x!.w, x!.h) } : {}),
      }).eq("id", p.id).is("foto", null).is("foto_auto", null);
    }));
  }
  return n;
}

/** Tarea cvj-fotos (o un grupo concreto): sagas sin personajes y personajes sin foto. */
async function seFotos(grupo?: unknown) {
  if (grupo) return { fotos: await fotosDeGrupo(String(grupo), await conWikis(String(grupo))) };
  const t0 = Date.now();
  const queda = () => Date.now() - t0 < 22000;
  const hecho: Obj[] = [];
  const intentar = async (id: string, f: () => Promise<Obj>) => { try { hecho.push({ id, ...await f() }); } catch (e) { hecho.push({ id, error: (e as Error).message }); } };
  const [{ data: sagas }, { data: grupos }, { data: sueltos }] = await Promise.all([
    sb.from("sagas").select("id").eq("oculta", false).is("fusionada_en", null),
    sb.from("se_grupos").select("id, personajes_en, wikis_en, wikis_es").eq("ambito", "cvj"),
    sb.from("se_personajes").select("grupo, se_grupos!inner(ambito)").eq("se_grupos.ambito", "cvj").is("foto", null).is("foto_auto", null).is("wiki_mirado", null).limit(500),
  ]);
  // Sin mirar, o de antes de que hubiera wikis.
  const listos = new Set((grupos ?? []).filter((g: Obj) => g.personajes_en && g.wikis_en && g.wikis_es).map((g: Obj) => g.id));
  const pendientes = [...new Set([...(sagas ?? []).map((s: Obj) => `g${s.id}`), ...(grupos ?? []).map((g: Obj) => g.id)])].filter((id) => !listos.has(id));
  for (const id of pendientes) { if (!queda()) break; await intentar(id, () => personajesDe(id)); }
  const conFalta = [...new Set((sueltos ?? []).map((x: Obj) => x.grupo))].filter((id) => listos.has(id));
  for (const id of conFalta) { if (!queda()) break; await intentar(id as string, async () => ({ fotos: await fotosDeGrupo(id as string, await conWikis(id as string)) })); }
  return { hecho, quedan: Math.max(0, pendientes.length + conFalta.length - hecho.length) };
}

// --- Para el admin -------------------------------------------------------------
/** Imágenes para un personaje (o un nombre nuevo): las de su página de Fandom y las de IGDB. */
async function imagenesPersonaje(c: Obj) {
  const { data: p } = c.id ? await sb.from("se_personajes").select("*").eq("id", String(c.id)).maybeSingle() : { data: null };
  const grupo = String(p?.grupo ?? c.grupo ?? "");
  const nombre = String(p?.nombre ?? c.nombre ?? "").slice(0, 80);
  const { ids } = await juegosDeGrupo(grupo);
  const pedir = (t: string) => igdb<Obj[]>(t, `fields image_id; where game = (${ids.slice(0, 60).join(",")}); limit 50;`).catch(() => [] as Obj[]);
  const deIgdb = (async () => ids.length ? [...await pedir("artworks"), ...await pedir("screenshots")] : [])();
  let wiki: string[] = [];
  try {
    let pag: fandom.Pagina | null = null;
    if (p?.wiki?.host) pag = (await fandom.paginas(p.wiki.host, [p.wiki.titulo])).get(p.wiki.titulo) ?? null;
    if (!pag && nombre) {
      const w = await conWikis(grupo);
      const m = await fandom.emparejar(w.wikis, [{ id: "x", nombres: fandom.variantes(nombre) }], new Map([...w.deWiki].map(([h, x]) => [h, x.todos])));
      pag = m.get("x") ?? await fandom.buscarPagina(w.wikis, nombre);
    }
    if (pag) wiki = await fandom.imagenesDe(pag);
  } catch (e) { console.error("Imágenes wiki", (e as Error).message); }
  const obra = [...new Set((await deIgdb).map((x) => x.image_id).filter(Boolean))];
  return { wiki, obra };
}
/** Personajes de la wiki que aún no están en el grupo. */
async function wikiPersonajes(grupo: unknown) {
  const id = String(grupo);
  const c = await conWikis(id);
  const { data } = await sb.from("se_personajes").select("nombre, alias, wiki").eq("grupo", id);
  const hay = new Set((data ?? []).flatMap((p: Obj) => [...(p.alias ?? []), ...fandom.variantes(p.nombre).map(fandom.norm), ...(p.wiki?.titulo ? [fandom.norm(p.wiki.titulo)] : [])]));
  const l = new Map<string, Obj>();
  for (const [host, x] of c.deWiki) for (const t of x.todos) {
    const k = fandom.norm(t.replace(/\s*\([^)]*\)$/, ""));
    if (!k || hay.has(k) || hay.has(fandom.norm(t)) || l.has(k)) continue;
    l.set(k, { titulo: t, host, protagonista: x.protagonistas.has(t) });
  }
  return { wikis: c.wikis, lista: [...l.values()].sort((a, b) => Number(b.protagonista) - Number(a.protagonista) || a.titulo.localeCompare(b.titulo)).slice(0, 1500) };
}
/** "Completar fotos de la saga": una candidata para cada uno sin foto (aunque no sea segura). */
async function candidatasFotos(grupo: unknown) {
  const id = String(grupo);
  const c = await conWikis(id);
  const { data } = await sb.from("se_personajes").select("id, nombre, alias").eq("grupo", id).is("foto", null).is("foto_auto", null).eq("oculto", false).order("orden").limit(80);
  const lista = data ?? [];
  const firmes = await fandom.emparejar(c.wikis, lista.map((p: Obj) => ({ id: p.id, nombres: fandom.variantes(p.nombre) })), new Map([...c.deWiki].map(([h, x]) => [h, x.todos])));
  const nombres = new Map<string, string>(lista.map((p: Obj) => [p.id, p.nombre]));
  await soloSuFoto(firmes, nombres, c);
  const salida: Obj[] = [];
  const flojas = new Map<string, fandom.Pagina>();
  for (let i = 0; i < lista.length; i += 6) {
    await Promise.all(lista.slice(i, i + 6).map(async (p: Obj) => {
      if (firmes.get(p.id)?.url) return;
      const x = await fandom.buscarPagina(c.wikis, p.nombre);
      if (x) flojas.set(p.id, x);
    }));
  }
  await soloSuFoto(flojas, nombres, c);
  for (const p of lista) {
    const x = firmes.get(p.id)?.url ? firmes.get(p.id) : flojas.get(p.id);
    if (x?.url) salida.push({ id: p.id, nombre: p.nombre, titulo: x.titulo, url: x.url, encuadre: encuadreDe(x.w, x.h) });
  }
  return { wikis: c.wikis, sinFoto: lista.length, lista: salida };
}
/** Para la pantalla del pacto: quién es (si aún no se sabe). */
async function seFicha(pid: unknown) {
  const { data: p } = await sb.from("se_personajes").select("*").eq("id", String(pid ?? "")).maybeSingle();
  if (!p || !/^[gj]/.test(p.grupo)) throw new ErrorPublico("No existe", 404);
  let descripcion = p.descripcion;
  if (!descripcion) {
    let w = p.wiki;
    if (!w) {
      const c = await conWikis(p.grupo);
      const m = await fandom.emparejar(c.wikis, [{ id: "x", nombres: fandom.variantes(p.nombre) }], new Map([...c.deWiki].map(([h, x]) => [h, x.todos])));
      if (m.get("x")) w = { host: m.get("x")!.host, titulo: m.get("x")!.titulo };
    }
    if (w) descripcion = await fandom.resumen({ ...w, url: null, w: 0, h: 0 });
    if (w || descripcion) await sb.from("se_personajes").update({ ...(descripcion ? { descripcion } : {}), ...(w ? { wiki: w } : {}) }).eq("id", p.id);
  }
  return { descripcion: descripcion ?? null, juegos: p.juegos ?? [] };
}

// -----------------------------------------------------------------------------
// Servidor
// -----------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usa POST" }, 405);

  try {
    let cuerpo: Record<string, unknown>;
    try {
      cuerpo = await req.json();
    } catch {
      throw new ErrorPublico("El cuerpo debe ser JSON");
    }

    switch (cuerpo.accion) {
      case "buscar":
        return json(await buscar(String(cuerpo.texto ?? "")));
      case "tipos":
        return json(await tipos());
      case "depurar":
        return json(await depurar(String(cuerpo.texto ?? "")));
      case "emparejar":
        return json(await emparejarPsn({
          nombre: String(cuerpo.nombre ?? ""),
          titleId: String(cuerpo.title_id ?? ""),
          plataforma: String(cuerpo.plataforma ?? ""),
          primeraVez: cuerpo.primera_vez ? String(cuerpo.primera_vez) : null,
          valorados: Array.isArray(cuerpo.valorados) ? cuerpo.valorados.map(Number) : [],
          depurar: cuerpo.depurar === true,
        }));
      case "revisar_juegos":
      case "revisar_online":
        return json(await revisarJuegos());
      case "generar_sagas":
        return json(await generarSagas(cuerpo.todas === true));
      case "steam_appids":
        return json(await porAppidSteam(Array.isArray(cuerpo.appids) ? cuerpo.appids.map(String) : []));
      case "tiempos":
        return json(await actualizarTiempos());
      case "arte":
        return json(await actualizarArte());
      case "clasificar":
        return json(await clasificar(cuerpo.todos === true));
      case "artes": {
        const id = Number(cuerpo.igdb_id);
        if (!Number.isInteger(id) || id <= 0) throw new ErrorPublico("igdb_id no válido");
        return json(await artesDe(id));
      }
      case "imagenes_personaje":
        return json(await imagenesPersonaje(cuerpo as Obj));
      case "wiki_personajes":
        return json(await wikiPersonajes(cuerpo.grupo));
      case "buscar_personaje":
        return json(await buscarPersonaje(cuerpo as Obj));
      case "anadir_personaje":
        return json(await anadirPersonaje(cuerpo as Obj));
      case "candidatas_fotos":
        return json(await candidatasFotos(cuerpo.grupo));
      case "se_fotos":
        return json(await seFotos(cuerpo.grupo));
      case "se_ficha":
        return json(await seFicha(cuerpo.id));
      case "personajes":
        return json(await personajesDe(cuerpo.grupo));
      case "enlace": {
        // Banda sonora de las columnas: datos de un enlace de Spotify o YouTube.
        const m = await datosEnlace(String(cuerpo.url ?? ""));
        if (!m) throw new ErrorPublico("Pega un enlace de Spotify o de YouTube");
        return json(m);
      }
      case "fusionar_versiones":
        return json(await fusionarVersiones());
      case "juego": {
        const id = Number(cuerpo.igdb_id);
        if (!Number.isInteger(id) || id <= 0) throw new ErrorPublico("igdb_id no válido");
        return json(await juego(id));
      }
      default:
        throw new ErrorPublico('Acción desconocida (usa "buscar", "juego" o "tipos")');
    }
  } catch (e) {
    if (e instanceof ErrorPublico) return json({ error: e.message }, e.estado);
    console.error(e);
    return json({ error: "Error interno" }, 500);
  }
});
