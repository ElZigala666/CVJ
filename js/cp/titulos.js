// Títulos de CP (migración 075): "Títulos en: español / original / inglés" (cp_preferencias.titulos).
// Cada medio se "viste" con el título elegido en `titulo` (lo que pinta todo CP) y guarda el español
// en `titulo_es`; sin título inglés (o sin mirar aún), el español. Buscar mira todos sus títulos.
import * as cvj from '../datos.js';
import { usuarioActual } from '../sesion.js';

export const MODOS = [['es', 'Español'], ['original', 'Original'], ['en', 'Inglés']];

export function modo() {
  const t = cvj.usuario(usuarioActual()?.id)?.cp_preferencias?.titulos;
  return t === 'original' || t === 'en' ? t : 'es';
}

/** Pone en m.titulo el título que toca (en el mismo objeto). Devuelve m. */
export function vestir(m, t = modo()) {
  if (!m || typeof m !== 'object' || !m.id) return m;
  const es = m.titulo_es ?? m.titulo;
  const quiero = t === 'original' ? m.titulo_original || es : t === 'en' ? m.titulo_en || es : es;
  m.titulo_es = es;
  m.titulo = quiero;
  return m;
}

/** El que va debajo en la ficha (si es distinto): el original o, si se ve el original, el español. */
export const otroTitulo = (m) => {
  const t = modo() === 'original' ? m.titulo_es : m.titulo_original;
  return t && t !== m.titulo ? t : null;
};

/** Todos sus títulos, para buscar: español, original, inglés y alternativos. */
export const titulosDe = (m) => [m?.titulo, m?.titulo_es, m?.titulo_original, m?.titulo_en, ...(m?.titulos_alt ?? [])].filter(Boolean);
