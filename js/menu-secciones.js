// Los menús con TODAS las secciones: en CVJ, tocar el logo de Inicio (panel a la izquierda); en CP,
// tocar el logo CP (panel que baja desde arriba). Se abren con [data-menu-secciones="cvj"|"cp"].
import { icono } from './icons.js';
import { esc } from './ui.js';
import { abrirHoja } from './hoja.js';
import { preferencia, guardarPreferencia } from './preferencias.js';
import * as cfg from './barra.js';

const SECCIONES = {
  cvj: () => [
    ['#inicio', 'Inicio', 'inicio'], ['#buscar', 'Buscar', 'buscar'], ['#rankings', 'Rankings', 'rankings'], ['#perfil', 'Perfil', 'perfil'],
    ['#columnas', 'Columnas', 'columnas'], ['#tierlist', 'Tier list', 'trofeo'], ['#cifras', 'Estadísticas', 'diana'], ['#biblioteca', 'Biblioteca', 'monitor'],
    ['#soyese', 'Soy ese', 'pacto'], ['#propuestas', 'Propuestas', 'urna'], ['#cementerio', 'Cementerio', 'lapida'], ['#eventos', 'Eventos pasados', 'trofeo'], ['#avisos', 'Avisos', 'aviso'],
    ...(cfg.conCp() ? [['#cp', 'CP', 'cp']] : []), ['ajustes', 'Ajustes', 'ajustes'],
  ],
  cp: () => {
    return [
      ['#cp', 'Cartelera', 'cartelera'], ['#cp/descubrir', 'Descubrir', 'descubrir'], ['#cp/buscar', 'Buscar', 'buscar'], ['#cp/biblioteca', 'Biblioteca', 'saga'], ['#cp/perfil', 'Mi sala', 'perfil'],
      ['#cp/tiers', 'Tier list', 'trofeo'], ['#cp/biblioteca/quiero', 'Quiero ver', 'quiero'], ['#cp/biblioteca/favoritas', 'Favoritas', 'favorita'], ['#cp/sagas', 'Sagas', 'fusionar'],
      ['#cp/aldia', 'Ponerse al día', 'vista'], ['#cp/afinidad', 'Afinidad', 'rankings'], ['#cp/recomendaciones', 'Te recomiendan', 'compartir'], ['#cp/soyese', 'Soy ese', 'pacto'], ['#cp/avisos', 'Avisos', 'campana'], ['ajustes-cp', 'Ajustes de CP', 'ajustes'],
    ];
  },
};

/** El logo de CP se agita de vez en cuando hasta que cada uno lo toca por primera vez. */
export const sinTocar = () => !preferencia('menu_cp');

/** "Ajustes" y "Ajustes de CP" no son pantallas: se abren encima. */
export function abrirAjustesDe(que) {
  if (que === 'ajustes-cp') import('./cp/ajustes.js').then((m) => m.abrirAjustesCp());
  else window.dispatchEvent(new Event('cvj:ajustes'));
}

function abrir(que) {
  if (que === 'cp' && sinTocar()) {
    guardarPreferencia('menu_cp', true);
    for (const x of document.querySelectorAll('.cp-agita')) x.classList.remove('cp-agita');
  }
  abrirHoja({
    titulo: que === 'cp' ? 'CP' : 'CVJ',
    clase: que === 'cp' ? 'hoja-superior' : 'hoja-lateral',
    html: `<nav class="menu-secciones" aria-label="Secciones">${SECCIONES[que]().map(([ruta, texto, ic]) => {
      const dentro = `${icono(ic, { tam: 22, color: 'currentColor', trazo: 'transparent' })}<span>${texto}</span>`;
      return ruta[0] === '#' ? `<a href="${esc(ruta)}"${location.hash === ruta ? ' class="activa" aria-current="page"' : ''}>${dentro}</a>` : `<button type="button" data-seccion="${ruta}">${dentro}</button>`;
    }).join('')}</nav>`,
    alMontar(cuerpo, cerrar) {
      cuerpo.addEventListener('click', (e) => {
        if (e.target.closest('a[href]')) { cerrar(true); return; }
        const b = e.target.closest('[data-seccion]');
        if (b) { cerrar(true); abrirAjustesDe(b.dataset.seccion); }
      });
    },
  });
}

document.addEventListener('click', (e) => {
  const b = e.target.closest?.('[data-menu-secciones]');
  if (b) { e.preventDefault(); abrir(b.dataset.menuSecciones); return; }
  const a = e.target.closest?.('[data-abrir-ajustes]'); // barras laterales de escritorio
  if (a) { e.preventDefault(); abrirAjustesDe(a.dataset.abrirAjustes); }
});
