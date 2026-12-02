// Wikidata (gratis, sin clave): nombres y alias en español e inglés de los personajes de unos juegos.
// Los juegos se reconocen por su ficha de IGDB (propiedad P5794 = el slug de IGDB).
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;
export type Nombres = { id: string; en: string | null; es: string | null; alias: string[] };
const UA = "wiki-name-lookup/1.0";

export async function personajesDe(slugs: string[]): Promise<Nombres[]> {
  const salida = new Map<string, Nombres>();
  const buenos = [...new Set(slugs.filter((x) => /^[a-z0-9-]+$/.test(x)))].slice(0, 48);
  if (!buenos.length) return [];
  // De 16 en 16: con muchos juegos, la consulta entera tarda demasiado.
  const ids = new Set<string>();
  const tandas: string[][] = [];
  for (let i = 0; i < buenos.length; i += 16) tandas.push(buenos.slice(i, i + 16));
  for (const l of await Promise.all(tandas.map(idsDe))) for (const x of l) ids.add(x);
  const lista = [...ids].slice(0, 400);
  for (let i = 0; i < lista.length; i += 50) for (const x of await entidades(lista.slice(i, i + 50))) salida.set(x.id, x);
  return [...salida.values()];
}

async function idsDe(buenos: string[]): Promise<string[]> {
  // Del juego, de su serie o de su franquicia.
  const q = `SELECT DISTINCT ?c WHERE { VALUES ?s { ${buenos.map((x) => `"${x}"`).join(" ")} } ?w wdt:P5794 ?s .
    { ?c wdt:P1441 ?w } UNION { ?w wdt:P674 ?c } UNION { ?w wdt:P179 ?se . ?c wdt:P1441 ?se } UNION { ?w wdt:P8345 ?f . ?c wdt:P1441 ?f } UNION { ?w wdt:P179 ?se2 . ?se2 wdt:P674 ?c } } LIMIT 400`;
  try {
    const r = await fetch(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(q)}`, { headers: { "User-Agent": UA, Accept: "application/sparql-results+json" }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) return [];
    return (await r.json()).results.bindings.map((b: Obj) => b.c.value.split("/").pop()).filter((x: string) => /^Q\d+$/.test(x));
  } catch { return []; }
}

async function entidades(ids: string[]): Promise<Nombres[]> {
  if (!ids.length) return [];
  try {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=labels%7Caliases&languages=en%7Ces&ids=${ids.join("%7C")}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return [];
    return Object.values((await r.json()).entities ?? {}).map((e) => {
      const x = e as Obj;
      const en = x.labels?.en?.value ?? null;
      const es = x.labels?.es?.value ?? null;
      const alias = [...new Set([...(x.aliases?.en ?? []), ...(x.aliases?.es ?? [])].map((a: Obj) => String(a.value)))].slice(0, 20);
      return { id: x.id, en, es, alias };
    }).filter((x) => x.en || x.es);
  } catch { return []; }
}

/** En vivo: entidades que se llaman así y cuya descripción habla de la saga. */
export async function buscar(texto: string, sagaPalabras: string[]): Promise<Nombres[]> {
  const uno = async (lang: string) => {
    try {
      const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&limit=8&type=item&uselang=en&language=${lang}&search=${encodeURIComponent(texto)}`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(6000) });
      return r.ok ? ((await r.json()).search ?? []) as Obj[] : [];
    } catch { return []; }
  };
  const l = (await Promise.all([uno("es"), uno("en")])).flat();
  const bien = l.filter((x) => { const d = String(x.description ?? "").toLowerCase(); return sagaPalabras.length > 0 && sagaPalabras.every((w) => d.includes(w)); });
  return await entidades([...new Set(bien.map((x) => String(x.id)))].slice(0, 5));
}
