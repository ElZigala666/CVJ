// "Soy ese" en CP: la foto del PERSONAJE, no la del actor. Anime: AniList (API GraphQL gratuita, sin
// clave). Lo demás (y el anime que AniList no tenga): las wikis de Fandom, con las piezas de CVJ.
import * as fandom from "../igdb/fandom.ts";

// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
/** Lo que hay que saber de las obras de un grupo para buscar a sus personajes. */
export type Obra = { titulos: string[]; anime: boolean; empresas: string[] };
export type Foto = { tipo: "anilist" | "fandom"; url: string; w: number; h: number; wiki?: { host: string; titulo: string } };
type Wiki = { host: string; propia: boolean; estudio: boolean };

const { norm } = fandom;
const sinParen = (t: string) => t.replace(/\s*\([^)]*\)\s*$/, "").trim();

// -----------------------------------------------------------------------------
// AniList
// -----------------------------------------------------------------------------
const CONSULTA = `query($t:String,$p:Int){Page(perPage:10){media(search:$t,type:ANIME){id format startDate{year} title{romaji english native} synonyms
 characters(sort:[ROLE,RELEVANCE],page:$p,perPage:25){pageInfo{hasNextPage} edges{role voiceActors(language:JAPANESE){name{full alternative}} node{id name{full native alternative} image{large}}}}}}}`;
async function anilist(t: string, p: number): Promise<Obj[]> {
  try {
    const r = await fetch("https://graphql.anilist.co", { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ query: CONSULTA, variables: { t, p } }), signal: AbortSignal.timeout(12000) });
    if (!r.ok) throw new Error(String(r.status));
    return (await r.json())?.data?.Page?.media ?? [];
  } catch (e) { throw new Error(`AniList no responde: ${(e as Error).message}`); } // se vuelve a intentar a la hora
}
/** Japonés a letras latinas, igualado: "Joutarou Kuujou" = "Jotaro Kujo". */
const romaji = (t: string) => norm(t).replace(/ou/g, "o").replace(/([aeiou])\1/g, "$1").replace(/([aeiou])h(?=[^aeiou]|$)/g, "$1");
const partes = (t: string) => romaji(t).split(" ").filter((x) => x.length > 1).sort();
type DeAnime = { nombres: string[]; voces: string[]; url: string; pos: number };

export async function personajesAnilist(obra: Obra): Promise<DeAnime[]> {
  const titulos = [...new Set(obra.titulos.map((t) => t.trim()).filter(Boolean))].slice(0, 6);
  const claves = titulos.map(romaji).filter((x) => x.length > 2);
  const salida = new Map<number, DeAnime>();
  const es = (m: Obj) => {
    const suyos = [m.title?.romaji, m.title?.english, ...(m.synonyms ?? [])].filter(Boolean).map(romaji);
    // El mismo título, o una temporada u OVA suya ("Vinland Saga Season 2").
    return titulos.includes(m.title?.native) || suyos.some((x) => claves.some((c) => x === c || x.startsWith(`${c} `)));
  };
  let peticiones = 0;
  for (const t of titulos) {
    for (let p = 1; p <= 3 && peticiones < 8; p++) {
      peticiones++;
      const l = (await anilist(t, p)).filter(es);
      let mas = false;
      for (const m of l) {
        mas ||= !!m.characters?.pageInfo?.hasNextPage;
        for (const e of m.characters?.edges ?? []) {
          const url = e.node?.image?.large;
          if (!url || /default\.(jpg|png)/.test(url)) continue;
          const ya = salida.get(e.node.id);
          const voces = (e.voiceActors ?? []).flatMap((v: Obj) => [v.name?.full, ...(v.name?.alternative ?? [])]).filter(Boolean).map((v: string) => partes(v).join(" "));
          if (ya) ya.voces.push(...voces);
          else salida.set(e.node.id, { nombres: [e.node.name?.full, ...(e.node.name?.alternative ?? [])].filter(Boolean), voces, url, pos: salida.size });
        }
      }
      if (!mas) break;
    }
    if (salida.size && peticiones >= 4) break;
  }
  return [...salida.values()];
}
/** El de AniList que es ese personaje: por el nombre (en cualquier orden) o por su actor de voz. */
export function enAnilist(l: DeAnime[], p: Obj): DeAnime | null {
  const nombres = formas(p.nombre).map(partes).filter((x) => x.length);
  const voz = p.actor ? partes(p.actor).join(" ") : "";
  let mejor: DeAnime | null = null;
  let n = 0;
  for (const x of l) {
    const voces = !!voz && x.voces.includes(voz);
    let v = 0;
    for (const a of nombres) for (const b of x.nombres.map(partes)) {
      if (!b.length) continue;
      const comunes = a.filter((w) => b.includes(w)).length;
      if (a.join(" ") === b.join(" ")) v = Math.max(v, 3);
      else if (comunes && comunes === Math.min(a.length, b.length)) v = Math.max(v, voces ? 2 : 1.2);
      else if (comunes && voces) v = Math.max(v, 1.5);
    }
    if (voces && !v && l.filter((y) => y.voces.includes(voz)).length === 1) v = 1; // solo hace ese papel
    if (v && voces) v += 1;
    if (v > n) { n = v; mejor = x; }
  }
  return mejor;
}

// -----------------------------------------------------------------------------
// Fandom
// -----------------------------------------------------------------------------
/** "Tony Stark / Iron Man" → las dos; "Barbie (Issa Rae)" → Barbie; "Tony 'Duke' Evers" → Tony Evers, Duke Evers. */
export function formas(nombre: string): string[] {
  const salida = sinParen(nombre).split("/").map((x) => x.trim()).filter((x) => x.length >= 2).flatMap((x) => fandom.variantes(x));
  return [...new Set(salida.flatMap((x) => [x, x.replace(/["“”]/g, "").trim()]))].slice(0, 8);
}
/** Wikis de un estudio: valen si la página nombra la obra o al actor. */
const DE_ESTUDIO: [RegExp, string][] = [
  [/ghibli/i, "ghibli.fandom.com"], [/pixar/i, "pixar.fandom.com"], [/disney/i, "disney.fandom.com"], [/dreamworks/i, "dreamworks.fandom.com"],
  [/illumination/i, "illumination.fandom.com"], [/marvel studios/i, "marvelcinematicuniverse.fandom.com"], [/lucasfilm/i, "starwars.fandom.com"],
  [/(warner bros.* animation|cartoon network)/i, "warnerbros.fandom.com"], [/nickelodeon/i, "nickelodeon.fandom.com"],
];
export async function wikisDe(obra: Obra): Promise<string[]> {
  const propias = (await fandom.buscarWikis([], obra.titulos, [])).slice(0, 1);
  const estudio = DE_ESTUDIO.filter(([r]) => obra.empresas.some((e) => r.test(e))).map(([, h]) => h);
  const es = (await Promise.all(propias.slice(0, 1).map((h) => fandom.enEspanol(h)))).filter(Boolean) as string[];
  // Otra de la franquicia ("The Dark Knight" tiene la suya, y además está la de Batman).
  const otras: string[] = [];
  for (const t of obra.titulos.slice(0, 3)) otras.push(...await fandom.buscarWikis([], [t], []));
  return [...new Set([...propias, ...es, ...otras, ...estudio])].slice(0, 6);
}
/** La primera (y su edición en español) es la de la obra; en las demás, la página tiene que nombrar al actor (o, en la de un estudio, la obra). */
const aWikis = (l: string[]): Wiki[] => l.map((host) => {
  const estudio = DE_ESTUDIO.some(([, h]) => h === host);
  return { host, estudio, propia: !estudio && host.startsWith(l[0]) };
});
/** "Clemenza" = "Peter Clemenza"; "Connie Corleone Rizzi" = "Connie Corleone". Un nombre de pila solo no basta. */
function mismoNombre(a: string, b: string): boolean {
  const x = fandom.fuertes(a), y = fandom.fuertes(b);
  const [m, g] = x.length <= y.length ? [x, y] : [y, x];
  return m.every((w) => g.includes(w)) && (m.length >= 2 || (m[0]?.length >= 4 && g.at(-1) === m[0]));
}

/** La entrada de cada página (ficha y primer párrafo), para ver si nombra al actor o la obra. */
async function entradas(host: string, titulos: string[]): Promise<Map<string, string>> {
  const salida = new Map<string, string>();
  for (let i = 0; i < titulos.length; i += 40) {
    const d = await fandom.api(host, { action: "query", titles: titulos.slice(i, i + 40).join("|"), prop: "revisions", rvprop: "content", rvslots: "main", rvsection: "0" });
    for (const p of d?.query?.pages ?? []) salida.set(p.title, norm(String(p.revisions?.[0]?.slots?.main?.content ?? "")));
  }
  return salida;
}
async function porLotes<T>(l: T[], n: number, f: (x: T) => Promise<unknown>) {
  for (let i = 0; i < l.length; i += n) await Promise.all(l.slice(i, i + n).map(f));
}

/** La página de cada personaje, solo si es fiable. id → página */
export async function enFandom(wikis: string[], personajes: Obj[], obra: Obra): Promise<Map<string, fandom.Personaje>> {
  const salida = new Map<string, fandom.Personaje>();
  const usadas = new Set<string>();
  const titulosObra = obra.titulos.map(norm).filter((x) => x.length > 2);
  for (const { host, propia, estudio } of aWikis(wikis)) {
    const faltan = personajes.filter((p) => !salida.has(p.id));
    if (!faltan.length) break;
    const ts = new Map<string, string[]>(faltan.map((p) => [p.id, formas(p.nombre)]));
    // Lo que encuentra el buscador de la wiki (aproximado), además del título exacto.
    await porLotes(faltan, 8, async (p) => {
      const q = formas(p.nombre)[0].replace(/['"“”‘’]/g, " ");
      const buscar = (srsearch: string, srlimit: string) => fandom.api(host, { action: "query", list: "search", srsearch, srnamespace: "0", srlimit });
      const r = await Promise.all([buscar(q, "5"), ...(p.actor ? [buscar(`${q} ${p.actor}`, "4")] : [])]);
      const l = r.flatMap((d) => (d?.query?.search ?? []).map((x: Obj) => String(x.title)))
        .filter((t) => !t.includes("/") && formas(p.nombre).some((n) => fandom.encaje(n, sinParen(t)) >= 0.4));
      ts.set(p.id, [...new Set([...ts.get(p.id)!, ...l])]);
    });
    const d = await fandom.detalles(host, [...new Set([...ts.values()].flat())]);
    // Las páginas larguísimas no se leen enteras en grupo: los importantes que falten, de uno en uno.
    if (propia) {
      await porLotes(faltan.slice(0, 40).filter((p) => norm(p.nombre).includes(" ") && !ts.get(p.id)!.some((t) => d.has(t))), 8, async (p) => {
        for (const [t, x] of await fandom.detalles(host, [formas(p.nombre)[0]])) d.set(t, x);
      });
    }
    // En una wiki pequeña, sin ficha ni categorías, vale la página que se llama como él.
    if (propia) {
      const sin = faltan.filter((p) => !ts.get(p.id)!.some((t) => d.get(t)?.url)).flatMap((p) => ts.get(p.id)!.slice(0, formas(p.nombre).length));
      for (const [t, x] of sin.length ? await fandom.paginas(host, [...new Set(sin)]) : []) if (x.url && !/wiki|list/i.test(x.titulo)) d.set(t, { ...x, largo: 0, prota: false, juegos: [] });
    }
    const textos = await entradas(host, [...new Set([...d.values()].map((x) => x.titulo))]);
    for (const p of faltan) {
      const nombres = formas(p.nombre);
      const actor = norm(p.actor ?? "");
      const repetido = /\(/.test(p.nombre); // "Barbie (Issa Rae)": solo vale con su actor
      let mejor: fandom.Personaje | null = null;
      let n = 0;
      const parecidas = new Set(ts.get(p.id)!.map((t) => d.get(t)?.titulo).filter((t) => t && nombres.some((y) => mismoNombre(y, sinParen(t)))));
      for (const t of ts.get(p.id)!) {
        const x = d.get(t);
        if (!x?.url || usadas.has(x.url) || norm(x.titulo) === actor) continue;
        const texto = `${norm(x.titulo)} ${textos.get(x.titulo) ?? ""}`;
        const conActor = !!actor && texto.includes(actor);
        const exacto = nombres.includes(t) || nombres.some((y) => norm(y) === norm(sinParen(x.titulo)))
          || (propia && parecidas.size === 1 && parecidas.has(x.titulo));
        const deObra = titulosObra.some((o) => texto.includes(o));
        if (!(conActor || (!repetido && exacto && (propia || (estudio && deObra))))) continue;
        const v = (conActor ? 2 : 0) + (actor && norm(x.titulo).includes(actor) ? 1 : 0) + (exacto ? 1 : 0) + (deObra ? 0.3 : 0) + Math.max(...nombres.map((y) => fandom.encaje(y, sinParen(x.titulo))));
        if (v > n) { n = v; mejor = x; }
      }
      if (mejor) { salida.set(p.id, mejor); usadas.add(mejor.url!); }
    }
  }
  return salida;
}

/** Las fotos de unos personajes. Antes AniList (si es anime); a quien falte, Fandom. */
export async function buscarFotos(personajes: Obj[], obra: Obra, wikis: () => Promise<string[]>): Promise<Map<string, Foto>> {
  const salida = new Map<string, Foto>();
  if (obra.anime) {
    const l = await personajesAnilist(obra);
    const usados = new Set<DeAnime>();
    for (const p of personajes) {
      if (/^narrat/i.test(p.nombre)) continue;
      const x = enAnilist(l, p);
      if (x && !usados.has(x)) { usados.add(x); salida.set(p.id, { tipo: "anilist", url: x.url, w: 230, h: 345 }); }
    }
  }
  const faltan = personajes.filter((p) => !salida.has(p.id));
  if (faltan.length) {
    for (const [id, x] of await enFandom(await wikis(), faltan, obra)) salida.set(id, { tipo: "fandom", url: x.url!, w: x.w, h: x.h, wiki: { host: x.host, titulo: x.titulo } });
  }
  return salida;
}
