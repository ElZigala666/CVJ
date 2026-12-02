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
  if (!g?.base || (d?.query?.statistics?.articles ?? 0) < 25) return null;
  const final = new URL(g.base).hostname;
  if (!final.endsWith(".fandom.com") || !String(g.lang ?? "en").startsWith("en")) return null;
  if (nombres) {
    const s = palabras(g.sitename ?? "");
    const bien = s.length && nombres.some((n) => { const p = palabras(n); return s.every((x) => p.includes(x)) || (p.length && p.every((x) => s.includes(x))); });
    if (!bien) return null;
  }
  return final;
}

/** webs: las que IGDB tiene de sus juegos. nombres: el de la saga y los de sus juegos. */
export async function buscarWikis(webs: string[], nombres: string[]): Promise<string[]> {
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
    for (const r of (d?.results ?? []).filter((x: Obj) => x.hub === "games" || x.hub === "gaming").slice(0, 4)) {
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
/** { todos, protagonistas }: títulos de página. juegos: para las categorías "Characters in X". */
export async function personajesDeWiki(host: string, juegos: string[]) {
  const d = await api(host, { action: "query", list: "allcategories", acprefix: "Characters", aclimit: "300", acprop: "size" });
  const cats: Obj[] = (d?.query?.allcategories ?? []).filter((c: Obj) => (c.pages ?? 0) > 0);
  const nj = juegos.map(norm);
  const elegidas = cats.map((c) => String(c.category)).filter((c) => {
    const n = norm(c);
    if (n === "characters") return true;
    const x = /^characters (?:in|from|of) (.+)$/.exec(n)?.[1];
    return !!x && nj.some((j) => j === x || j.endsWith(` ${x}`) || x.endsWith(` ${j}`));
  }).slice(0, 14);
  const [prot, ...resto] = await Promise.all([
    Promise.all(["Protagonists", "Playable characters", "Playable Characters", "Main characters", "Main Characters", "Player characters", "Player Characters"].map((c) => miembros(host, c, 200))),
    ...elegidas.map((c) => miembros(host, c)),
  ]);
  const limpio = (t: string) => !/^(list of|characters|category|protagonist|unnamed|template)|\/|\b(characters|gallery|quotes)$/i.test(t);
  // Una categoría de "protagonistas" enorme no distingue a nadie.
  const protagonistas = new Set(prot.filter((l) => l.length <= 60).flat().filter(limpio));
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
const mala = (n: string, w: number, h: number) => /placeholder|no[ _-]?image|no[ _-]?photo|unknown|silhouette|logo|\bicon\b|emblem|\.svg|\.gif|\.webm|\bmap\b|coming[ _-]?soon|question/i.test(n) || Math.min(w, h) < 120;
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
