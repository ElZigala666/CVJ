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
//   { "accion": "generos" }   → { pelicula: [{id, nombre}], serie: [...] }
//   { "accion": "emparejar", "filas": [{ imdb?, titulo?, anio?, tipo? }] }   (importar; ≤ 60)
//       → { resultados: [medio | null] } en el mismo orden
//   { "accion": "guardar_medios", "ids": ["p603", ...] }   (≤ 60) → los guarda en medios
//   { "accion": "saga", "id": 1241 }   → { saga } (colección oficial de TMDB: sus películas en orden
//       de estreno; se guarda en cp_sagas)
//   { "accion": "estrenos" }   (tarea cp-estrenos, cada día)
//       → revisa las series de las listas y avisa de las temporadas nuevas (cp_estreno()).
// Todo en español (es-ES), con el título original y la sinopsis en inglés de respaldo.
// =============================================================================

import { createClient } from "npm:@supabase/supabase-js@2";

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

function filaPelicula(d: Obj, en?: Obj | null): Obj {
  const directores = (d.credits?.crew ?? []).filter((c: Obj) => c.job === "Director").map((c: Obj) => c.name);
  return {
    id: `p${d.id}`,
    tipo: "pelicula",
    tmdb_id: d.id,
    titulo: limpio(d.title) ?? limpio(d.original_title) ?? limpio(en?.title) ?? "Sin título",
    titulo_original: limpio(d.original_title),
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
  const d = await tmdb(ruta, { language: "es-ES", ...(tipo === "pelicula" ? { append_to_response: "credits" } : {}) });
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
  const r = await tmdb("/search/multi", { query: q, language: "es-ES", include_adult: "false", page: String(Math.min(500, Math.max(1, Math.trunc(pagina) || 1))) });
  const base = (r.results ?? []).filter((x: Obj) => x.media_type === "movie" || x.media_type === "tv");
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
