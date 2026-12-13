// =============================================================================
// CVJ · Edge Function "tmdb": proxy de la API de TMDB para CP (Críticas de Películas).
// Secreto necesario: TMDB_TOKEN (token de lectura v4, va como Bearer).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase solo.
// Desplegar con "Verify JWT" DESACTIVADO (lo hace el workflow).
//
// Peticiones (POST, JSON):
//   { "accion": "buscar", "texto": "the bear", "pagina": 1 }
//       → { resultados: [medio…], paginas } (solo películas y series; las primeras con duración o
//         temporadas). No se guardan en la caché.
//   { "accion": "ficha", "id": "p693134" }   (p = película, s = serie)
//       → { medio } y lo guarda en la tabla medios (la caché que lee la app).
//   { "accion": "descubrir", "tipo": "pelicula"|"serie", "orden": "populares"|"mejores",
//     "pagina": 1, "decada": 1990 | null, "genero": 18 | null }
//       → { resultados: [medio…], paginas } ("Ponerse al día"; no se guardan)
//     Además, opcionales: "generos": [ids], "idiomas": ["en"], "paises": ["US"] (cualquiera de
//     cada lista) y "amplio": true (también lo poco votado).
//   { "accion": "recomendar", "ids": ["p603", ...] (≤ 6), "pagina": 1 }
//       → { resultados: [medio + por…] } (recomendadas y parecidas de cada uno; no se guardan)
//   { "accion": "catalogo", "dia"?: 1-30 }   (tarea cp-catalogo) → llena cp_titulos ("Quizá buscas")
//   { "accion": "fila", "fila": tendencias|cines|series|estrenos|mejores|porque (+ id)|genero (+ tipo, genero), "pagina" }
//       → { resultados, paginas } ("Descubrir" de la Cartelera; caché de 6 h en cp_cache)
//   { "accion": "generos" }   → { pelicula: [{id, nombre}], serie: [...] }
//   { "accion": "emparejar", "filas": [{ imdb?, titulo?, anio?, tipo? }] }   (importar; ≤ 60)
//       → { resultados: [medio | null] } en el mismo orden
//   { "accion": "guardar_medios", "ids": ["p603", ...] }   (≤ 60) → los guarda en medios
//   { "accion": "saga", "id": 1241 }   → { saga } (colección oficial de TMDB: sus películas en orden
//       de estreno; se guarda en cp_sagas)
//   { "accion": "personajes", "grupo": "c1575" | "s1396" | "p603" }   ("Soy ese") → llena se_personajes
//   { "accion": "foto_personaje", "id": uuid }   → busca su fotograma si aún no se ha mirado
//   { "accion": "se_fotos", "grupo"?: "c1575" }   (tarea cp-fotos, cada hora) → la foto del personaje
//       (AniList o Fandom) de los que aún no se han mirado
//   { "accion": "estrenos" }   (tarea cp-estrenos, cada día)
//       → revisa las series de las listas y avisa de las temporadas nuevas (cp_estreno()).
// Todo en español (es-ES), con el título original y la sinopsis en inglés de respaldo.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";
import * as fandom from "../igdb/fandom.ts";
import * as fotos from "./fotos.ts";

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

const TOKEN = Deno.env.get("TMDB_TOKEN") ?? "";
const API = "https://api.themoviedb.org/3";

const sb = createClient(
  Deno.env.get("SUPABASE_URL") ?? "",
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
  { auth: { persistSession: false, autoRefreshToken: false } },
);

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

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

async function tmdb(ruta: string, params: Record<string, string> = {}): Promise<Obj> {
  if (!TOKEN) throw new ErrorPublico("Falta el secreto TMDB_TOKEN en Supabase", 500);
  const url = new URL(API + ruta);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  for (let intento = 0; intento < 3; intento++) {
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${TOKEN}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15000),
    });
    if (r.status === 429) { await new Promise((ok) => setTimeout(ok, 1000 * (intento + 1))); continue; }
    if (r.status === 404) throw new ErrorPublico("No existe en TMDB", 404);
    if (!r.ok) throw new ErrorPublico(`TMDB respondió ${r.status}`, 502);
    return await r.json();
  }
  throw new ErrorPublico("TMDB está saturado; prueba en un momento", 503);
}

// -----------------------------------------------------------------------------
// De TMDB a una fila de medios
// -----------------------------------------------------------------------------
const anioDe = (f?: string | null) => (f && /^\d{4}/.test(f) ? Number(f.slice(0, 4)) : null);
const limpio = (t?: string | null) => (typeof t === "string" && t.trim() ? t.trim() : null);

/** Sinopsis breve: hasta ~420 caracteres, cortada en una frase o en una palabra. */
function breve(t?: string | null): string | null {
  const s = limpio(t);
  if (!s) return null;
  if (s.length <= 420) return s;
  const corte = s.slice(0, 420);
  const punto = corte.lastIndexOf(". ");
  return (punto > 200 ? corte.slice(0, punto + 1) : corte.slice(0, corte.lastIndexOf(" ")) + "…");
}

function nombres(lista: string[]): string | null {
  const l = [...new Set(lista.filter(Boolean))];
  if (!l.length) return null;
  if (l.length === 1) return l[0];
  const pocos = l.slice(0, 3);
  return pocos.slice(0, -1).join(", ") + " y " + pocos[pocos.length - 1];
}

// Los géneros de series que TMDB no traduce (vienen en inglés aunque se pida es-ES).
const GENEROS: Record<string, string> = {
  "Action & Adventure": "Acción y aventura",
  "Sci-Fi & Fantasy": "Ciencia ficción y fantasía",
  "War & Politics": "Bélica y política",
  "Kids": "Infantil",
  "News": "Noticias",
  "Reality": "Telerrealidad",
  "Soap": "Telenovela",
  "Talk": "Entrevistas",
};
const generos = (d: Obj): string[] => (d.genres ?? []).map((g: Obj) => GENEROS[g.name] ?? g.name).filter(Boolean);

/** Países de origen (códigos: ES, US...). */
const paisesDe = (d: Obj): string[] => (d.origin_country?.length ? d.origin_country : (d.production_countries ?? []).map((c: Obj) => c.iso_3166_1)) ?? [];

/** "Rocky - Colección", "Colección Alien", "Rocky Collection" → el nombre a secas. */
const nombreSaga = (t?: string | null) => limpio(t?.replace(/\s*[-–:]?\s*[([]?\s*(colecci[oó]n|collection)\s*[)\]]?\s*$/i, "").replace(/^colecci[oó]n\s+(de\s+)?/i, ""));

/** El título en inglés y los alternativos (de append_to_response translations,alternative_titles). */
function titulosDe(d: Obj, peli: boolean): { titulo_en: string | null; titulos_alt: string[] | null } {
  const original = limpio(peli ? d.original_title : d.original_name);
  const trad = (d.translations?.translations ?? []).filter((t: Obj) => t.iso_639_1 === "en");
  const enUs = trad.find((t: Obj) => t.iso_3166_1 === "US") ?? trad[0];
  const titulo_en = limpio(peli ? enUs?.data?.title : enUs?.data?.name) ?? (d.original_language === "en" ? original : null);
  const clave = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
  const ya = new Set([limpio(peli ? d.title : d.name), original, titulo_en].filter(Boolean).map((t) => clave(t as string)));
  const alt: string[] = [];
  for (const t of d.alternative_titles?.titles ?? d.alternative_titles?.results ?? []) {
    const x = limpio(t.title);
    if (!x || x.length > 120 || ya.has(clave(x))) continue;
    ya.add(clave(x));
    alt.push(x);
    if (alt.length >= 20) break;
  }
  return { titulo_en, titulos_alt: d.alternative_titles ? alt : null };
}

function filaPelicula(d: Obj, en?: Obj | null): Obj {
  const directores = (d.credits?.crew ?? []).filter((c: Obj) => c.job === "Director").map((c: Obj) => c.name);
  return {
    id: `p${d.id}`,
    tipo: "pelicula",
    tmdb_id: d.id,
    titulo: limpio(d.title) ?? limpio(d.original_title) ?? limpio(en?.title) ?? "Sin título",
    titulo_original: limpio(d.original_title),
    ...titulosDe(d, true),
    anio: anioDe(d.release_date),
    poster: d.poster_path ?? en?.poster_path ?? null,
    fondo: d.backdrop_path ?? null,
    duracion: d.runtime || null,
    temporadas: null,
    episodios: null,
    direccion: nombres(directores),
    generos: generos(d),
    idioma: d.original_language ?? null,
    paises: paisesDe(d),
    sinopsis: breve(d.overview) ?? breve(en?.overview),
    saga: { id: d.belongs_to_collection?.id ?? null, nombre: nombreSaga(d.belongs_to_collection?.name) },
    actualizado_en: new Date().toISOString(),
  };
}

function filaSerie(d: Obj, en?: Obj | null): Obj {
  // Temporadas "de verdad": sin los especiales (temporada 0) ni las anunciadas sin emitir.
  const hoy = new Date().toISOString().slice(0, 10);
  const emitidas = (d.seasons ?? []).filter((s: Obj) => s.season_number > 0 && (!s.air_date || s.air_date <= hoy));
  const temporadas = emitidas.length ? Math.max(...emitidas.map((s: Obj) => s.season_number)) : (d.number_of_seasons || null);
  return {
    id: `s${d.id}`,
    tipo: "serie",
    tmdb_id: d.id,
    titulo: limpio(d.name) ?? limpio(d.original_name) ?? limpio(en?.name) ?? "Sin título",
    titulo_original: limpio(d.original_name),
    ...titulosDe(d, false),
    anio: anioDe(d.first_air_date),
    poster: d.poster_path ?? en?.poster_path ?? null,
    fondo: d.backdrop_path ?? null,
    duracion: null,
    temporadas,
    episodios: d.number_of_episodes || null,
    temporadas_info: emitidas.map((s: Obj) => ({ n: s.season_number, nombre: limpio(s.name), anio: anioDe(s.air_date), episodios: s.episode_count || null, poster: s.poster_path ?? null })),
    direccion: nombres((d.created_by ?? []).map((c: Obj) => c.name)),
    generos: generos(d),
    idioma: d.original_language ?? null,
    paises: paisesDe(d),
    sinopsis: breve(d.overview) ?? breve(en?.overview),
    actualizado_en: new Date().toISOString(),
  };
}

function partirId(id: unknown): { tipo: "pelicula" | "serie"; tmdbId: number } {
  const m = String(id ?? "").match(/^([ps])(\d{1,9})$/);
  if (!m) throw new ErrorPublico("id no válido (p123 o s123)");
  return { tipo: m[1] === "p" ? "pelicula" : "serie", tmdbId: Number(m[2]) };
}

/** Ficha completa en español (y lo que falte, en inglés). */
async function fichaTmdb(tipo: "pelicula" | "serie", tmdbId: number): Promise<Obj> {
  const ruta = tipo === "pelicula" ? `/movie/${tmdbId}` : `/tv/${tmdbId}`;
  const d = await tmdb(ruta, { language: "es-ES", append_to_response: tipo === "pelicula" ? "credits,translations,alternative_titles" : "translations,alternative_titles" });
  const falta = !limpio(d.overview) || !d.poster_path || !limpio(tipo === "pelicula" ? d.title : d.name);
  const en = falta ? await tmdb(ruta, { language: "en-US" }).catch(() => null) : null;
  return tipo === "pelicula" ? filaPelicula(d, en) : filaSerie(d, en);
}

async function guardar(fila: Obj) {
  const { error } = await sb.from("medios").upsert(fila, { onConflict: "id" });
  if (error) console.error("Guardando medio:", error.message);
}

// -----------------------------------------------------------------------------
// Acciones
// -----------------------------------------------------------------------------
async function buscar(texto: string, pagina = 1): Promise<Obj> {
  const q = texto.trim().slice(0, 100);
  if (q.length < 2) return { resultados: [] };
  const pag = String(Math.min(500, Math.max(1, Math.trunc(pagina) || 1)));
  // En español y, a la vez, en inglés: el título inglés también cuenta para ordenar ("spirited away").
  const [r, ingles] = await Promise.all([
    tmdb("/search/multi", { query: q, language: "es-ES", include_adult: "false", page: pag }),
    tmdb("/search/multi", { query: q, language: "en-US", include_adult: "false", page: pag }).catch(() => ({ results: [] } as Obj)),
  ]);
  const enIngles = new Map<number, string>((ingles.results ?? []).map((x: Obj) => [x.id, x.title ?? x.name]));
  const buscado = normal(q);
  // Coincide con el título en español, el original o el inglés: entero (3), al principio (2) o dentro (1).
  const parecido = (x: Obj) => Math.max(0, ...[x.title, x.name, x.original_title, x.original_name, enIngles.get(x.id)]
    .filter(Boolean).map((t) => { const n = normal(t); return n === buscado ? 3 : n.startsWith(buscado) ? 2 : n.includes(buscado) ? 1 : 0; }));
  const base = (r.results ?? []).filter((x: Obj) => x.media_type === "movie" || x.media_type === "tv")
    .map((x: Obj, i: number) => ({ x, i, p: parecido(x) }))
    .sort((a: Obj, b: Obj) => b.p - a.p || a.i - b.i)
    .map((a: Obj) => a.x);
  // Las primeras, con su ficha (duración o temporadas y quién la dirige); el resto, lo básico.
  const conFicha = await Promise.all(base.map((x: Obj, i: number) => {
    const tipo = x.media_type === "movie" ? "pelicula" : "serie";
    if (i >= 8 || pagina > 1) return Promise.resolve(null);
    return fichaTmdb(tipo, x.id).catch(() => null);
  }));
  const resultados = base.map((x: Obj, i: number) => {
    if (conFicha[i]) return conFicha[i];
    const peli = x.media_type === "movie";
    return {
      id: `${peli ? "p" : "s"}${x.id}`,
      tipo: peli ? "pelicula" : "serie",
      tmdb_id: x.id,
      titulo: limpio(peli ? x.title : x.name) ?? limpio(peli ? x.original_title : x.original_name) ?? "Sin título",
      titulo_original: limpio(peli ? x.original_title : x.original_name),
      anio: anioDe(peli ? x.release_date : x.first_air_date),
      poster: x.poster_path ?? null,
      fondo: x.backdrop_path ?? null,
      duracion: null, temporadas: null, episodios: null, direccion: null,
      generos: [], sinopsis: breve(x.overview),
      parcial: true,
    };
  });
  return { resultados, paginas: r.total_pages ?? 1 };
}

// -----------------------------------------------------------------------------
// Ponerse al día: populares y mejor valoradas (con filtros), sin ficha (rápido)
// -----------------------------------------------------------------------------
// Nombres de los géneros (los listados solo traen números); se piden una vez por arranque.
const nombresGenero = new Map<number, string>();
async function conGeneros(): Promise<void> {
  if (nombresGenero.size) return;
  const ls = await Promise.all(["movie", "tv"].map((t) => tmdb(`/genre/${t}/list`, { language: "es-ES" })));
  for (const l of ls) for (const g of l.genres ?? []) nombresGenero.set(g.id, GENEROS[g.name] ?? g.name);
}

/** [18, 35] → "18|35" (cualquiera de ellos), solo con lo que tenga buena forma. */
const alguno = (l: unknown, forma: RegExp) => (Array.isArray(l) ? l : []).map(String).filter((x) => forma.test(x)).slice(0, 12).join("|");

/** Recomendaciones de TMDB (y parecidas) de varios títulos: cada una con "por" = de cuál sale. */
async function recomendar(c: Obj): Promise<Obj> {
  await conGeneros();
  const ids = [...new Set((Array.isArray(c.ids) ? c.ids : []).map(String))].slice(0, 6);
  const pagina = String(Math.min(50, Math.max(1, Number(c.pagina) || 1)));
  const vistos = new Set<string>();
  const listas = await enLotes(ids, 6, async (id) => {
    const { tipo, tmdbId } = partirId(id);
    const peli = tipo === "pelicula";
    const ruta = `/${peli ? "movie" : "tv"}/${tmdbId}`;
    const pedir = (que: string) => tmdb(`${ruta}/${que}`, { language: "es-ES", page: pagina }).catch(() => ({ results: [] } as Obj));
    const [r, parecidas] = await Promise.all([pedir("recommendations"), pedir("similar")]);
    // Las parecidas son menos finas: solo con bastantes votos.
    const l = [...(r.results ?? []), ...(parecidas.results ?? []).filter((x: Obj) => (x.vote_count ?? 0) >= 300)];
    return l.filter((x: Obj) => x.poster_path && (x.vote_count ?? 0) >= 50).map((x: Obj) => ({ ...basico(x, peli), por: id }));
  });
  // Intercaladas: una de cada.
  const resultados: Obj[] = [];
  for (let i = 0; i < 40; i++) {
    for (const l of listas) if (l[i] && !vistos.has(l[i].id)) { vistos.add(l[i].id); resultados.push(l[i]); }
  }
  return { resultados };
}

function basico(x: Obj, peli: boolean): Obj {
  return {
    id: `${peli ? "p" : "s"}${x.id}`,
    tipo: peli ? "pelicula" : "serie",
    tmdb_id: x.id,
    titulo: limpio(peli ? x.title : x.name) ?? limpio(peli ? x.original_title : x.original_name) ?? "Sin título",
    titulo_original: limpio(peli ? x.original_title : x.original_name),
    anio: anioDe(peli ? x.release_date : x.first_air_date),
    poster: x.poster_path ?? null,
    fondo: x.backdrop_path ?? null,
    duracion: null, temporadas: null, episodios: null, direccion: null,
    generos: (x.genre_ids ?? []).map((n: number) => nombresGenero.get(n)).filter(Boolean),
    idioma: x.original_language ?? null, paises: x.origin_country ?? [],
    sinopsis: breve(x.overview),
    parcial: true,
  };
}

async function descubrir(c: Obj): Promise<Obj> {
  await conGeneros();
  const peli = c.tipo !== "serie";
  const pagina = String(Math.min(500, Math.max(1, Number(c.pagina) || 1)));
  const p: Record<string, string> = {
    language: "es-ES", include_adult: "false", page: pagina,
    sort_by: c.orden === "mejores" ? "vote_average.desc" : "popularity.desc",
    "vote_count.gte": c.amplio ? "40" : c.orden === "mejores" ? (peli ? "2000" : "800") : "150",
  };
  const decada = Number(c.decada);
  if (decada >= 1900 && decada <= 2030) {
    const campo = peli ? "primary_release_date" : "first_air_date";
    p[`${campo}.gte`] = `${decada}-01-01`;
    p[`${campo}.lte`] = `${decada + 9}-12-31`;
  }
  const gs = Number(c.genero) > 0 ? String(Number(c.genero)) : alguno(c.generos, /^\d{1,6}$/);
  if (gs) p.with_genres = gs;
  const idiomas = alguno(c.idiomas, /^[a-z]{2}$/);
  if (idiomas) p.with_original_language = idiomas;
  const paises = alguno(c.paises, /^[A-Z]{2}$/);
  if (paises) p.with_origin_country = paises;
  // Series: sin los programas de entrevistas, noticias ni realities.
  if (!peli) p.without_genres = "10763,10767,10764";
  const r = await tmdb(peli ? "/discover/movie" : "/discover/tv", p);
  return { resultados: (r.results ?? []).filter((x: Obj) => x.poster_path).map((x: Obj) => basico(x, peli)), paginas: Math.min(500, r.total_pages ?? 1) };
}

// -----------------------------------------------------------------------------
// Filas de "Descubrir" (Cartelera), con caché de unas horas en cp_cache
// -----------------------------------------------------------------------------
const CACHE_FILAS = 6 * 3600000;
const hoyIso = (dias = 0) => new Date(Date.now() + dias * 86400000).toISOString().slice(0, 10);

async function pedirFila(c: Obj): Promise<Obj> {
  await conGeneros();
  const page = String(Math.min(20, Math.max(1, Number(c.pagina) || 1)));
  const es = { language: "es-ES", page, include_adult: "false" };
  const lista = (r: Obj, peli: (x: Obj) => boolean, con: (x: Obj) => boolean = () => true) => ({
    resultados: (r.results ?? []).filter((x: Obj) => x.poster_path && !x.adult && con(x))
      .map((x: Obj) => ({ ...basico(x, peli(x)), fecha: x.release_date || x.first_air_date || null })),
    paginas: Math.min(20, r.total_pages ?? 1),
  });
  switch (c.fila) {
    case "tendencias":
      return lista(await tmdb("/trending/all/week", es), (x) => x.media_type === "movie", (x) => x.media_type === "movie" || x.media_type === "tv");
    case "cines":
      return lista(await tmdb("/movie/now_playing", { ...es, region: "ES" }), () => true);
    case "series":
      return lista(await tmdb("/discover/tv", { ...es, sort_by: "popularity.desc", "air_date.gte": hoyIso(-60), "air_date.lte": hoyIso(14), "vote_count.gte": "30", without_genres: "10763,10767,10764,10766" }), () => false);
    case "estrenos":
      // Con la fecha de España (o la primera que haya); lo ya estrenado, fuera.
      return lista(await tmdb("/discover/movie", { ...es, region: "ES", sort_by: "popularity.desc", "release_date.gte": hoyIso(1), "release_date.lte": hoyIso(180), with_release_type: "2|3" }), () => true, (x) => (x.release_date ?? "") > hoyIso());
    case "mejores":
      return lista(await tmdb("/discover/movie", { ...es, sort_by: "vote_average.desc", "vote_count.gte": "8000" }), () => true); // clásicas de verdad: con muchos votos
    case "porque": {
      const r = await recomendar({ ids: [c.id], pagina: c.pagina });
      return { ...r, paginas: r.resultados.length ? 5 : 1 };
    }
    case "genero":
      return await descubrir({ tipo: c.tipo, genero: c.genero, pagina: page });
    default:
      throw new ErrorPublico("Fila desconocida");
  }
}

async function fila(c: Obj): Promise<Obj> {
  if (c.fila === "porque") partirId(c.id); // valida
  const clave = ["v2", c.fila, c.fila === "porque" ? c.id : "", c.fila === "genero" ? `${c.tipo === "serie" ? "s" : "p"}${Number(c.genero) || 0}` : "", Math.min(20, Math.max(1, Number(c.pagina) || 1))].join(":").slice(0, 60);
  const { data } = await sb.from("cp_cache").select("datos, hasta").eq("clave", clave).maybeSingle();
  if (data && new Date(data.hasta).getTime() > Date.now()) return data.datos;
  let r: Obj;
  try {
    r = await pedirFila(c);
  } catch (e) {
    if (data) return data.datos; // TMDB falla: lo de antes
    throw e;
  }
  if (r.resultados.length) {
    const { error } = await sb.from("cp_cache").upsert({ clave, datos: r, hasta: new Date(Date.now() + CACHE_FILAS).toISOString() }, { onConflict: "clave" });
    if (error) console.error("Caché de filas:", error.message);
    // De vez en cuando, fuera lo caducado hace más de un día.
    if (Math.random() < 0.05) await sb.from("cp_cache").delete().lt("hasta", new Date(Date.now() - 86400000).toISOString());
  }
  return r;
}

async function listaGeneros(): Promise<Obj> {
  const [p, s] = await Promise.all([tmdb("/genre/movie/list", { language: "es-ES" }), tmdb("/genre/tv/list", { language: "es-ES" })]);
  const fuera = new Set([10763, 10767, 10764, 10766]);
  const map = (l: Obj[]) => l.filter((g) => !fuera.has(g.id)).map((g) => ({ id: g.id, nombre: GENEROS[g.name] ?? g.name }));
  return { pelicula: map(p.genres ?? []), serie: map(s.genres ?? []) };
}

// -----------------------------------------------------------------------------
// Importar (Letterboxd, IMDb): emparejar con TMDB y guardar los medios de golpe
// -----------------------------------------------------------------------------
const normal = (t: string) => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

async function emparejarUna(f: Obj): Promise<Obj | null> {
  const imdb = String(f.imdb ?? "").match(/^tt\d{5,10}$/)?.[0];
  if (imdb) {
    const r = await tmdb(`/find/${imdb}`, { external_source: "imdb_id", language: "es-ES" });
    const m = r.movie_results?.[0];
    if (m) return basico(m, true);
    const t = r.tv_results?.[0];
    if (t) return basico(t, false);
  }
  const titulo = String(f.titulo ?? "").trim().slice(0, 120);
  if (!titulo) return null;
  const anio = Number(f.anio) || null;
  const serie = f.tipo === "serie";
  const buscarEn = async (peli: boolean, conAnio: boolean) => {
    const p: Record<string, string> = { query: titulo, language: "es-ES", include_adult: "false" };
    if (conAnio && anio) p[peli ? "year" : "first_air_date_year"] = String(anio);
    const r = await tmdb(peli ? "/search/movie" : "/search/tv", p);
    return (r.results ?? []) as Obj[];
  };
  for (const peli of serie ? [false, true] : [true, false]) {
    let l = await buscarEn(peli, true);
    if (!l.length && anio) l = await buscarEn(peli, false);
    if (!l.length) continue;
    // El que coincide en título (español u original) y año; si no, el primero con el año más cercano.
    const n = normal(titulo);
    const fecha = (x: Obj) => anioDe(peli ? x.release_date : x.first_air_date);
    const exacto = l.find((x) => [x.title, x.original_title, x.name, x.original_name].filter(Boolean).some((t: string) => normal(t) === n) && (!anio || Math.abs((fecha(x) ?? 0) - anio) <= 1));
    const elegido = exacto ?? (anio ? l.find((x) => Math.abs((fecha(x) ?? 0) - anio) <= 1) : l[0]);
    if (elegido) return basico(elegido, peli);
  }
  return null;
}

async function enLotes<T, R>(lista: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const salida: R[] = new Array(lista.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, lista.length) }, async () => {
    while (i < lista.length) { const k = i++; salida[k] = await fn(lista[k]); }
  }));
  return salida;
}

async function emparejar(filas: unknown): Promise<Obj> {
  const lista = Array.isArray(filas) ? filas.slice(0, 60) : [];
  const resultados = await enLotes(lista as Obj[], 8, (f) => emparejarUna(f).catch(() => null));
  return { resultados };
}

async function guardarMedios(ids: unknown): Promise<Obj> {
  const lista = [...new Set((Array.isArray(ids) ? ids : []).map(String))].slice(0, 60);
  const filas = await enLotes(lista, 8, (id) => { const { tipo, tmdbId } = partirId(id); return fichaTmdb(tipo, tmdbId).catch(() => null); });
  const buenas = filas.filter(Boolean) as Obj[];
  if (buenas.length) {
    const { error } = await sb.from("medios").upsert(buenas, { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  return { guardados: buenas.map((m) => m.id), medios: buenas };
}

// -----------------------------------------------------------------------------
// Sagas: la colección oficial de TMDB (belongs_to_collection), en orden de estreno
// -----------------------------------------------------------------------------
async function saga(id: unknown): Promise<Obj> {
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) throw new ErrorPublico("id de saga no válido");
  const c = await tmdb(`/collection/${n}`, { language: "es-ES" });
  const partes = (c.parts ?? [])
    .filter((x: Obj) => x.media_type !== "tv")
    .map((x: Obj) => ({ id: `p${x.id}`, titulo: limpio(x.title) ?? limpio(x.original_title) ?? "Sin título", anio: anioDe(x.release_date), fecha: x.release_date || null, poster: x.poster_path ?? null }))
    .sort((a: Obj, b: Obj) => (a.fecha ? 0 : 1) - (b.fecha ? 0 : 1) || String(a.fecha).localeCompare(String(b.fecha)));
  const fila = { id: n, nombre: nombreSaga(c.name) ?? "Saga", poster: c.poster_path ?? null, fondo: c.backdrop_path ?? null, partes, actualizado_en: new Date().toISOString() };
  const { error } = await sb.from("cp_sagas").upsert(fila, { onConflict: "id" });
  if (error) console.error("Guardando saga:", error.message);
  return { saga: fila };
}

// -----------------------------------------------------------------------------
// "Soy ese": personajes de una saga (c1575), una serie (s1396) o una película suelta (p603)
// -----------------------------------------------------------------------------
const MAX_PERSONAJES = 60;
const CON_FOTOGRAMA = 30; // a los principales se les busca ya el fotograma; a los demás, al elegirlos

/** Su foto automática ya es la suya (AniList o Fandom), no la del actor. */
const delPersonaje = (p?: Obj | null) => p?.foto_tipo === "fandom" || p?.foto_tipo === "anilist";

/** Guarda los personajes de un grupo: los ya conocidos (mismo alias) se actualizan, no se repiten. */
async function guardarPersonajes(grupo: string, ambito: string, nombre: string, lista: Obj[]) {
  const { error: e1 } = await sb.from("se_grupos").upsert({ id: grupo, ambito, nombre, personajes_en: new Date().toISOString() }, { onConflict: "id" });
  if (e1) throw new Error(e1.message);
  const { data: hay, error: e2 } = await sb.from("se_personajes").select("*").eq("grupo", grupo);
  if (e2) throw new Error(e2.message);
  const usados = new Set<string>();
  // Creado a mano por el admin (no viene de la fuente): no se toca.
  const aMano = (x: Obj) => x.manual && !x.persona_id && !(x.alias ?? []).some((a: string) => a.startsWith("igdb:"));
  const ordenes = new Map<string, number>();
  const filas = lista.flatMap((p) => {
    const iguales = (hay ?? []).filter((x: Obj) => (x.alias ?? []).some((a: string) => p.alias.includes(a)));
    const ya = iguales.find((x: Obj) => !usados.has(x.id));
    if (ya && aMano(ya)) ordenes.set(ya.id, p.orden); // solo su sitio en la lista
    if (iguales.length && (!ya || aMano(ya))) return []; // ya está (dos que el admin fusionó) o es suyo
    if (ya) usados.add(ya.id);
    // Un fotograma o la foto del personaje, ya encontrados, no se cambian por la foto del actor.
    const foto: Obj = delPersonaje(ya) ? { foto_auto: ya.foto_auto, foto_tipo: ya.foto_tipo, foto_mirada: true } : (ya?.foto_tipo === "fotograma" || ya?.encuadre) && (!p.persona_id || ya.persona_id === p.persona_id) ? { foto_auto: ya.foto_auto, foto_tipo: ya.foto_tipo, foto_mirada: true } : {};
    return [{
      id: ya?.id ?? crypto.randomUUID(), grupo, nombre: ya?.manual ? ya.nombre : p.nombre, alias: [...new Set([...(ya?.alias ?? []), ...p.alias])],
      actor: p.actor ?? null, persona_id: p.persona_id ?? null, obras: p.obras ?? [], orden: p.orden,
      foto_auto: p.foto_auto ?? null, foto_tipo: p.foto_tipo ?? null, foto_mirada: p.foto_mirada ?? false, manual: ya?.manual ?? false, ...foto,
      encuadre: ya && (ya.foto || ya.foto_auto === (foto.foto_auto ?? p.foto_auto ?? null)) ? ya.encuadre : null, // de otra foto ya no vale
    }];
  });
  for (let i = 0; i < filas.length; i += 100) {
    const { error } = await sb.from("se_personajes").upsert(filas.slice(i, i + 100), { onConflict: "id" });
    if (error) throw new Error(error.message);
  }
  for (const [id, orden] of ordenes) await sb.from("se_personajes").update({ orden }).eq("id", id);
  // Los que ya no salen y nadie ha elegido (ni creó el admin), fuera.
  const van = new Set(filas.map((f) => f.id));
  const sobran = (hay ?? []).filter((x: Obj) => !van.has(x.id) && !x.manual && !x.foto && !x.oculto).map((x: Obj) => x.id);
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

/** Los nombres de un papel: sin "(voice)", y cada parte de "Tony Stark / Iron Man". */
const nombrePapel = (t?: string | null) => (limpio(t) ?? "").replace(/\s*\((voice|uncredited|voz|archive footage|singing voice)[^)]*\)/gi, "").replace(/\s+/g, " ").trim();
const aliasDe = (t: string) => t.split("/").map((x) => normal(x.replace(/['"“”].*?['"“”]/g, " "))).filter((x) => x.length >= 2);
const palabras = (a: string[]) => new Set(a.flatMap((x) => x.split(" ")).filter((x) => x.length >= 4));

async function personajes(id: unknown): Promise<Obj> {
  const m = /^([csp])(\d{1,9})$/.exec(String(id ?? ""));
  if (!m) throw new ErrorPublico("grupo no válido");
  const n = Number(m[2]);
  // deno-lint-ignore no-explicit-any
  const papeles: any[] = []; // { persona, actor, foto, papel, obra, peso }
  let nombre = "";
  const sumar = (c: Obj, papel: string, obra: string, orden: number, extra = 1) => {
    const p = nombrePapel(papel);
    if (!p || /additional voices/i.test(p) || /^(self|himself|herself|narrator)\b/i.test(p) || /uncredited/i.test(papel)) return;
    papeles.push({ persona: c.id, actor: c.name, foto: c.profile_path ?? null, papel: p.slice(0, 80), obra, orden, peso: extra / (1 + orden / 4) });
  };
  if (m[1] === "s") {
    const d = await tmdb(`/tv/${n}`, { language: "es-ES", append_to_response: "aggregate_credits" });
    nombre = limpio(d.name) ?? "Serie";
    for (const c of (d.aggregate_credits?.cast ?? []).slice(0, 120)) {
      for (const r of (c.roles ?? []).slice(0, 1)) sumar(c, r.character, `s${n}`, c.order ?? 99, 1 + Math.log(1 + (r.episode_count ?? 0)));
    }
  } else {
    let ids = [n];
    if (m[1] === "c") {
      const c = await tmdb(`/collection/${n}`, { language: "es-ES" });
      nombre = nombreSaga(c.name) ?? "Saga";
      ids = (c.parts ?? []).filter((x: Obj) => x.media_type !== "tv").map((x: Obj) => x.id);
    }
    await enLotes(ids.slice(0, 40), 6, async (pid: number) => {
      const d = await tmdb(`/movie/${pid}`, { language: "es-ES", append_to_response: "credits" });
      if (!nombre) nombre = limpio(d.title) ?? "Película";
      for (const c of (d.credits?.cast ?? []).slice(0, 60)) sumar(c, c.character, `p${pid}`, c.order ?? 99);
    });
  }
  // Juntar el mismo personaje: mismo nombre, o el mismo actor con un nombre parecido.
  // deno-lint-ignore no-explicit-any
  const grupos: any[] = [];
  for (const x of papeles.sort((a, b) => b.peso - a.peso)) {
    const alias = aliasDe(x.papel);
    if (!alias.length) continue;
    const conNombre = grupos.filter((y) => y.alias.some((a: string) => alias.includes(a)));
    // Antes, el mismo actor; y con otro actor, solo si no coinciden en la misma obra (varias "Barbie" en
    // Barbie son personajes distintos; dos Dumbledore en películas distintas, el mismo).
    const g = conNombre.find((y) => y.personas.has(x.persona))
      ?? grupos.find((y) => y.personas.has(x.persona) && [...palabras(y.alias)].some((w) => palabras(alias).has(w)))
      ?? conNombre.find((y) => !y.obras.has(x.obra));
    if (g) {
      for (const a of alias) if (!g.alias.includes(a)) g.alias.push(a);
      g.peso += x.peso; g.obras.add(x.obra); g.veces.set(x.papel, (g.veces.get(x.papel) ?? 0) + 1);
      g.personas.set(x.persona, { ...x, veces: (g.personas.get(x.persona)?.veces ?? 0) + 1 });
    } else if (conNombre.length) {
      // Nombre repetido: el primero del reparto se lo queda; este, con el de su actor.
      // Solo si es alguien importante: de los figurantes que se repiten ("Dancer"), uno basta.
      if (conNombre[0].orden > 12) continue;
      const papel = `${x.papel} (${x.actor})`.slice(0, 80);
      grupos.push({ alias: [normal(papel)], peso: x.peso, orden: x.orden, obras: new Set([x.obra]), veces: new Map([[papel, 1]]), personas: new Map([[x.persona, { ...x, veces: 1 }]]) });
    } else grupos.push({ alias, orden: x.orden, peso: x.peso, obras: new Set([x.obra]), veces: new Map([[x.papel, 1]]), personas: new Map([[x.persona, { ...x, veces: 1 }]]) });
  }
  // Fuera los papeles genéricos ("Reporter", "Opponent"): una palabra común o muchos actores.
  const generico = /^(reporter|opponent|challenger|fight commentator|commentator|announcer|ring announcer|referee|policeman|police officer|officer|cop|nurse|doctor|waiter|waitress|bartender|guard|soldier|student|teacher|man|woman|boy|girl|driver|party guest|dancer|fan|thug|boxer|fighter|extra|crowd|customer|death eater|detective|judge|secretary|photographer|journalist|newscaster|news anchor|priest|receptionist|singer|agent|security guard)( ?#? ?\d+)?$/;
  for (let i = grupos.length - 1; i >= 0; i--) if (grupos[i].alias.every((a: string) => generico.test(a)) || (grupos[i].personas.size >= 5 && grupos[i].orden > 12)) grupos.splice(i, 1);
  grupos.sort((a, b) => b.peso - a.peso);
  const lista: Obj[] = grupos.slice(0, MAX_PERSONAJES).map((g, i) => {
    // deno-lint-ignore no-explicit-any
    const p: any = [...g.personas.values()].sort((a: any, b: any) => b.veces - a.veces || b.peso - a.peso)[0];
    const papel = [...g.veces.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    return { nombre: papel, alias: g.alias, actor: p.actor, persona_id: p.persona, obras: [...g.obras], orden: i, foto_auto: p.foto ? `tmdb:${p.foto}` : null, foto_tipo: p.foto ? "actor" : null, foto_mirada: false };
  });
  // Un cartel en el que también están etiquetados otros no enseña a este personaje: mejor uno suyo.
  const cand = new Map<Obj, Obj[]>();
  const usos = new Map<string, number>();
  await enLotes(lista.slice(0, CON_FOTOGRAMA), 8, async (p: Obj) => {
    try {
      const l = await etiquetadas(p.persona_id, p.obras);
      cand.set(p, l);
      for (const x of l) usos.set(x.ruta, (usos.get(x.ruta) ?? 0) + 1);
    } catch (e) { console.error("Fotograma", p.nombre, (e as Error).message); }
  });
  for (const [p, l] of cand) {
    p.foto_mirada = true;
    const f = l.filter((x) => usos.get(x.ruta) === 1)[0];
    if (f) Object.assign(p, { foto_auto: `tmdb:${f.ruta}`, foto_tipo: "fotograma" });
  }
  const guardados = await guardarPersonajes(String(id), "cp", nombre, lista);
  // Las fotos de los personajes, ya (si tarda, sigue por detrás; y si falla, la tarea cp-fotos).
  const buscando = fotosDeGrupo(String(id)).catch((e) => { console.error("Fotos", id, (e as Error).message); return 0; });
  // deno-lint-ignore no-explicit-any
  (globalThis as any).EdgeRuntime?.waitUntil?.(buscando);
  await Promise.race([buscando, new Promise((ok) => setTimeout(ok, 15000))]);
  return { guardados };
}

/** Los títulos (inglés y original), si es anime y los estudios de las obras de un grupo. */
async function obraDe(grupo: string): Promise<fotos.Obra> {
  const n = Number(grupo.slice(1));
  let partes: Obj[];
  let nombre: string | null = null;
  if (grupo[0] === "c") {
    const c = await tmdb(`/collection/${n}`, { language: "en-US" });
    nombre = nombreSaga(c.name);
    partes = (c.parts ?? []).filter((x: Obj) => x.media_type !== "tv").sort((a: Obj, b: Obj) => String(a.release_date || "9").localeCompare(String(b.release_date || "9")));
  } else partes = [await tmdb(`/${grupo[0] === "s" ? "tv" : "movie"}/${n}`, { language: "en-US" })];
  const una = grupo[0] === "c" && partes[0] ? await tmdb(`/movie/${partes[0].id}`, { language: "en-US" }) : partes[0];
  const deGenero = (x: Obj) => (x.genre_ids ?? (x.genres ?? []).map((g: Obj) => g.id) ?? []).includes(16);
  const ingles = partes.map((x) => x.title ?? x.name);
  const original = partes.map((x) => x.original_title ?? x.original_name);
  return {
    titulos: [...new Set([ingles[0], nombre, original[0], ...ingles, ...original].filter(Boolean).map(String))],
    anime: partes.some((x) => x.original_language === "ja" && deGenero(x)),
    empresas: (una?.production_companies ?? []).map((x: Obj) => String(x.name)),
  };
}
/** Las wikis de Fandom de un grupo (se recuerdan 60 días). */
async function wikisDe(grupo: string, obra: fotos.Obra): Promise<string[]> {
  const { data: g } = await sb.from("se_grupos").select("wikis, wikis_en").eq("id", grupo).maybeSingle();
  if (g?.wikis?.length && Date.now() - new Date(g.wikis_en ?? 0).getTime() < 60 * 86400000) return g.wikis;
  const wikis = await fotos.wikisDe(obra);
  await sb.from("se_grupos").update({ wikis, wikis_en: new Date().toISOString() }).eq("id", grupo);
  return wikis;
}
/** Encuadre de partida: en las verticales, arriba (ahí suele estar la cara). Como en la función igdb. */
const encuadreDe = (w: number, h: number) => ({ x: 50, y: h > w * 1.15 ? 3 : h > w ? 10 : 25, zoom: h > w * 2.2 ? 1.5 : 1 });

/** La foto del personaje de los que aún no se han mirado. Nunca toca una elegida o encuadrada a mano. Sin avisos. */
async function fotosDeGrupo(grupo: string): Promise<number> {
  const { data, error } = await sb.from("se_personajes").select("id, nombre, actor, foto_tipo").eq("grupo", grupo)
    .is("foto", null).is("encuadre", null).is("wiki_mirado", null).order("orden").limit(120);
  if (error) throw new Error(error.message);
  const lista = (data ?? []).filter((p: Obj) => !delPersonaje(p));
  if (!lista.length) return 0;
  const obra = await obraDe(grupo);
  const m = await fotos.buscarFotos(lista, obra, () => wikisDe(grupo, obra));
  await enLotes(lista, 15, async (p: Obj) => {
    const f = m.get(p.id);
    const { error: e } = await sb.from("se_personajes").update({
      wiki_mirado: new Date().toISOString(),
      ...(f ? { foto_auto: `${f.tipo}:${f.url}`, foto_tipo: f.tipo, foto_mirada: true, encuadre: encuadreDe(f.w, f.h), ...(f.wiki ? { wiki: f.wiki } : {}) } : {}),
    }).eq("id", p.id).is("foto", null).is("encuadre", null);
    if (e) throw new Error(e.message);
  });
  return m.size;
}
/** Tarea cp-fotos (o un grupo concreto). */
async function seFotos(grupo?: unknown): Promise<Obj> {
  if (grupo) {
    if (!/^[csp]\d{1,9}$/.test(String(grupo))) throw new ErrorPublico("grupo no válido");
    return { fotos: await fotosDeGrupo(String(grupo)) };
  }
  const { data } = await sb.from("se_personajes").select("grupo, se_grupos!inner(ambito)").eq("se_grupos.ambito", "cp")
    .is("foto", null).is("encuadre", null).is("wiki_mirado", null).limit(1000);
  const ids = [...new Set((data ?? []).map((x: Obj) => String(x.grupo)))];
  const t0 = Date.now();
  const hecho: Obj[] = [];
  for (const id of ids) {
    if (Date.now() - t0 > 60000) break;
    try { hecho.push({ id, fotos: await fotosDeGrupo(id) }); } catch (e) { hecho.push({ id, error: (e as Error).message }); }
  }
  return { hecho, quedan: ids.length - hecho.length };
}
/** Las imágenes de ESE personaje: la de AniList (anime) y las de su página de la wiki. */
async function imagenesPropias(p: Obj): Promise<{ anilist: string[]; wiki: string[] }> {
  const deAuto = String(p.foto_auto ?? "").startsWith("anilist:") ? [p.foto_auto.slice(8)] : [];
  const obra = await obraDe(p.grupo);
  const [anilist, wiki] = await Promise.all([
    (async () => {
      if (deAuto.length || !obra.anime) return deAuto;
      const x = fotos.enAnilist(await fotos.personajesAnilist(obra), p);
      return x ? [x.url] : [];
    })().catch(() => deAuto),
    (async () => {
      let pag: fandom.Pagina | null = null;
      if (p.wiki?.host) pag = (await fandom.paginas(p.wiki.host, [p.wiki.titulo])).get(p.wiki.titulo) ?? null;
      if (!pag) {
        pag = (await fotos.enFandom(await wikisDe(p.grupo, obra), [p], obra)).get(p.id) ?? null;
        if (pag) await sb.from("se_personajes").update({ wiki: { host: pag.host, titulo: pag.titulo } }).eq("id", p.id);
      }
      return pag ? await fandom.imagenesDe(pag) : [];
    })().catch((e) => { console.error("Imágenes wiki", (e as Error).message); return [] as string[]; }),
  ]);
  return { anilist, wiki };
}

/** Un fotograma etiquetado de ese actor en alguna de esas obras (si lo hay). */
async function etiquetadas(persona: number, obras: string[]): Promise<Obj[]> {
  const set = new Set(obras);
  const r = await tmdb(`/person/${persona}/tagged_images`, { page: "1" });
  const salida: Obj[] = [];
  for (const x of r.results ?? []) {
    const md = x.media ?? {};
    const clave = x.media_type === "movie" ? `p${md.id}` : x.media_type === "tv" ? `s${md.id}` : `s${md.show_id ?? ""}`;
    if (set.has(clave) && x.file_path) salida.push({ ruta: x.file_path, ancho: x.width, alto: x.height, votos: x.vote_average ?? 0, cartel: x.image_type === "poster" });
  }
  return salida.sort((a, b) => Number(a.cartel) - Number(b.cartel) || b.votos - a.votos); // antes los fotogramas que los carteles
}
async function fotograma(p: Obj): Promise<Obj> {
  if (!p.persona_id) return { foto_mirada: true };
  const [f] = await etiquetadas(p.persona_id, p.obras ?? []);
  return f ? { foto_auto: `tmdb:${f.ruta}`, foto_tipo: "fotograma", foto_mirada: true } : { foto_mirada: true };
}
/** Para elegir la foto: primero las del personaje (AniList y su wiki); después, lo etiquetado del actor, lo de las obras y las fotos del actor. */
async function imagenesPersonaje(id: unknown): Promise<Obj> {
  const { data: p } = await sb.from("se_personajes").select("*").eq("id", String(id ?? "")).maybeSingle();
  if (!p) throw new ErrorPublico("No existe", 404);
  const bien = <T>(x: Promise<T>) => x.catch(() => null);
  // Uno creado a mano no tiene obras: las de su grupo.
  let obras: string[] = p.obras ?? [];
  if (!obras.length && /^[sp]/.test(p.grupo)) obras = [p.grupo];
  if (!obras.length && p.grupo[0] === "c") obras = (await tmdb(`/collection/${p.grupo.slice(1)}`)).parts?.map((x: Obj) => `p${x.id}`) ?? [];
  const [propias, etq, perfiles, ...deObras] = await Promise.all([
    bien(imagenesPropias(p)),
    p.persona_id ? bien(etiquetadas(p.persona_id, obras)) : null,
    p.persona_id ? bien(tmdb(`/person/${p.persona_id}/images`)) : null,
    ...obras.slice(0, 10).map(async (o) => {
      const serie = o[0] === "s";
      const tope = Math.max(9, Math.ceil(90 / Math.min(10, obras.length)));
      const [im, t1] = await Promise.all([bien(tmdb(`/${serie ? "tv" : "movie"}/${o.slice(1)}/images`)), serie ? bien(tmdb(`/tv/${o.slice(1)}/season/1`)) : null]);
      return [...(im?.backdrops ?? []).slice(0, tope).map((x: Obj) => x.file_path), ...(t1?.episodes ?? []).map((x: Obj) => x.still_path)];
    }),
  ]);
  const unicos = (l: (string | null | undefined)[]) => [...new Set(l.filter(Boolean))].slice(0, 90);
  return { anilist: propias?.anilist ?? [], wiki: propias?.wiki ?? [], etiquetadas: unicos((etq ?? []).map((x: Obj) => x.ruta)), obra: unicos(deObras.flat()), actor: unicos((perfiles?.profiles ?? []).map((x: Obj) => x.file_path)) };
}
/** Al elegir un personaje que aún no se ha mirado. */
async function fotoPersonaje(id: unknown): Promise<Obj> {
  const { data: p } = await sb.from("se_personajes").select("*").eq("id", String(id ?? "")).maybeSingle();
  if (!p) throw new ErrorPublico("No existe", 404);
  if (p.foto_mirada || delPersonaje(p)) return { ok: true };
  const { error } = await sb.from("se_personajes").update(await fotograma(p)).eq("id", p.id);
  if (error) throw new Error(error.message);
  return { ok: true };
}

async function ficha(id: unknown): Promise<Obj> {
  const { tipo, tmdbId } = partirId(id);
  const fila = await fichaTmdb(tipo, tmdbId);
  await guardar(fila);
  return { medio: fila };
}

// -----------------------------------------------------------------------------
// Catálogo para "Quizá buscas" (cp_titulos): lo popular de hoy y un trozo de lo más votado (en
// 30 días se repasa entero: 6000 películas y 3000 series).
// -----------------------------------------------------------------------------
const paraBuscar = (t?: string | null) => normal(t ?? "").replace(/^(el|la|los|las|un|una|the|a|an) (?=.)/, "");

async function catalogo(c: Obj): Promise<Obj> {
  const dia = Math.min(30, Math.max(1, Number(c.dia) || new Date().getUTCDate()));
  const paginas = (desde: number, n: number) => Array.from({ length: n }, (_, i) => desde + i);
  const pedidos = [
    ...paginas((dia - 1) * 10 + 1, 10).map((p) => ({ peli: true, orden: "vote_count.desc", p })),
    ...paginas((dia - 1) * 5 + 1, 5).map((p) => ({ peli: false, orden: "vote_count.desc", p })),
    ...paginas(1, 10).flatMap((p) => [{ peli: true, orden: "popularity.desc", p }, { peli: false, orden: "popularity.desc", p }]),
  ];
  const filas = new Map<string, Obj>();
  let fallos = 0;
  await enLotes(pedidos, 8, async ({ peli, orden, p }) => {
    try {
      const r = await tmdb(peli ? "/discover/movie" : "/discover/tv", {
        language: "es-ES", include_adult: "false", page: String(p), sort_by: orden, "vote_count.gte": "20",
        ...(peli ? {} : { without_genres: "10763,10767" }),
      });
      for (const x of r.results ?? []) {
        const m = basico(x, peli);
        if (!m.poster || !paraBuscar(m.titulo) && !paraBuscar(m.titulo_original)) continue;
        filas.set(m.id, {
          id: m.id, tipo: m.tipo, titulo: m.titulo, titulo_original: m.titulo_original, anio: m.anio, poster: m.poster,
          busca: paraBuscar(m.titulo).slice(0, 120), busca_original: paraBuscar(m.titulo_original).slice(0, 120),
          votos: x.vote_count ?? 0, popularidad: x.popularity ?? 0, actualizado_en: new Date().toISOString(),
        });
      }
    } catch (e) {
      fallos++;
      console.error("Catálogo", orden, p, (e as Error).message);
    }
  });
  const { error } = await sb.from("cp_titulos").upsert([...filas.values()], { onConflict: "id" });
  if (error) throw new Error(error.message);
  return { guardados: filas.size, fallos };
}

/** Series de las listas de alguien con CP: si tienen temporada nueva, se avisa. */
async function estrenos(): Promise<Obj> {
  const { data: vals, error } = await sb.from("cp_valoraciones").select("medio_id").in("estado", ["viendo", "vista", "quiero"]).like("medio_id", "s%");
  if (error) throw new Error(error.message);
  const ids = [...new Set((vals ?? []).map((v: Obj) => v.medio_id))];
  if (!ids.length) return { revisadas: 0, avisos: 0 };
  const { data: medios } = await sb.from("medios").select("id, temporadas").in("id", ids);
  let avisos = 0;
  let revisadas = 0;
  for (const m of medios ?? []) {
    try {
      const { tmdbId } = partirId(m.id);
      const fila = await fichaTmdb("serie", tmdbId);
      revisadas++;
      await guardar(fila);
      if (m.temporadas && fila.temporadas && fila.temporadas > m.temporadas) {
        const { data: n } = await sb.rpc("cp_estreno", { p_medio: m.id, p_temporada: fila.temporadas });
        avisos += Number(n ?? 0);
      }
    } catch (e) {
      console.error("Estrenos", m.id, (e as Error).message);
    }
  }
  return { revisadas, avisos };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Usa POST" }, 405);
  try {
    let cuerpo: Obj;
    try {
      cuerpo = await req.json();
    } catch {
      throw new ErrorPublico("El cuerpo debe ser JSON");
    }
    switch (cuerpo.accion) {
      case "buscar":
        return json(await buscar(String(cuerpo.texto ?? ""), Number(cuerpo.pagina) || 1));
      case "ficha":
        return json(await ficha(cuerpo.id));
      case "estrenos":
        return json(await estrenos());
      case "descubrir":
        return json(await descubrir(cuerpo));
      case "fila":
        return json(await fila(cuerpo));
      case "recomendar":
        return json(await recomendar(cuerpo));
      case "catalogo":
        return json(await catalogo(cuerpo));
      case "generos":
        return json(await listaGeneros());
      case "emparejar":
        return json(await emparejar(cuerpo.filas));
      case "saga":
        return json(await saga(cuerpo.id));
      case "personajes":
        return json(await personajes(cuerpo.grupo));
      case "imagenes_personaje":
        return json(await imagenesPersonaje(cuerpo.id));
      case "foto_personaje":
        return json(await fotoPersonaje(cuerpo.id));
      case "se_fotos":
        return json(await seFotos(cuerpo.grupo));
      case "guardar_medios":
        return json(await guardarMedios(cuerpo.ids));
      default:
        throw new ErrorPublico("Acción desconocida");
    }
  } catch (e) {
    if (e instanceof ErrorPublico) return json({ error: e.message }, e.estado);
    console.error(e);
    return json({ error: "Error interno" }, 500);
  }
});
