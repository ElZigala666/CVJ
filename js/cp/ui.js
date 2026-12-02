// Piezas de CP (cp-diseno/pantallas/00-identidad): marquesina con bombillas, pósters, la
// "entrada" troquelada (papel crema y la matriz de terciopelo a la derecha), títulos de
// sección en versalitas y textos de estados. Las letras S-F y los avatares, los de CVJ.
import { icono } from '../icons.js';
import { esc, avatar, chipLetra, tiempoRelativo } from '../ui.js';
import { formatearNota, notaALetra } from '../notas.js';
import { urlPoster } from './tmdb.js';
import * as datos from './datos.js';

export { esc };

/** Rutas de CP: #cp, #cp/buscar, #cp/pelicula/{tmdb}, #cp/serie/{tmdb}, #cp/avisos, #cp/perfil[/{id}]. */
export const rutaMedio = (m) => (m ? `#cp/${m.tipo === 'serie' ? 'serie' : 'pelicula'}/${m.tmdb_id ?? String(m.id).slice(1)}` : '#cp');
export const rutaPerfil = (uid, yoId) => (uid && uid !== yoId ? `#cp/perfil/${uid}` : '#cp/perfil');
export const idDeRuta = (tipo, n) => `${tipo === 'serie' ? 's' : 'p'}${Number(n)}`;

/** El logo: marquesina de terciopelo con bombillas. tam: 'xs' (barra), 'sm' (cabecera), 'md', 'xl'. */
export function marquesina(tam = 'sm', texto = 'CP') {
  return `<span class="cp-marquesina cp-marquesina-${tam}" aria-hidden="true"><i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i><b>${esc(texto)}</b></span>`;
}

/** Título de sección: punto de luz, versalitas espaciadas y la línea. */
export function tituloSeccion(texto, { extra = '', icono: ic = null, id = '' } = {}) {
  const punto = ic ? icono(ic, { tam: 14, color: 'var(--cp-bombilla)' }) : '<i class="cp-punto" aria-hidden="true"></i>';
  return `<div class="cp-seccion-titulo"${id ? ` id="${esc(id)}"` : ''}>${punto}<h2>${esc(texto)}</h2><span class="cp-linea" aria-hidden="true"></span>${extra ? `<span class="cp-seccion-extra">${extra}</span>` : ''}</div>`;
}

/** Color de bloque para un póster sin imagen (estable por id). */
const BLOQUES = ['#8A5A2B', '#2A4A6A', '#C4552F', '#1F5A7A', '#2E5A5A', '#3A1A14', '#6A2A4A', '#4A2A6A', '#2F6B4F', '#3A3A40'];
export function colorBloque(id) {
  let h = 0;
  for (const c of String(id ?? '')) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BLOQUES[h % BLOQUES.length];
}

/**
 * Póster. ancho = px en pantalla (para pedir el tamaño justo). franja: la dorada de las series.
 * Sin imagen: bloque de color con el título (como en el diseño).
 */
export function poster(m, { ancho = 120, clase = '', franja = false, prioridad = false } = {}) {
  const url = urlPoster(m?.poster, ancho);
  const img = url ? `<img src="${esc(url)}" alt="" loading="${prioridad ? 'eager' : 'lazy'}" decoding="async" onload="this.classList.add('ok')" onerror="this.remove()">` : '';
  const serie = franja && m?.tipo === 'serie';
  return `<span class="cp-poster ${clase}${serie ? ' con-franja' : ''}" style="--bloque:${colorBloque(m?.id)}">${url ? '' : `<span class="cp-poster-marco"></span><span class="cp-poster-titulo">${esc(m?.titulo ?? '')}</span>`}${img}${serie ? '<i class="cp-franja" aria-hidden="true"></i>' : ''}</span>`;
}

const duracionTexto = (min) => (min ? (min >= 60 ? `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`) : '');
const temporadasTexto = (n) => (n ? `${n} ${n === 1 ? 'temporada' : 'temporadas'}` : '');
export const tipoTexto = (m) => (m?.tipo === 'serie' ? 'Serie' : 'Película');

/** "2024 · 2 h 46 min" o "2022 · 3 temporadas". */
export function metaMedio(m, { tipo = false, episodios = false } = {}) {
  return [tipo ? tipoTexto(m) : '', m?.anio ?? '', m?.tipo === 'serie' ? temporadasTexto(m.temporadas) : duracionTexto(m?.duracion),
    episodios && m?.episodios ? `${m.episodios} episodios` : ''].filter(Boolean).join(' · ');
}

/** Etiqueta SERIE (dorada) o PELÍCULA (oscura). */
export const chipTipo = (m) => `<span class="cp-chip-tipo${m?.tipo === 'serie' ? ' serie' : ''}">${m?.tipo === 'serie' ? 'Serie' : 'Película'}</span>`;

// Estados: películas Vista / Quiero verla; series Viendo / Vista / La dejé / Quiero verla.
export const ESTADOS = {
  viendo: { texto: 'Viendo', icono: 'viendo' },
  vista: { texto: 'Vista', icono: 'vista' },
  dejada: { texto: 'La dejé', icono: 'abandonado' },
  quiero: { texto: 'Quiero verla', icono: 'quiero' },
};
export const estadosDe = (m) => (m?.tipo === 'serie' ? ['viendo', 'vista', 'dejada', 'quiero'] : ['vista', 'quiero']);
export const visto = (v) => v && ['vista', 'viendo', 'dejada'].includes(v.estado);

/** "la vio", "terminó la 3.ª temporada de", "va por la 2.ª temporada de", "dejó". */
export function verbo(v, m) {
  const serie = m?.tipo === 'serie';
  if (v.estado === 'vista' && v.matiz) return `${serie ? '' : 'la '}vio ${v.matiz === 'hace' ? 'hace mucho' : 'a ratos'}`;
  if (v.estado === 'viendo') return serie && v.temporada ? `va por la ${v.temporada}.ª temporada de` : 'está viendo';
  if (v.estado === 'dejada') return 'dejó';
  if (v.estado === 'quiero') return 'quiere ver';
  if (serie) return m?.temporadas > 1 ? (v.temporada && v.temporada < m.temporadas ? `terminó la ${v.temporada}.ª temporada de` : 'terminó') : 'vio';
  return 'la vio';
}

/** La matriz de la entrada: nota y letra (y la estrella si es favorita); sin nota, el estado. */
export function matriz(v) {
  if (v?.nota != null) {
    return `<span class="cp-matriz"><b>${formatearNota(v.nota)}</b>${chipLetra(notaALetra(v.nota), 'sm')}${v.favorita ? icono('favorita', { tam: 14, color: 'var(--cp-bombilla)', etiqueta: 'Favorita' }) : ''}</span>`;
  }
  const e = ESTADOS[v?.estado];
  return `<span class="cp-matriz sin-nota">${e ? icono(e.icono, { tam: 22, color: 'currentColor', trazo: 'var(--cp-terciopelo)' }) : ''}<small>${v?.favorita ? 'Favorita' : 'Sin nota'}</small>${v?.favorita ? icono('favorita', { tam: 14, color: 'var(--cp-bombilla)' }) : ''}</span>`;
}

/** Avatar pequeño que lleva a su perfil de CP. */
export function avatarCp(u, tam = 20, yoId = null) {
  return `<a class="cp-avatar-enlace" href="${rutaPerfil(u?.id, yoId)}" aria-label="Sala de ${esc(u?.nombre ?? '')}">${avatar(u, tam)}</a>`;
}

/** Fila de avatares solapados (los que quieren verla...). */
export function avatares(lista, tam = 20, max = 4) {
  const ver = lista.slice(0, max);
  return `<span class="cp-avatares" style="--tam:${tam}px">${ver.map((u) => avatar(u, tam)).join('')}${lista.length > max ? `<b>+${lista.length - max}</b>` : ''}</span>`;
}

/** Texto corto de cuándo: "hace 2 h", "ayer". */
export const cuando = (f) => { const t = f ? tiempoRelativo(f) : ''; return t ? t[0].toLowerCase() + t.slice(1) : ''; };

/** "Tú", "Dani", "Dani y Álex", "Dani, Álex y 2 más". */
export function nombres(ids, yoId) {
  // Los demás primero y "tú" al final ("Dani, Álex y tú").
  const orden = [...ids.filter((id) => id !== yoId), ...ids.filter((id) => id === yoId)];
  const n = orden.map((id) => (id === yoId ? 'tú' : datos.usuario(id)?.nombre ?? 'Alguien'));
  if (!n.length) return '';
  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  if (n.length === 1) return cap(n[0]);
  if (n.length <= 3) return cap(`${n.slice(0, -1).join(', ')} y ${n[n.length - 1]}`);
  return cap(`${n.slice(0, 2).join(', ')} y ${n.length - 2} más`);
}
