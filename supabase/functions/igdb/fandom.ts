// Wikis de Fandom (gratis, sin clave): la wiki de una saga, la página de cada personaje, su imagen
// principal, otras imágenes y un resumen. API de MediaWiki de cada wiki: https://{wiki}.fandom.com/api.php
// deno-lint-ignore no-explicit-any
type Obj = Record<string, any>;

export const norm = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const palabras = (t: string) => norm(t).split(" ").filter((x) => x && !["the", "of", "and", "a", "wiki", "el", "la", "los", "de"].includes(x));

async function pedir(url: string): Promise<Obj | null> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; wiki-image-lookup/1.0)", Accept: "application/json" }, signal: AbortSignal.timeout(12000) });
    if (!r.ok || !(r.headers.get("content-type") ?? "").includes("json")) return null;
    return await r.json();
  } catch {
    return null;
  }
}
export function api(host: string, p: Record<string, string>) {
  const u = new URL(`https://${host}/api.php`);
  for (const [k, v] of Object.entries({ format: "json", formatversion: "2", ...p })) u.searchParams.set(k, v);
  return pedir(u.toString());
}

// -----------------------------------------------------------------------------
// La wiki de una saga
// -----------------------------------------------------------------------------
/** Si existe, su dominio definitivo; con nombres, solo si el de la wiki encaja con alguno. */
async function comprobar(host: string, nombres: string[] | null): Promise<string | null> {
  const d = await api(host, { action: "query", meta: "siteinfo", siprop: "general|statistics" });
  const g = d?.query?.general;
  // Su dirección es el título entero ("fullmetaljacket"): es la suya aunque sea pequeña o se llame con una errata.
  const clave = host.replace(".fandom.com", "").replace(/-/g, "");
  const exacta = clave.length >= 8 && !!nombres?.some((n) => norm(n).replace(/ /g, "") === clave);
  if (!g?.base || (d?.query?.statistics?.articles ?? 0) < (exacta ? 10 : 25)) return null;
  const final = new URL(g.base).hostname;
  if (!final.endsWith(".fandom.com") || !String(g.lang ?? "en").startsWith("en")) return null;
  if (nombres && !exacta) {
    const s = palabras(g.sitename ?? "");
    const bien = s.length && nombres.some((n) => { const p = palabras(n); return s.every((x) => p.includes(x)) || (p.length && p.every((x) => s.includes(x))); });
    if (!bien) return null;
  }
  return final;
}

/** webs: las que IGDB tiene de sus juegos. nombres: el de la saga y los de sus juegos. hubs: [] = cualquiera (CP). */
export async function buscarWikis(webs: string[], nombres: string[], hubs = ["games", "gaming"]): Promise<string[]> {
  const veces = new Map<string, number>();
  for (const w of webs) {
    const m = /^https?:\/\/([a-z0-9-]+)\.(?:fandom|wikia)\.com(\/[a-z]{2}(-[a-z]{2})?\/)?/i.exec(w);
    if (m && !["www", "community", "nintendo", "playstation", "xbox"].includes(m[1].toLowerCase())) veces.set(`${m[1].toLowerCase()}.fandom.com`, (veces.get(`${m[1].toLowerCase()}.fandom.com`) ?? 0) + 1);
  }
  const salida: string[] = [];
  const sumar = (h: string | null) => { if (h && !salida.includes(h)) salida.push(h); };
  for (const [h] of [...veces.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4)) sumar(await comprobar(h, null));
  if (!salida.length) {
    // Por el nombre: el de la saga y los de sus juegos sin subtítulo.
    const base = [...new Set(nombres.flatMap((n) => [n, n.split(/[:\-–]/)[0]]).map((n) => norm(n)).filter(Boolean))].slice(0, 6);
    const slugs = [...new Set(base.flatMap((n) => [n.replace(/ /g, ""), n.replace(/^the /, "").replace(/ /g, ""), n.replace(/ /g, "-")]))].filter((x) => x.length >= 3).slice(0, 10);
    for (const s of slugs) {
      sumar(await comprobar(`${s}.fandom.com`, nombres));
      if (salida.length) break;
    }
  }
  if (!salida.length && nombres[0]) {
    const d = await pedir(`https://services.fandom.com/unified-search/community-search?query=${encodeURIComponent(nombres[0])}&lang=en&limit=8`);
    for (const r of (d?.results ?? []).filter((x: Obj) => !hubs.length || hubs.includes(x.hub)).slice(0, 4)) {
      try { sumar(await comprobar(new URL(r.url).hostname, nombres)); } catch { /* nada */ }
      if (salida.length) break;
    }
  }
  return salida.slice(0, 4);
}

// -----------------------------------------------------------------------------
// Personajes de la wiki
// -----------------------------------------------------------------------------
async function miembros(host: string, categoria: string, max = 1000): Promise<string[]> {
  const salida: string[] = [];
  let mas: string | undefined;
  do {
    const d = await api(host, { action: "query", list: "categorymembers", cmtitle: `Category:${categoria}`, cmnamespace: "0", cmlimit: "500", ...(mas ? { cmcontinue: mas } : {}) });
    salida.push(...(d?.query?.categorymembers ?? []).map((x: Obj) => x.title));
    mas = d?.continue?.cmcontinue;
  } while (mas && salida.length < max);
  return salida;
}
/**
 * { todos, protagonistas }: títulos de página. Cada wiki llama a su manera a los personajes: "Characters in X",
 * "X characters", "Individuals"... juegos[0] = la saga.
 */
export async function personajesDeWiki(host: string, juegos: string[]) {
  const cats = new Map<string, number>();
  await Promise.all([...new Set(["Characters", "Individuals", "People", "Males", "Females", juegos[0]?.slice(0, 40)])].filter(Boolean).map(async (pre) => {
    const d = await api(host, { action: "query", list: "allcategories", acprefix: pre, aclimit: "500", acprop: "size" });
    for (const x of d?.query?.allcategories ?? []) if ((x.pages ?? 0) > 0) cats.set(x.category, x.pages);
  }));
  const nj = juegos.map(norm);
  const elegidas = [...cats.keys()].filter((c) => {
    const n = norm(c);
    if (["characters", "individuals"].includes(n)) return true;
    const x = /^(?:characters|individuals|people) (?:in|from|of) (.+)$/.exec(n)?.[1] ?? /^(.+) (?:characters|individuals)$/.exec(n)?.[1];
    return !!x && nj.some((j) => j === x || j.endsWith(` ${x}`) || x.endsWith(` ${j}`));
  }).slice(0, 24);
  const [prot, ...resto] = await Promise.all([
    Promise.all(["Protagonists", "Playable characters", "Playable Characters", "Main characters", "Main Characters", "Player characters", "Player Characters"].map((c) => miembros(host, c, 200))),
    ...elegidas.map((c) => miembros(host, c, 3000)),
  ]);
  const limpio = (t: string) => !/^(list of|characters|category|protagonist|unnamed|template)|\/|\b(characters|gallery|quotes)$/i.test(t);
  // Una categoría de "protagonistas" enorme no distingue a nadie.
  const protagonistas = new Set(prot.filter((l) => l.length <= 80).flat().filter(limpio));
  const todos = new Set([...resto.flat(), ...protagonistas].filter(limpio));
  return { todos, protagonistas };
}

/** Formas de escribir el nombre: "Thomas 'Tommy' Angelo" → Thomas Angelo, Tommy Angelo. */
export function variantes(nombre: string, akas: string[] = []): string[] {
  const salida = [nombre];
  const apodo = /^(\S.*?)\s+['"“‘]([^'"”’]+)['"”’]\s+(.+)$/.exec(nombre);
  if (apodo) salida.push(`${apodo[2]} ${apodo[3]}`, `${apodo[1]} ${apodo[3]}`);
  for (const a of akas) for (const x of String(a).split(/[,/]/)) if (x.trim().length >= 3) salida.push(x.trim());
  return [...new Set(salida.map((x) => x.replace(/\s+/g, " ").trim()))].slice(0, 5);
}

export type Pagina = { host: string; titulo: string; url: string | null; w: number; h: number };
const mala = (n: string, w: number, h: number) => /placeholder|no[ _-]?image|no[ _-]?photo|unknown|silhouette|logo|\bicon\b|emblem|\.svg|\.gif|\.webm|\bmap\b|coming[ _-]?soon|question|sin[ _-]?(imagen|foto)|image[ _-]?(not|needed)|no[ _-]?disponible|default|imagen?[ _-]?vac/i.test(n) || Math.min(w, h) < 120;
/** https://static.wikia.nocookie.net/…/revision/latest (sin parámetros; a eso se le pide el tamaño). */
export const limpiarUrl = (u: string) => u.replace(/\/revision\/latest.*$/, "/revision/latest").replace(/\?.*$/, "");

/** Las páginas de varios títulos (de 50 en 50), con su imagen principal. clave → página */
export async function paginas(host: string, titulos: string[]): Promise<Map<string, Pagina>> {
  const salida = new Map<string, Pagina>();
  for (let i = 0; i < titulos.length; i += 50) {
    const lote = titulos.slice(i, i + 50).map((t) => t.replace(/[|#<>[\]{}]/g, " ").trim()).filter(Boolean);
    const d = await api(host, { action: "query", titles: lote.join("|"), prop: "pageimages|categories", clcategories: "Category:Disambiguations|Category:Disambiguation pages|Category:Disambiguation", piprop: "original|name", pilimit: "50", redirects: "1" });
    const q = d?.query;
    if (!q) continue;
    const de = new Map<string, string>();
    for (const x of [...(q.normalized ?? []), ...(q.redirects ?? [])]) de.set(x.from, x.to);
    const porTitulo = new Map<string, Obj>((q.pages ?? []).map((p: Obj) => [p.title, p]));
    for (const t of lote) {
      let f = t;
      for (let k = 0; k < 3 && de.has(f); k++) f = de.get(f)!;
      const p = porTitulo.get(f);
      if (!p || p.missing || p.categories?.length || p.ns) continue;
      const o = p.original;
      const vale = o?.source && !mala(p.pageimage ?? o.source, o.width ?? 0, o.height ?? 0);
      salida.set(t, { host, titulo: p.title, url: vale ? limpiarUrl(o.source) : null, w: o?.width ?? 0, h: o?.height ?? 0 });
    }
  }
  return salida;
}

/** La página fiable de cada personaje: título exacto (o redirección) o, si es un solo nombre, el único que empieza así. */
export async function emparejar(wikis: string[], lista: { id: string; nombres: string[] }[], personajesPorWiki: Map<string, Set<string>>): Promise<Map<string, Pagina>> {
  const salida = new Map<string, Pagina>();
  for (const host of wikis) {
    const faltan = lista.filter((x) => !salida.get(x.id)?.url);
    if (!faltan.length) break;
    const conocidos = [...(personajesPorWiki.get(host) ?? [])];
    const porNorm = new Map(conocidos.map((t) => [norm(t.replace(/\s*\([^)]*\)$/, "")), t]));
    const intento = new Map<string, string[]>();
    for (const x of faltan) {
      const ts = [...x.nombres];
      for (const n of x.nombres) { const t = porNorm.get(norm(n)); if (t) ts.unshift(t); }
      for (const n of x.nombres) {
        if (norm(n).includes(" ") || norm(n).length < 3) continue;
        const l = conocidos.filter((t) => norm(t).split(" ")[0] === norm(n) && !/\(/.test(t));
        if (l.length === 1) ts.push(l[0]);
      }
      intento.set(x.id, [...new Set(ts)]);
    }
    const ps = await paginas(host, [...new Set([...intento.values()].flat())]);
    for (const [id, ts] of intento) {
      const l = ts.map((t) => ps.get(t)).filter(Boolean) as Pagina[];
      const p = l.find((y) => y.url) ?? l[0];
      if (p && (!salida.has(id) || p.url)) salida.set(id, p);
    }
  }
  return salida;
}

/** Candidata más floja (para que la acepte el admin): lo primero que encuentra el buscador de la wiki. */
export async function buscarPagina(wikis: string[], nombre: string): Promise<Pagina | null> {
  for (const host of wikis) {
    const d = await api(host, { action: "query", list: "search", srsearch: nombre.replace(/['"“”‘’]/g, " "), srnamespace: "0", srlimit: "3" });
    const ts = (d?.query?.search ?? []).map((x: Obj) => x.title);
    const ps = ts.length ? await paginas(host, ts) : new Map<string, Pagina>();
    const w = palabras(nombre);
    const p = ts.map((t: string) => ps.get(t)).find((x: Pagina | undefined) => x?.url && w.some((y) => palabras(x.titulo).includes(y)));
    if (p) return p;
  }
  return null;
}

/** Todas las imágenes decentes de una página (la principal, primero). */
export async function imagenesDe(p: Pagina): Promise<string[]> {
  const d = await api(p.host, { action: "query", titles: p.titulo, generator: "images", gimlimit: "60", prop: "imageinfo", iiprop: "url|size|mime" });
  const l = (d?.query?.pages ?? []).map((x: Obj) => ({ t: x.title, ...(x.imageinfo?.[0] ?? {}) }))
    .filter((x: Obj) => x.url && /^image\/(png|jpe?g|webp)$/.test(x.mime ?? "") && !mala(x.t, x.width ?? 0, x.height ?? 0) && Math.min(x.width, x.height) >= 180);
  // Antes, las que llevan su nombre.
  const w = palabras(p.titulo);
  l.sort((a: Obj, b: Obj) => Number(w.some((y) => norm(b.t).includes(y))) - Number(w.some((y) => norm(a.t).includes(y))));
  return [...new Set([...(p.url ? [p.url] : []), ...l.map((x: Obj) => limpiarUrl(x.url))])].slice(0, 40);
}

/** El primer párrafo de la página, corto. */
export async function resumen(p: Pagina): Promise<string | null> {
  const d = await api(p.host, { action: "parse", page: p.titulo, prop: "text", section: "0", redirects: "1", disabletoc: "1" });
  const html = String(d?.parse?.text ?? "").replace(/<aside[\s\S]*?<\/aside>/gi, "").replace(/<table[\s\S]*?<\/table>/gi, "").replace(/<(style|script|sup|figure|dl)[\s\S]*?<\/\1>/gi, "");
  for (const m of html.matchAll(/<p[^>]*>([\s\S]*?)<\/p>/gi)) {
    const t = m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;|&#160;/g, " ").replace(/&quot;|&#34;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").replace(/&#91;[^&]*&#93;|&#?\w+;/g, "").replace(/\s+/g, " ").trim();
    if (t.length < 50) continue;
    if (t.length <= 260) return t;
    const c = t.slice(0, 260);
    const i = c.lastIndexOf(". ");
    return i > 90 ? c.slice(0, i + 1) : c.slice(0, c.lastIndexOf(" ")) + "…";
  }
  return null;
}

// -----------------------------------------------------------------------------
// ¿Es un personaje? · Buscar en vivo · Principales de cada juego
// -----------------------------------------------------------------------------
export type Personaje = { host: string; titulo: string; url: string | null; w: number; h: number; largo: number; prota: boolean; juegos: string[] };
const INFOBOX = /(infobox.*(character|individual|npc)|(character|individual|npc)[ _-]*(infobox|box|template)|^template:(character|individual|personaje)$|infobox personaje|personaje infobox|ficha de personaje)/i;
const CAT_SI = /(^|\b)(characters?|individuals|protagonists?|antagonists?|villains|personajes?|protagonistas|antagonistas|individuos|playable characters)(\b|$)/i;
const REAL = /( staff$| voice actors?$|^voice act(ors?|resses)$|^motion capture actors$|^(actors|actresses|cast members|developers|producers)$|^living people$|^real[ -](life )?people$|^disambiguations?$|^disambiguation pages$)/i;
const CAT_NO = /(character (classes|creation|skins|outfits|themes|lists?|navbox)|lists of characters|real people|real-life|actors|cast|voice|crew|developers|memories|missions|quests|files?|notes|database|galler|templates|weapons|items|locations)/i;

/** De unos títulos, los que son personajes, con su foto. juegos: para saber en cuáles sale. */
export async function detalles(host: string, titulos: string[], juegos: string[] = []): Promise<Map<string, Personaje>> {
  const salida = new Map<string, Personaje>();
  const lista = [...new Set(titulos.map((t) => t.replace(/[|#<>[\]{}]/g, " ").trim()).filter((t) => t && !t.includes("/") && !/^(list of|lista de)/i.test(t)))];
  const lotes: string[][] = [];
  for (let i = 0; i < lista.length; i += 12) lotes.push(lista.slice(i, i + 12));
  await Promise.all(lotes.map(async (lote) => {
    const pags = new Map<string, Obj>();
    const de = new Map<string, string>();
    let mas: Record<string, string> = {};
    for (let k = 0; k < 14; k++) { // hasta leerlas enteras: las de los importantes son larguísimas
      const d = await api(host, { action: "query", titles: lote.join("|"), redirects: "1", prop: "pageimages|templates|categories|info", piprop: "original|name", pilimit: "50", tllimit: "500", tlnamespace: "10", cllimit: "500", ...mas });
      const q = d?.query;
      if (!q) break;
      for (const x of [...(q.normalized ?? []), ...(q.redirects ?? [])]) de.set(x.from, x.to);
      for (const p of q.pages ?? []) {
        const y = pags.get(p.title) ?? { ...p, templates: [], categories: [] };
        y.templates.push(...(p.templates ?? []));
        y.categories.push(...(p.categories ?? []));
        y.original ??= p.original; y.pageimage ??= p.pageimage; y.length ??= p.length;
        pags.set(p.title, y);
      }
      if (!d.continue) break;
      mas = Object.fromEntries(Object.entries(d.continue).map(([a, b]) => [a, String(b)]));
    }
    for (const t of lote) {
      let f = t;
      for (let k = 0; k < 3 && de.has(f); k++) f = de.get(f)!;
      const p = pags.get(f);
      if (!p || p.missing || p.ns || /\//.test(p.title)) continue;
      const cats = p.categories.map((x: Obj) => String(x.title).replace(/^[^:]+:/, ""));
      const caja = p.templates.some((x: Obj) => INFOBOX.test(String(x.title).replace(/^[^:]+:/, "")) || INFOBOX.test(x.title));
      const porCat = cats.some((x: string) => CAT_SI.test(x) && !CAT_NO.test(x));
      if (!caja && !porCat) continue;
      // Fuera la gente de verdad (actores, creadores) y las páginas de desambiguación.
      if (cats.some((x: string) => REAL.test(x)) || /\((disambiguation|desambiguaci[oó]n|actor|actress|voice actor)\)$/i.test(p.title)) continue;
      if (/\b(family|familia|crew|gang|syndicate|brotherhood|order|clan|army|squad|team)$/i.test(p.title)) continue; // grupos, no personas
      const o = p.original;
      const vale = o?.source && !mala(p.pageimage ?? o.source, o.width ?? 0, o.height ?? 0);
      const nc = cats.map(norm).join(" | ");
      salida.set(t, {
        host, titulo: p.title, url: vale ? limpiarUrl(o.source) : null, w: o?.width ?? 0, h: o?.height ?? 0, largo: p.length ?? 0,
        prota: cats.some((x: string) => /^(protagonists?|playable characters|main characters|player characters|protagonistas|personajes jugables)$/i.test(x)),
        juegos: juegos.filter((j) => nc.includes(norm(j)) && !juegos.some((k) => norm(k) !== norm(j) && norm(k).includes(norm(j)) && nc.includes(norm(k)))).slice(0, 6), // "Resident Evil" no, si es por "Resident Evil Village"
      });
    }
  }));
  return salida;
}

/** Palabras con peso: sin títulos ni partículas. */
const TITULOS = new Set(["the", "of", "de", "del", "la", "el", "los", "las", "y", "and", "lady", "lord", "sir", "don", "dona", "dr", "doctor", "mr", "mrs", "ms", "captain", "capitan", "king", "queen", "rey", "reina", "agent", "agente", "detective", "general", "sergeant", "sargento", "from"]);
export const fuertes = (t: string) => { const w = norm(t).split(" ").filter((x) => x.length > 1); const f = w.filter((x) => !TITULOS.has(x)); return f.length ? f : w; };
function distancia(a: string, b: string): number {
  let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    previa = fila;
  }
  return previa[b.length];
}
const casi = (a: string, b: string) => a === b || (a.length >= 3 && b.startsWith(a)) || (Math.min(a.length, b.length) >= 4 && distancia(a, b) <= (Math.max(a.length, b.length) >= 8 ? 2 : 1));
/** De 0 a 1: cuánto encaja lo escrito con un nombre (parcial, con erratas, con títulos). */
export function encaje(q: string, nombre: string): number {
  if (norm(q) === norm(nombre)) return 1;
  const a = fuertes(q);
  const b = fuertes(nombre);
  if (!a.length || !b.length) return 0;
  const n = a.filter((x) => b.some((y) => casi(x, y))).length;
  // Palabras escritas que aparecen, y algo por cuánto del nombre cubren.
  return n ? (n / a.length) * (0.75 + 0.2 * Math.min(1, n / b.length)) : 0;
}

/** Busca personajes en una wiki (aproximado): textos = lo escrito y sus otros nombres. */
export async function buscarEnWiki(host: string, textos: string[], juegos: string[]): Promise<Personaje[]> {
  const ts = new Set<string>();
  const sumar = (l: string[] | undefined) => { for (const t of l ?? []) if (!t.includes("/")) ts.add(t); };
  await Promise.all(textos.slice(0, 5).flatMap((q) => {
    const f = fuertes(q).join(" ");
    const titulo = (x: string) => x.replace(/\b\p{L}/gu, (m) => m.toUpperCase());
    return [
      api(host, { action: "query", list: "search", srsearch: q, srnamespace: "0", srlimit: "12" }).then((d) => sumar(d?.query?.search?.map((x: Obj) => x.title))),
      ...(f && f !== norm(q) ? [api(host, { action: "query", list: "search", srsearch: f, srnamespace: "0", srlimit: "10" }).then((d) => sumar(d?.query?.search?.map((x: Obj) => x.title)))] : []),
      api(host, { action: "opensearch", search: q, limit: "8", namespace: "0", redirects: "resolve" }).then((d) => sumar((d as unknown as Obj)?.[1])),
      // Con una errata: empieza igual.
      ...fuertes(q).filter((w) => w.length >= 5).slice(0, 2).map((w) => api(host, { action: "query", list: "allpages", apprefix: titulo(w.slice(0, 3)), apnamespace: "0", aplimit: "500" })
        .then((d) => sumar((d?.query?.allpages ?? []).map((x: Obj) => x.title).filter((t: string) => fuertes(t).some((y) => casi(w, y)))))),
    ];
  }));
  const cerca = (t: string) => Math.max(...textos.map((q) => encaje(q, t.replace(/\s*\([^)]*\)$/, ""))));
  // Lo exacto y lo redirigido cuenta aunque el título sea otro ("Lady Dimitrescu").
  const cand = [...new Set([...textos, ...ts])].slice(0, 70);
  const d = await detalles(host, cand, juegos);
  const salida = new Map<string, Personaje & { n: number }>();
  for (const [t, p] of d) {
    const n = Math.max(cerca(p.titulo), textos.includes(t) ? 0.95 : 0);
    if (n < 0.4) continue;
    const ya = salida.get(p.titulo);
    if (!ya || ya.n < n) salida.set(p.titulo, { ...p, n });
  }
  // "Jill Valentine (Perry)": otra versión, solo si no está la principal.
  const l = [...salida.values()];
  const base = new Set(l.filter((p) => !/\(/.test(p.titulo)).map((p) => fuertes(p.titulo).slice(0, 1).join()));
  return l.filter((p) => !/\([^)]+\)$/.test(p.titulo) || !base.has(fuertes(p.titulo).slice(0, 1).join())).sort((a, b) => b.n - a.n || b.largo - a.largo).slice(0, 10);
}

const MAX_POR_JUEGO = 10;
/** Los principales de un juego: los enlazados desde su página (entrada, argumento y personajes), por relevancia. */
export async function principalesDe(host: string, juego: string, saga: string, juegos: string[]): Promise<Personaje[]> {
  const sin = juego.replace(new RegExp(`^${saga.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*[:\\-–]?\\s*`, "i"), "").trim();
  const nombres = [...new Set([juego, juego.replace(/[:–-]\s*/g, " "), sin && sin !== juego ? `${saga}: ${sin}` : "", sin && sin !== juego ? `${saga} ${sin}` : "", `${juego} (video game)`, `${juego} (game)`])].map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean);
  const d = await api(host, { action: "query", titles: nombres.join("|"), redirects: "1" });
  const hay = new Set<string>((d?.query?.pages ?? []).filter((p: Obj) => !p.missing).map((p: Obj) => p.title));
  const de = new Map<string, string>([...(d?.query?.normalized ?? []), ...(d?.query?.redirects ?? [])].map((x: Obj) => [x.from, x.to]));
  const titulo = nombres.map((n) => { let f = n; for (let k = 0; k < 3 && de.has(f); k++) f = de.get(f)!; return f; }).find((t) => hay.has(t));
  if (!titulo) return await porCategoria(host, juego, juegos, []);
  const w = await api(host, { action: "parse", page: titulo, prop: "wikitext", redirects: "1" });
  const texto = String(w?.parse?.wikitext ?? "");
  if (!texto) return await porCategoria(host, juego, juegos, []);
  // Enlaces, con su peso: la entrada y la sección de personajes valen más.
  const pesos = new Map<string, number>();
  const partes = texto.split(/\n(?===?=?[^=])/);
  partes.forEach((parte, i) => {
    const cab = /^==+\s*(.+?)\s*==+/.exec(parte)?.[1] ?? "";
    if (/(develop|reception|soundtrack|gallery|reference|trophies|achievement|edition|external|release|marketing|credits|behind|trivia)/i.test(cab)) return;
    const peso = i === 0 ? 4 : /(character|cast|protagonist|personaj)/i.test(cab) ? 3 : /(plot|story|synopsis|summary|premise|setting|argumento|overview)/i.test(cab) ? 2 : 1;
    for (const m of parte.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]/g)) {
      const t = m[1].trim();
      if (!t || t.includes(":") && /^(file|image|category|template|user|help|w|wikipedia|c)\s*:/i.test(t) || t.includes("/")) continue;
      pesos.set(t, (pesos.get(t) ?? 0) + peso);
    }
  });
  const l = [...pesos.entries()].sort((a, b) => b[1] - a[1]).slice(0, 120);
  const ps = await detalles(host, l.slice(0, 90).map(([t]) => t), juegos);
  const porTitulo = new Map<string, { p: Personaje; n: number }>();
  for (const [t, p] of ps) {
    const ya = porTitulo.get(p.titulo);
    const n = (pesos.get(t) ?? 1) + (ya?.n ?? 0);
    porTitulo.set(p.titulo, { p, n });
  }
  // Relevancia: cuánto se nombra, si es protagonista y lo larga que es su página.
  const salida = [...porTitulo.values()].map((x) => ({ ...x, v: Math.log2(1 + x.n) * 2 + (x.p.prota ? 3 : 0) + Math.log10(1 + x.p.largo) * 1.6 }))
    .sort((a, b) => b.v - a.v).slice(0, MAX_POR_JUEGO).map((x) => ({ ...x.p, juegos: [juego] }));
  // El protagonista: de los cinco primeros, el de la página más larga.
  const cabeza = salida.slice(0, 5).reduce((a, b) => (b.largo > (a?.largo ?? 0) ? b : a), salida[0]);
  if (cabeza) salida.sort((a, b) => Number(b === cabeza) - Number(a === cabeza));
  return salida.length >= 5 ? salida : await porCategoria(host, juego, juegos, salida);
}

/** Si la página del juego da pocos: los de su categoría con la página más larga. */
async function porCategoria(host: string, juego: string, juegos: string[], ya: Personaje[]): Promise<Personaje[]> {
  const l = new Set<string>();
  for (const c of [`${juego} characters`, `${juego} Characters`, `Characters in ${juego}`]) for (const t of await miembros(host, c, 400)) if (!t.includes("/") && !/\(/.test(t)) l.add(t);
  if (!l.size) return ya;
  const d = [...(await detalles(host, [...l].slice(0, 160), juegos)).values()].sort((a, b) => (Number(b.prota) - Number(a.prota)) * 3 + (b.largo - a.largo) / 20000);
  const hay = new Set(ya.map((p) => p.titulo));
  return [...ya, ...d.filter((p) => !hay.has(p.titulo)).map((p) => ({ ...p, juegos: [juego] }))].slice(0, MAX_POR_JUEGO);
}

/** La edición en español de una wiki ("x.fandom.com/es"), si existe. */
export async function enEspanol(host: string): Promise<string | null> {
  const d = await api(`${host}/es`, { action: "query", meta: "siteinfo", siprop: "general|statistics" });
  return String(d?.query?.general?.lang ?? "").startsWith("es") && (d?.query?.statistics?.articles ?? 0) >= 20 ? `${host}/es` : null;
}
