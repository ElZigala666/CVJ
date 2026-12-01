// La barra de abajo de CP, personalizable como la de CVJ (mismo editor: js/ajustes-barra.js):
// Cartelera y el "+" fijos; de 2 a 4 más entre Buscar, Avisos, Mi sala, Mi tier list y Quiero
// ver; y la pestaña con la que se abre CP. Se guarda en usuarios.cp_preferencias.barra.
import { usuarioActual } from '../sesion.js';
import * as prefs from './preferencias.js';

export const OPCIONES = [
  { id: 'buscar', texto: 'Buscar', icono: 'buscar', ruta: '#cp/buscar' },
  { id: 'avisos', texto: 'Avisos', icono: 'campana', ruta: '#cp/avisos' },
  { id: 'perfil', texto: 'Mi sala', icono: 'perfil', ruta: '#cp/perfil' },
  { id: 'tiers', texto: 'Tier list', icono: 'trofeo', ruta: '#cp/perfil/{yo}/tiers' },
  { id: 'quiero', texto: 'Quiero ver', icono: 'quiero', ruta: '#cp/perfil/{yo}/quiero' },
];
export const INICIO = { id: 'cartelera', texto: 'Cartelera', icono: 'cartelera', ruta: '#cp' };
export const MIN = 2;
export const MAX = 4;
export const DEFECTO = Object.freeze({ pestanas: ['buscar', 'avisos', 'perfil'], inicio: 'cartelera' });
export const evento = 'cp:barra';
export const nota = 'Cartelera y el botón "+" van siempre; elige de 2 a 4 pestañas más y ordénalas arrastrando. En escritorio, la barra lateral de CP las enseña en el mismo orden.';
const IDS = new Set(OPCIONES.map((o) => o.id));

export const opcion = (id) => (id === INICIO.id ? INICIO : OPCIONES.find((o) => o.id === id) ?? null);
export const opciones = () => OPCIONES;
export const ruta = (id) => (opcion(id)?.ruta ?? '#cp').replace('{yo}', usuarioActual()?.id ?? '');

export function normalizar(c) {
  const pestanas = [...new Set((Array.isArray(c?.pestanas) ? c.pestanas : []).filter((x) => IDS.has(x)))].slice(0, MAX);
  if (pestanas.length < MIN) return { ...DEFECTO, pestanas: [...DEFECTO.pestanas] };
  const inicio = c?.inicio === INICIO.id || pestanas.includes(c?.inicio) ? c.inicio : INICIO.id;
  return { pestanas, inicio };
}

export const config = () => normalizar(prefs.de().barra ?? DEFECTO);

export function guardar(c, onError) {
  const n = normalizar(c);
  prefs.guardar({ barra: n }, onError);
  return n;
}
