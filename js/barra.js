// Barra de navegación del móvil, personalizable (Ajustes → Barra de navegación):
//   · fijos: Inicio (siempre, la primera) y el "+" (siempre, en el centro: es el buscador);
//   · el resto, de 2 a 5 pestañas elegidas y ordenadas entre OPCIONES (ya no hay "Buscar":
//     a quien la tuviera se le cambia por la primera que no tenga de SUSTITUTAS);
//   · "Pestaña al abrir la app": Inicio o cualquiera de las elegidas.
// Se guarda en la cuenta (usuarios.barra, migración 048) y una copia en este dispositivo
// ("cvj.barra") para abrir ya en la pestaña buena. El deslizamiento entre pestañas sigue
// este orden (principales()). En escritorio la barra lateral no cambia (js/app.js).
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';

export const OPCIONES = [
  { id: 'rankings', texto: 'Rankings', icono: 'rankings' },
  { id: 'perfil', texto: 'Perfil', icono: 'perfil' },
  { id: 'columnas', texto: 'Columnas', icono: 'columnas' },
  { id: 'tierlist', texto: 'Tier list', icono: 'trofeo' },
  { id: 'cifras', texto: 'Estadísticas', icono: 'diana' },
  { id: 'biblioteca', texto: 'Biblioteca', icono: 'monitor' },
  { id: 'cementerio', texto: 'Cementerio', icono: 'lapida' },
  { id: 'propuestas', texto: 'Propuestas', icono: 'urna' },
  { id: 'avisos', texto: 'Avisos', icono: 'aviso' },
  // CP · Críticas de Películas: solo para quien lo tiene activado (y nunca se desliza hasta ella).
  { id: 'cp', texto: 'CP', icono: 'cp', cp: true },
];
export const INICIO = { id: 'inicio', texto: 'Inicio', icono: 'inicio' };
export const MIN = 2;
export const MAX = 5;
export const DEFECTO = Object.freeze({ pestanas: ['rankings', 'perfil', 'avisos'], inicio: 'inicio' });
const IDS = new Set(OPCIONES.map((o) => o.id));
const SUSTITUTAS = ['rankings', 'perfil', 'avisos', 'columnas', 'tierlist', 'biblioteca', 'cifras'];
export const opcion = (id) => (id === 'inicio' ? INICIO : OPCIONES.find((o) => o.id === id) ?? null);

/** Una configuración válida (lo que no lo sea, la de siempre). */
export function normalizar(c) {
  // "Buscar" ya no es pestaña (el "+" es el buscador): va la primera sustituta que no esté.
  let lista = Array.isArray(c?.pestanas) ? [...c.pestanas] : [];
  const i = lista.indexOf('buscar');
  if (i >= 0) lista[i] = SUSTITUTAS.find((x) => !lista.includes(x)) ?? null;
  const pestanas = [...new Set(lista.filter((x) => IDS.has(x)))].slice(0, MAX);
  if (pestanas.length < MIN) return { ...DEFECTO, pestanas: [...DEFECTO.pestanas] };
  const inicio = c?.inicio === 'inicio' || pestanas.includes(c?.inicio) ? c.inicio : 'inicio';
  return { pestanas, inicio };
}

const leerLocal = () => { try { return JSON.parse(localStorage.getItem('cvj.barra') || 'null'); } catch { return null; } };
const guardarLocal = (c) => { try { localStorage.setItem('cvj.barra', JSON.stringify(c)); } catch { /* nada */ } };

/** ¿Tengo CP activado? (sin él, la pestaña CP no existe) */
export const conCp = () => datos.usuario(usuarioActual()?.id)?.cp_activo === true;
/** Las opciones que puedo elegir (CP, solo con CP activado). */
export const opciones = () => OPCIONES.filter((o) => !o.cp || conCp());

/** Sin CP activado, fuera la pestaña CP (aunque siga guardada en la cuenta). */
function sinCp(c) {
  if (conCp() || !c.pestanas.includes('cp')) return c;
  return { pestanas: c.pestanas.filter((x) => x !== 'cp'), inicio: c.inicio === 'cp' ? 'inicio' : c.inicio };
}

/** La configuración de ahora: la de la cuenta (o, mientras llega, la de este dispositivo). */
export function config() {
  const u = datos.usuario(usuarioActual()?.id);
  if (u && 'barra' in u && u.barra) {
    const c = normalizar(u.barra);
    const l = leerLocal();
    if (JSON.stringify(l) !== JSON.stringify(c)) guardarLocal(c);
    return sinCp(c);
  }
  return sinCp(normalizar(leerLocal() ?? DEFECTO));
}

/** Las pestañas de la barra del móvil, en orden (Inicio la primera). */
export const enBarra = () => ['inicio', ...config().pestanas];
/** Las principales: las de la barra que se quedan montadas y entre las que se desliza (CP no: es otro portal). */
export const principales = () => enBarra().filter((x) => x !== 'cp');

/** Guardar (en este dispositivo al momento y en la cuenta). */
export function guardar(c, onError) {
  const n = normalizar(c);
  guardarLocal(n);
  const yo = usuarioActual();
  if (yo) datos.actualizarUsuario(yo.id, { barra: n }, onError, 'No se ha podido guardar la barra. Se ha deshecho el cambio.');
  return n;
}
