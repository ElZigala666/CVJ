// =============================================================================
// CVJ · Edge Function "tmdb": proxy de la API de TMDB para CP (Críticas de Películas).
// Secreto necesario: TMDB_TOKEN (token de lectura v4, va como Bearer).
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta Supabase solo.
// Desplegar con "Verify JWT" DESACTIVADO (lo hace el workflow).
//
// Peticiones (POST, JSON):
//   { "accion": "buscar", "texto": "the bear" }
//       → { resultados: [medio…] } (solo películas y series; las primeras con duración o
//         temporadas). No se guardan en la caché.
//   { "accion": "ficha", "id": "p693134" }   (p = película, s = serie)
//       → { medio } y lo guarda en la tabla medios (la caché que lee la app).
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
    sinopsis: breve(d.overview) ?? breve(en?.overview),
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
    direccion: nombres((d.created_by ?? []).map((c: Obj) => c.name)),
    generos: generos(d),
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
async function buscar(texto: string): Promise<Obj> {
  const q = texto.trim().slice(0, 100);
  if (q.length < 2) return { resultados: [] };
  const r = await tmdb("/search/multi", { query: q, language: "es-ES", include_adult: "false", page: "1" });
  const base = (r.results ?? []).filter((x: Obj) => x.media_type === "movie" || x.media_type === "tv").slice(0, 16);
  // Las primeras, con su ficha (duración o temporadas y quién la dirige); el resto, lo básico.
  const conFicha = await Promise.all(base.map((x: Obj, i: number) => {
    const tipo = x.media_type === "movie" ? "pelicula" : "serie";
    if (i >= 8) return Promise.resolve(null);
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
  return { resultados };
}

async function ficha(id: unknown): Promise<Obj> {
  const { tipo, tmdbId } = partirId(id);
  const fila = await fichaTmdb(tipo, tmdbId);
  await guardar(fila);
  return { medio: fila };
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
        return json(await buscar(String(cuerpo.texto ?? "")));
      case "ficha":
        return json(await ficha(cuerpo.id));
      case "estrenos":
        return json(await estrenos());
      default:
        throw new ErrorPublico("Acción desconocida");
    }
  } catch (e) {
    if (e instanceof ErrorPublico) return json({ error: e.message }, e.estado);
    console.error(e);
    return json({ error: "Error interno" }, 500);
  }
});
