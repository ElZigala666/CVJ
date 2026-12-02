// La barra de abajo de CP, personalizable como la de CVJ (mismo editor: js/ajustes-barra.js).
// El "+" (el buscador) va siempre en el centro; las demás (de 2 a 6) se eligen y ordenan, también
// Cartelera. Avisos no es pestaña: va arriba, junto al avatar. Se guarda en
// usuarios.cp_preferencias.barra ({ v: 2, pestanas, inicio }); lo de antes (sin v, con Cartelera
// fija) se convierte al leerlo.
import * as prefs from './preferencias.js';

export const OPCIONES = [
  { id: 'cartelera', texto: 'Cartelera', icono: 'cartelera', ruta: '#cp' },
  { id: 'descubrir', texto: 'Descubrir', icono: 'descubrir', ruta: '#cp/descubrir' },
  { id: 'biblioteca', texto: 'Biblioteca', icono: 'saga', ruta: '#cp/biblioteca' },
  { id: 'aldia', texto: 'Al día', icono: 'vista', ruta: '#cp/aldia' },
  { id: 'perfil', texto: 'Mi sala', icono: 'perfil', ruta: '#cp/perfil' },
  { id: 'tiers', texto: 'Tier list', icono: 'trofeo', ruta: '#cp/tiers' },
  { id: 'quiero', texto: 'Quiero ver', icono: 'quiero', ruta: '#cp/biblioteca/quiero' },
  { id: 'favoritas', texto: 'Favoritas', icono: 'favorita', ruta: '#cp/biblioteca/favoritas' },
  { id: 'sagas', texto: 'Sagas', icono: 'fusionar', ruta: '#cp/sagas' },
  { id: 'soyese', texto: 'Soy ese', icono: 'pacto', ruta: '#cp/soyese' },
  { id: 'afinidad', texto: 'Afinidad', icono: 'rankings', ruta: '#cp/afinidad' },
  { id: 'recomendaciones', texto: 'Te recomiendan', icono: 'compartir', ruta: '#cp/recomendaciones' },
];
export const INICIO = null; // ninguna pestaña fija
export const MIN = 2;
export const MAX = 6;
export const DEFECTO = Object.freeze({ v: 3, pestanas: ['cartelera', 'descubrir', 'biblioteca', 'perfil'], inicio: 'cartelera' });
export const evento = 'cp:barra';
export const nota = 'El botón "+" (el buscador) va siempre en el centro; elige de 2 a 6 pestañas y ordénalas arrastrando. En escritorio, la barra lateral de CP las enseña en el mismo orden.';
const IDS = new Set(OPCIONES.map((o) => o.id));

export const opcion = (id) => OPCIONES.find((o) => o.id === id) ?? null;
export const opciones = () => OPCIONES;
export const ruta = (id) => opcion(id)?.ruta ?? '#cp';

export function normalizar(c) {
  let lista = Array.isArray(c?.pestanas) ? [...c.pestanas] : [];
  // De antes: Cartelera iba fija, y Buscar, Avisos y Viendo eran pestañas.
  if (lista.length && !(c.v >= 2)) lista = ['cartelera', ...lista];
  // Estructura v2: Descubrir (con Ponerse al día dentro) pasa a ser pestaña, tras Cartelera.
  if (lista.length && c.v !== 3 && !lista.includes('descubrir')) {
    lista = lista.filter((x) => x !== 'aldia');
    if (lista.length >= MAX) lista.pop();
    lista.splice(lista.indexOf('cartelera') + 1, 0, 'descubrir');
  }
  const pestanas = [...new Set(lista.filter((x) => IDS.has(x)))].slice(0, MAX);
  if (pestanas.length < MIN) return { ...DEFECTO, pestanas: [...DEFECTO.pestanas] };
  return { v: 3, pestanas, inicio: pestanas.includes(c?.inicio) ? c.inicio : pestanas[0] };
}

export const config = () => normalizar(prefs.de().barra ?? DEFECTO);

export function guardar(c, onError) {
  const n = normalizar({ ...c, v: 3 });
  prefs.guardar({ barra: n }, onError);
  return n;
}
