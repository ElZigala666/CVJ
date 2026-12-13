// Ajustes propios de CP, independientes de los de CVJ (usuarios.cp_preferencias, migración 053):
//   acento: '#RRGGBB' o null (= el de CVJ) · sala: fondo de la sala (variantes de cine)
//   cabecera: { tipo: 'telon' | 'arte' | 'liso', medio } (la de Mi sala)
//   sagas: { si: [ids], no: [ids] } (las que sigo, siempre a mano, y las que no quiero ni que me sugieran: js/cp/pantallas/sagas.js)
//   barra: { pestanas, inicio } (js/cp/barra.js) · cartelera: secciones visibles, en su orden.
//   titulos: 'es' | 'original' | 'en' (js/cp/titulos.js).
// La sala y el acento se aplican en <html data-cp> (variables en línea), y se quitan al salir.
import * as cvj from '../datos.js';
import { usuarioActual } from '../sesion.js';
import { luz, contraste, colorSistema, ACENTO_DEFECTO } from '../apariencia.js';

export const SALAS = {
  clasica: { nombre: 'Cine clásico', sub: 'Terciopelo y entradas', sala: '#160C0A', butaca: '#2A1814', luz: '#4A1712', muestra: ['linear-gradient(#8C1E19, #160C0A)', '#F1E3C8'] },
  videoclub: { nombre: 'Videoclub de los 90', sub: 'Cintas y pegatinas', sala: '#2B2D42', butaca: '#1F2136', luz: '#3A3D5C', muestra: ['linear-gradient(90deg, #E63946 0 25%, #F4A261 25% 50%, #E9C46A 50% 75%, #2A9D8F 75%)', '#F5F5F0'] },
  autocine: { nombre: 'Autocine retro', sub: 'Neón y carretera', sala: '#0B1033', butaca: '#10154A', luz: '#1B2366', muestra: ['radial-gradient(120% 80% at 50% 0, #1B2366, #0B1033)', '#FF3EA5'] },
  noir: { nombre: 'Cine negro', sub: 'Expedientes y sellos', sala: '#1A1A1A', butaca: '#242424', luz: '#2E2E2E', muestra: ['repeating-linear-gradient(90deg, #111 0 10px, #2E2E2E 10px 20px)', '#F2EFE6'] },
  filmoteca: { nombre: 'Filmoteca de autor', sub: 'Revista, mucho aire', sala: '#FAFAF7', butaca: '#EFEFEA', luz: '#FFFFFF', muestra: ['#FAFAF7', '#111111'] },
  festival: { nombre: 'Festival y alfombra roja', sub: 'Laureles y oro', sala: '#0D0D0D', butaca: '#1A1512', luz: '#3A0606', muestra: ['linear-gradient(#8B0000, #0D0D0D)', '#D4AF37'] },
};
export const SECCIONES = [
  { id: 'ahora', nombre: 'Lo último del grupo' },
  { id: 'parati', nombre: 'Para ti' },
  { id: 'quiero', nombre: 'Lo más deseado' },
  { id: 'mejores', nombre: 'Top del grupo' },
  { id: 'juntos', nombre: 'Queréis ver lo mismo' },
  { id: 'fuera', nombre: 'Fuera del grupo' },
  // "Descubrir" (js/cp/descubrir.js)
  { id: 'd_porque', nombre: 'Porque viste…' },
  { id: 'd_cines', nombre: 'En cines' },
  { id: 'd_tendencias', nombre: 'Tendencias esta semana' },
  { id: 'd_series', nombre: 'Series del momento' },
  { id: 'd_estrenos', nombre: 'Próximos estrenos' },
  { id: 'd_mejores', nombre: 'Mejor valoradas de siempre' },
  { id: 'd_mas', nombre: 'Más por descubrir (al final)' },
];
const IDS_SECCION = SECCIONES.map((x) => x.id);
export const esDescubrir = (id) => id.startsWith('d_');
// Los órdenes de fábrica de antes: quien los tenía pasa al nuevo.
const ANTES = 'ahora,mejores,vistas,quiero,juntos';
const ANTES_D = 'd_tendencias,d_cines,d_porque,d_series,d_estrenos,d_mejores,d_mas';
const esHex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);

/** Las preferencias de CP de alguien, completas y válidas. */
export function de(uid = usuarioActual()?.id) {
  const p = cvj.usuario(uid)?.cp_preferencias ?? {};
  const cab = p.cabecera ?? {};
  let cartelera = Array.isArray(p.cartelera) ? [...p.cartelera] : IDS_SECCION;
  // Guardada antes de que hubiera "Descubrir": sus filas, al final.
  if (Array.isArray(p.cartelera) && !(p.cartelera_v >= 2)) cartelera = [...cartelera, ...IDS_SECCION.filter((x) => x.startsWith('d_'))];
  // Estructura v2: la Cartelera (lo del grupo) y Descubrir, cada una con su lista.
  if (Array.isArray(p.cartelera) && p.cartelera_v !== 3) {
    let g = cartelera.filter((x) => !esDescubrir(x));
    let d = cartelera.filter(esDescubrir);
    if (g.join() === ANTES) g = IDS_SECCION.filter((x) => !esDescubrir(x));
    else { if (g.includes('vistas') && !g.includes('mejores')) g.push('mejores'); g.splice(g.indexOf('ahora') + 1, 0, 'parati'); g.push('fuera'); }
    if (!d.length || d.join() === ANTES_D) d = IDS_SECCION.filter(esDescubrir); // su pestaña nunca vacía
    cartelera = [...g, ...d];
  }
  cartelera = [...new Set(cartelera.filter((x) => IDS_SECCION.includes(x)))];
  return {
    acento: esHex(p.acento) ? p.acento.toUpperCase() : null,
    sala: SALAS[p.sala] ? p.sala : p.sala === 'deco' ? 'festival' : 'clasica', // art déco, de antes
    cabecera: { tipo: ['telon', 'arte', 'liso'].includes(cab.tipo) ? cab.tipo : 'telon', medio: typeof cab.medio === 'string' ? cab.medio : null },
    barra: p.barra ?? null,
    sagas: { si: Array.isArray(p.sagas?.si) ? p.sagas.si : [], no: Array.isArray(p.sagas?.no) ? p.sagas.no : [] },
    secciones: cartelera,
    cartelera: cartelera.filter((x) => !esDescubrir(x)),
    descubrir: cartelera.filter(esDescubrir),
  };
}

/** Guardar cambios (se ven al momento; si falla, se deshace con un aviso). */
export function guardar(cambios, onError) {
  const yo = usuarioActual();
  if (!yo) return Promise.resolve(false);
  const antes = cvj.usuario(yo.id)?.cp_preferencias ?? {};
  return cvj.actualizarUsuario(yo.id, { cp_preferencias: { ...antes, ...cambios, ...(cambios.cartelera ? { cartelera_v: 3 } : {}) } }, onError, 'No se ha podido guardar. Se ha deshecho el cambio.');
}

const sobre = (hex) => (contraste(luz(hex), luz('#FFFFFF')) >= 2.6 ? '#FFFFFF' : '#141218');

/** La forma de los estilos (css/cp-salas.css): solo se descarga si no es el clásico. */
function hojaSalas(sala) {
  if (sala === 'clasica' || document.querySelector('link[data-cp-salas]')) return;
  const l = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'css/cp-salas.css' });
  l.dataset.cpSalas = '';
  document.head.append(l);
}

/**
 * Pinta la sala (mi fondo) y el acento de CP. visitado: en la sala de otro, su acento de CP
 * (si eligió uno; si no, se queda el de su perfil de CVJ, que ya pone js/app.js).
 */
export function aplicar(visitado = null) {
  const raiz = document.documentElement;
  if (!raiz.hasAttribute('data-cp')) return;
  const mias = de();
  const s = SALAS[mias.sala];
  raiz.style.setProperty('--cp-sala', s.sala);
  raiz.style.setProperty('--cp-butaca', s.butaca);
  raiz.style.setProperty('--cp-luz', s.luz);
  raiz.dataset.sala = mias.sala;
  hojaSalas(mias.sala);
  // Ponerse al día es siempre oscura, también en las salas claras.
  colorSistema(/^#cp\/aldia/.test(location.hash) ? '#0E0807' : s.sala);
  const yo = usuarioActual()?.id;
  const acc = visitado && visitado !== yo ? de(visitado).acento : mias.acento;
  const b = document.body.style;
  if (acc) {
    for (const v of ['--acento-base', '--acento', '--acento-texto']) b.setProperty(v, acc);
    b.setProperty('--sobre-acento', sobre(acc));
  } else for (const v of ['--acento-base', '--acento', '--acento-texto', '--sobre-acento']) b.removeProperty(v);
}

/** Fuera de CP: la apariencia de CVJ como estaba. */
export function quitar() {
  const raiz = document.documentElement;
  for (const v of ['--cp-sala', '--cp-butaca', '--cp-luz']) raiz.style.removeProperty(v);
  delete raiz.dataset.sala;
  for (const v of ['--acento-base', '--acento', '--acento-texto', '--sobre-acento']) document.body.style.removeProperty(v);
}

/** El acento que se ve en CP para alguien (para vistas previas). */
export const acentoDe = (uid) => de(uid).acento ?? cvj.usuario(uid)?.acento ?? ACENTO_DEFECTO;
