// La barra de abajo de CP, personalizable como la de CVJ (mismo editor: js/ajustes-barra.js):
// Cartelera y el "+" (el buscador) fijos; de 2 a 5 más entre Avisos, Mi sala, Mi tier list,
// Quiero ver y Viendo; y la pestaña con la que se abre CP. En usuarios.cp_preferencias.barra.
// "Buscar" ya no es pestaña: a quien la tuviera se le cambia por la primera que no tenga.
import { usuarioActual } from '../sesion.js';
import * as prefs from './preferencias.js';

export const OPCIONES = [
  { id: 'avisos', texto: 'Avisos', icono: 'campana', ruta: '#cp/avisos' },
  { id: 'perfil', texto: 'Mi sala', icono: 'perfil', ruta: '#cp/perfil' },
  { id: 'tiers', texto: 'Tier list', icono: 'trofeo', ruta: '#cp/perfil/{yo}/tiers' },
  { id: 'quiero', texto: 'Quiero ver', icono: 'quiero', ruta: '#cp/perfil/{yo}/quiero' },
  { id: 'viendo', texto: 'Viendo', icono: 'viendo', ruta: '#cp/perfil/{yo}/viendo' },
];
export const INICIO = { id: 'cartelera', texto: 'Cartelera', icono: 'cartelera', ruta: '#cp' };
export const MIN = 2;
export const MAX = 5;
export const DEFECTO = Object.freeze({ pestanas: ['avisos', 'perfil', 'quiero'], inicio: 'cartelera' });
const SUSTITUTAS = ['avisos', 'perfil', 'quiero', 'tiers', 'viendo'];
export const evento = 'cp:barra';
export const nota = 'Cartelera y el botón "+" (el buscador) van siempre; elige de 2 a 5 pestañas más y ordénalas arrastrando. En escritorio, la barra lateral de CP las enseña en el mismo orden.';
const IDS = new Set(OPCIONES.map((o) => o.id));

export const opcion = (id) => (id === INICIO.id ? INICIO : OPCIONES.find((o) => o.id === id) ?? null);
export const opciones = () => OPCIONES;
export const ruta = (id) => (opcion(id)?.ruta ?? '#cp').replace('{yo}', usuarioActual()?.id ?? '');

export function normalizar(c) {
  const lista = Array.isArray(c?.pestanas) ? [...c.pestanas] : [];
  const i = lista.indexOf('buscar');
  if (i >= 0) lista[i] = SUSTITUTAS.find((x) => !lista.includes(x)) ?? null;
  const pestanas = [...new Set(lista.filter((x) => IDS.has(x)))].slice(0, MAX);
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
