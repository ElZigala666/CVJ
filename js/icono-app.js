// El icono de la app: el de la pestaña (dentro de CP, siempre el de CP), el de instalar
// (manifest) y el del iPhone (apple-touch-icon). Las variantes están en img/iconos/ (las genera
// herramientas/generar-iconos-app.py). La elegida va en la cuenta (usuarios.preferencias.icono)
// con una copia en localStorage "cvj.icono", que index.html aplica antes de pintar.
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';
import { guardarPreferencia } from './preferencias.js';

const CLAVE = 'cvj.icono';
export const DEFECTO = 'cvj'; // el de siempre (violeta): img/icon-*.png

export const GRUPOS = [
  ['Principales', [['cvj', 'Violeta'], ['clasico', 'Clásico'], ['oscuro', 'Oscuro'], ['claro', 'Claro'], ['pixel', 'Retro pixel'], ['neon', 'Neón'], ['dorado', 'Dorado'], ['derretido', 'Derretido'], ['pegatina', 'Pegatina']]],
  ['Degradados oscuros', [['g-medianoche', 'Medianoche'], ['g-aurora', 'Aurora'], ['g-bosque', 'Bosque'], ['g-brasa', 'Brasa'], ['g-oceano', 'Océano'], ['g-tinta', 'Tinta']]],
  ['Degradados claros', [['g-melocoton', 'Melocotón'], ['g-lavanda', 'Lavanda'], ['g-menta', 'Menta'], ['g-cielo', 'Cielo'], ['g-limon', 'Limón'], ['g-papel', 'Papel']]],
];
const VALIDOS = new Map(GRUPOS.flatMap(([, l]) => l));
export const nombre = (id) => VALIDOS.get(id) ?? VALIDOS.get(DEFECTO);
export const imagen = (id) => (id === DEFECTO ? 'img/icon-192.png' : `img/iconos/${id}-192.png`);

/** La variante elegida (la de la cuenta si ya ha llegado; si no, la copia de este dispositivo). */
export function elegido() {
  const u = datos.usuario(usuarioActual()?.id);
  let id = u?.preferencias?.icono;
  if (!u) { try { id = localStorage.getItem(CLAVE); } catch { /* nada */ } }
  return VALIDOS.has(id) ? id : DEFECTO;
}

/** Cambia un <link> solo si hace falta (se sustituye entero: así la pestaña lo nota siempre). */
function enlace(rel, href, tipo = '') {
  const ya = document.querySelector(`link[rel="${rel}"]`);
  if (ya?.getAttribute('href') === href) return;
  const l = document.createElement('link');
  l.rel = rel;
  if (tipo) l.type = tipo;
  l.href = href;
  if (ya) ya.replaceWith(l); else document.head.append(l);
}

const svgDefecto = document.querySelector('link[rel="icon"][data-defecto]')?.dataset.defecto ?? 'img/icon-192.png';

/** Pone los tres iconos según la variante y si se está dentro de CP. */
export function aplicarIcono(id = elegido()) {
  try { localStorage.setItem(CLAVE, id); } catch { /* nada */ }
  const defecto = id === DEFECTO;
  if (document.documentElement.hasAttribute('data-cp')) enlace('icon', 'img/iconos/cp-64.png', 'image/png');
  else enlace('icon', defecto ? svgDefecto : `img/iconos/${id}-64.png`, defecto && svgDefecto.startsWith('data:') ? 'image/svg+xml' : 'image/png');
  enlace('manifest', defecto ? 'manifest.webmanifest' : `img/iconos/${id}.webmanifest`);
  enlace('apple-touch-icon', defecto ? 'img/apple-touch-icon.png' : `img/iconos/${id}-180.png`);
}

export function elegir(id) {
  if (!VALIDOS.has(id)) return;
  guardarPreferencia('icono', id);
  aplicarIcono(id);
}
