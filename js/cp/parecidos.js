// "Quizá buscas": lo que más se parece a lo escrito, aunque esté mal o incompleto. Candidatos: el
// catálogo de títulos conocidos (cp_parecidos(), migración 058) y lo del grupo, que está en
// memoria. El orden: parecido del título + popularidad + si lo ha visto alguien del grupo.
import { SUPABASE_URL, SUPABASE_KEY } from '../config.js';
import { senalConLimite } from '../datos.js';
import * as datos from './datos.js';
import { visto } from './ui.js';
import { titulosDe, vestir } from './titulos.js';

const MINIMO = 0.72; // por debajo, no se parece lo bastante
const CUANTOS = 3;

/** Igual que en la función tmdb: sin acentos, signos ni artículo inicial. */
export const normal = (t) => String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
  .replace(/^(el|la|los|las|un|una|the|a|an) (?=.)/, '');

/** Cambios para pasar de a a b (cambiar dos letras de sitio cuenta como uno). */
function distancia(a, b) {
  let previa2 = [];
  let previa = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    for (let j = 1; j <= b.length; j++) {
      const k = a[i - 1] === b[j - 1] ? 0 : 1;
      fila[j] = Math.min(previa[j] + 1, fila[j - 1] + 1, previa[j - 1] + k);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) fila[j] = Math.min(fila[j], previa2[j - 2] + 1);
    }
    previa2 = previa;
    previa = fila;
  }
  return previa[b.length];
}
const parecidas = (a, b) => 1 - distancia(a, b) / Math.max(a.length, b.length);

/** De 0 a 1: cuánto se parece q (ya normal) al título (ya normal). */
function parecido(q, t) {
  if (!q || !t) return 0;
  if (q === t) return 1;
  const entero = parecidas(q, t);
  // Palabra a palabra (en cualquier orden): cada una con la que más se le parece, o su comienzo.
  const pt = t.split(' ');
  const pq = q.split(' ');
  let suma = 0;
  let largo = 0;
  for (const x of pq) {
    let mejor = 0;
    for (const y of pt) {
      const inicio = x.length >= 3 && y.length > x.length ? parecidas(x, y.slice(0, x.length)) * 0.97 : 0;
      mejor = Math.max(mejor, parecidas(x, y), inicio);
    }
    suma += mejor * x.length;
    largo += x.length;
  }
  const cubre = Math.min(1, q.length / t.length); // "roky" está más cerca de "Rocky" que de "Rocky Balboa"
  return Math.max(entero, (suma / largo) * (0.88 + 0.12 * cubre));
}

/** Los candidatos del catálogo. */
async function delCatalogo(q, signal) {
  const r = await fetch(`${SUPABASE_URL}rpc/cp_parecidos`, {
    method: 'POST', headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ q }), signal: senalConLimite(8000, signal),
  });
  if (!r.ok) throw new Error(`cp_parecidos: ${r.status}`);
  return r.json();
}

/** Todos los que se parecen, de mejor a peor (la pantalla filtra por tipo y se queda con 3). */
export async function buscar(texto, signal) {
  const q = normal(texto);
  if (q.length < 3) return [];
  const catalogo = await delCatalogo(q, signal).catch(() => []);
  const todos = new Map();
  for (const { votos, popularidad, busca, busca_original: o, ...x } of catalogo) {
    const m = vestir({ ...x, tmdb_id: Number(x.id.slice(1)), fondo: null, duracion: null, temporadas: null, episodios: null, direccion: null, generos: [], sinopsis: null, parcial: true });
    todos.set(m.id, { m, t: [busca, o], votos, popularidad });
  }
  for (const v of datos.todas()) {
    const m = datos.medio(v.medio_id);
    if (m && !todos.has(m.id) && datos.cpActivo(v.usuario_id)) todos.set(m.id, { m, t: titulosDe(m).map(normal), votos: 0, popularidad: 0 });
  }
  const salida = [];
  for (const x of todos.values()) {
    const p = Math.max(...x.t.map((t) => parecido(q, t)));
    if (p < MINIMO) continue;
    const fama = 0.2 * Math.min(1, Math.log(x.votos + 1) / Math.log(40000)) + 0.05 * Math.min(1, Math.log(x.popularidad + 1) / Math.log(500));
    const grupo = datos.valoracionesDe(x.m.id).filter((v) => datos.cpActivo(v.usuario_id) && visto(v)).length;
    salida.push({ m: x.m, puntos: p + fama + (grupo ? Math.min(0.16, 0.08 + grupo * 0.02) : 0) });
  }
  salida.sort((a, b) => b.puntos - a.puntos);
  const buenos = salida.slice(0, 30).map((x) => x.m);
  for (const m of buenos) if (m.parcial) datos.recordarMedio(m);
  return buenos;
}

/** Los que se enseñan (como mucho 3) del tipo elegido. */
export const elegidos = (lista, filtro) => lista.filter((m) => filtro === 'todo' || m.tipo === filtro).slice(0, CUANTOS);
