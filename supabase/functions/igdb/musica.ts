// Banda sonora de las columnas (acción "enlace"): de un enlace de Spotify (canción, disco, lista,
// artista, podcast) o de YouTube (vídeo o lista), lo que hace falta para la tarjeta: tipo, clase,
// id, título, artista y portada. Spotify: oEmbed (título y portada) + la página (og:description,
// "Artista · Disco · Canción · 1959"). YouTube: oEmbed (título, canal y miniatura).

type Musica = {
  tipo: "spotify" | "youtube";
  clase: string;
  id: string;
  titulo: string | null;
  artista: string | null;
  portada: string | null;
};

const ID = /^[A-Za-z0-9_-]{6,64}$/;
const UA = "Mozilla/5.0 (compatible; CVJ/1.0)";

async function conLimite(url: string, ms = 8000): Promise<Response> {
  const c = new AbortController();
  const t = setTimeout(() => c.abort(), ms);
  try {
    return await fetch(url, { signal: c.signal, redirect: "follow", headers: { "User-Agent": UA, "Accept-Language": "es-ES,es;q=0.9" } });
  } finally {
    clearTimeout(t);
  }
}

/** Qué es el enlace (sin pedir nada; los enlaces cortos de Spotify se resuelven aparte). */
export function analizar(texto: string): { tipo: "spotify" | "youtube"; clase: string; id: string } | null {
  const s = String(texto ?? "").trim();
  let m = s.match(/^spotify:(track|album|playlist|artist|episode|show):([A-Za-z0-9]+)$/);
  if (m) return { tipo: "spotify", clase: m[1], id: m[2] };
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\./, "");
  if (host === "open.spotify.com") {
    m = u.pathname.match(/^\/(?:intl-[a-z-]+\/)?(?:embed\/)?(track|album|playlist|artist|episode|show)\/([A-Za-z0-9]+)/);
    return m ? { tipo: "spotify", clase: m[1], id: m[2] } : null;
  }
  if (host === "youtu.be") {
    const id = u.pathname.slice(1).split("/")[0];
    return ID.test(id) ? { tipo: "youtube", clase: "video", id } : null;
  }
  if (host === "youtube.com" || host === "m.youtube.com" || host === "music.youtube.com") {
    const v = u.searchParams.get("v");
    if (v && ID.test(v)) return { tipo: "youtube", clase: "video", id: v };
    m = u.pathname.match(/^\/(?:shorts|embed|live)\/([A-Za-z0-9_-]+)/);
    if (m && ID.test(m[1])) return { tipo: "youtube", clase: "video", id: m[1] };
    const lista = u.searchParams.get("list");
    if (lista && ID.test(lista)) return { tipo: "youtube", clase: "playlist", id: lista };
  }
  return null;
}

const meta = (html: string, prop: string) => {
  for (const tag of html.match(/<meta[^>]*>/gi) ?? []) {
    if (!new RegExp(`(?:property|name)=["']${prop}["']`, "i").test(tag)) continue;
    const m = tag.match(/content="([^"]*)"/i) ?? tag.match(/content='([^']*)'/i);
    if (m) return decodificar(m[1]);
  }
  return null;
};
const decodificar = (t: string) => t.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const recortar = (t: string | null, n: number) => (t ? t.trim().slice(0, n) || null : null);
const httpsOk = (u: string | null) => (u && /^https:\/\//.test(u) ? u.slice(0, 500) : null);

async function spotify(clase: string, id: string): Promise<Musica> {
  const url = `https://open.spotify.com/${clase}/${id}`;
  let titulo: string | null = null;
  let portada: string | null = null;
  let artista: string | null = null;
  try {
    const r = await conLimite(`https://open.spotify.com/oembed?url=${encodeURIComponent(url)}`);
    if (r.ok) {
      const o = await r.json();
      titulo = o.title ?? null;
      portada = o.thumbnail_url ?? null;
    }
  } catch { /* sigue con la página */ }
  try {
    const r = await conLimite(url);
    if (r.ok) {
      const html = await r.text();
      titulo ??= meta(html, "og:title");
      portada ??= meta(html, "og:image");
      const desc = meta(html, "og:description") ?? "";
      // "Miles Davis · Kind of Blue · Song · 1959" / "Miles Davis · Album · 1959 · 5 songs"
      if (clase === "track" || clase === "album") artista = desc.split(" · ")[0] || null;
      else if (clase === "playlist") artista = "Lista de Spotify";
      else if (clase === "artist") artista = "Artista";
      else artista = desc.split(" · ")[0] || null;
    }
  } catch { /* lo que haya */ }
  return { tipo: "spotify", clase, id, titulo: recortar(titulo, 200), artista: recortar(artista, 200), portada: httpsOk(portada) };
}

async function youtube(clase: string, id: string): Promise<Musica> {
  const url = clase === "playlist" ? `https://www.youtube.com/playlist?list=${id}` : `https://www.youtube.com/watch?v=${id}`;
  let titulo: string | null = null;
  let artista: string | null = null;
  let portada: string | null = clase === "video" ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
  try {
    const r = await conLimite(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`);
    if (r.ok) {
      const o = await r.json();
      titulo = o.title ?? null;
      artista = o.author_name ?? null;
      portada = o.thumbnail_url ?? portada;
    }
  } catch { /* sin datos: tarjeta con lo mínimo */ }
  return { tipo: "youtube", clase, id, titulo: recortar(titulo, 200), artista: recortar(artista, 200), portada: httpsOk(portada) };
}

/** La tarjeta de un enlace, o null si no es de Spotify ni de YouTube. */
export async function datosEnlace(texto: string): Promise<Musica | null> {
  let s = String(texto ?? "").trim().slice(0, 600);
  // Enlaces cortos de Spotify (spotify.link, spoti.fi): se sigue la redirección.
  if (/^https:\/\/(spotify\.link|spoti\.fi)\//.test(s)) {
    try {
      const r = await conLimite(s);
      s = r.url;
    } catch { /* se queda como está */ }
  }
  const a = analizar(s);
  if (!a) return null;
  return a.tipo === "spotify" ? await spotify(a.clase, a.id) : await youtube(a.clase, a.id);
}
