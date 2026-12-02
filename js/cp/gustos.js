// Qué me gusta, para "Ponerse al día": géneros, idiomas y países de lo que he visto (pesa más lo
// que me ha gustado). Con poco mío, también lo del grupo.
import * as datos from './datos.js';
import { visto } from './ui.js';

const BASTANTE = 10; // con menos vistas mías, también cuenta lo del grupo
const NUNCA = ['Telenovela', 'Telerrealidad', 'Entrevistas', 'Noticias'];
// Géneros muy marcados: solo si alguna vez los veo.
const MARCADOS = [...NUNCA, 'Infantil', 'Documental', 'Animación', 'Terror', 'Romance', 'Western', 'Música', 'Película de TV'];

/** Cine y series llaman distinto a lo mismo: "Acción y aventura" → Acción, Aventura. */
const partes = (g) => String(g ?? '').split(/\s+y\s+|\s*&\s*/i).map((x) => x.trim()).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1));
const generosDe = (m) => [...new Set((m?.generos ?? []).flatMap(partes))];

const gusto = (v) => (v.estado === 'quiero' || v.nota == null ? 1 : v.nota >= 7 ? 2 : v.nota >= 5 ? 1 : 0.3) + (v.favorita ? 1 : 0);
const deOtros = (uid) => datos.todas().filter((v) => v.usuario_id !== uid && datos.cpActivo(v.usuario_id) && visto(v));

export function perfil(uid) {
  const mias = datos.valoracionesDeUsuario(uid);
  let base = mias.map((v) => [v, gusto(v)]);
  if (mias.filter(visto).length < BASTANTE) base = [...base, ...deOtros(uid).map((v) => [v, gusto(v) * 0.5])];
  const generos = new Map();
  const idiomas = new Map();
  const paises = new Map();
  let total = 0;
  const suma = (mapa, k, n) => { if (k) mapa.set(k, (mapa.get(k) ?? 0) + n); };
  for (const [v, n] of base) {
    const m = datos.medio(v.medio_id);
    if (!m) continue;
    total += n;
    for (const g of generosDe(m)) suma(generos, g, n);
    suma(idiomas, m.idioma, n);
    for (const p of m.paises ?? []) suma(paises, p, n);
  }
  const min = Math.max(0.5, total * 0.02); // lo visto una vez entre cien no es un gusto
  const orden = (mapa) => [...mapa].filter(([, n]) => n >= min).sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const gs = orden(generos);
  return { total, generos: new Set(gs), tops: gs.slice(0, 8), idiomas: orden(idiomas).slice(0, 6), paises: orden(paises).slice(0, 8) };
}

/** ¿Me encaja? (sinGenero: el género lo he elegido yo en el filtro) */
export function encaja(p, m, { sinGenero = false } = {}) {
  const gs = generosDe(m);
  if (!p.total) return !gs.some((g) => NUNCA.includes(g));
  if (m.idioma && p.idiomas.length && !p.idiomas.includes(m.idioma)) return false;
  if (m.paises?.length && p.paises.length && !m.paises.some((x) => p.paises.includes(x))) return false;
  if (sinGenero || !gs.length || !p.generos.size) return true;
  if (gs.some((g) => MARCADOS.includes(g) && !p.generos.has(g))) return false;
  return gs.filter((g) => p.generos.has(g)).length * 2 >= gs.length;
}

/** Los ids de género de TMDB (de una lista [{id, nombre}]) que más veo. */
export const idsGenero = (p, lista) => (lista ?? []).filter((g) => partes(g.nombre).some((x) => p.tops.includes(x))).map((g) => g.id);

/** Semillas para recomendar: lo que más me ha gustado (si es poco, también lo visto o del grupo). */
export function semillas(uid, tipo) {
  const vale = (v) => visto(v) && datos.medio(v.medio_id)?.tipo === tipo;
  const gusta = (v) => v.favorita || Number(v.nota ?? 0) >= 7;
  const mias = datos.valoracionesDeUsuario(uid).filter(vale);
  const buenas = mias.filter(gusta);
  const resto = mias.filter((v) => !gusta(v) && v.nota == null);
  const grupo = buenas.length + resto.length >= 5 ? [] : deOtros(uid).filter((v) => vale(v) && gusta(v));
  const barajar = (l) => l.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
  return [...new Set([...barajar(buenas), ...barajar(resto), ...barajar(grupo)].map((v) => v.medio_id))];
}

/** Lo que han visto otros del grupo, de mejor a peor: [{ m, v, n }] (v = la de mejor nota). */
export function delGrupo(uid, tipo) {
  const por = new Map();
  for (const v of deOtros(uid)) {
    const m = datos.medio(v.medio_id);
    if (m?.tipo !== tipo) continue;
    const x = por.get(m.id) ?? { m, v, n: 0, notas: [] };
    x.n += 1;
    if (v.nota != null) x.notas.push(Number(v.nota));
    if (Number(v.nota ?? -1) > Number(x.v.nota ?? -1)) x.v = v;
    por.set(m.id, x);
  }
  const puntos = (x) => Number(x.v.nota ?? 6) + x.n * 0.5;
  return [...por.values()].sort((a, b) => puntos(b) - puntos(a));
}
