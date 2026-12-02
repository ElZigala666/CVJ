// Selección múltiple en CP: el componente de CVJ (js/seleccion.js) con las acciones de CP. Todo lo
// que lleve data-sel="p603" se puede marcar (pulsación larga, Ctrl/Mayús+clic o el círculo).
import { usuarioActual } from '../sesion.js';
import { aviso } from '../ui.js';
import { LETRAS, letraANota } from '../notas.js';
import { configurarSeleccion, aplicar, hojaOpciones, opcion } from '../seleccion.js';
import * as datos from './datos.js';
import { visto } from './ui.js';
import './tmdb.js'; // registra cómo asegurar el medio antes de guardar

const titulos = (n) => `${n} ${n === 1 ? 'título' : 'títulos'}`;
const iguales = (n) => [n, n === 1 ? 'ya estaba así' : 'ya estaban así'];
const sinVer = (n) => [n, n === 1 ? 'no está vista' : 'no están vistas'];

/** Aplica a los elegidos: de(v) → cambios, 'igual', 'sinver' o null (borrar). */
function cambiar(ids, de, hecho, notaDe = null) {
  const yo = usuarioActual();
  if (!yo) return;
  const plan = new Map();
  let igual = 0;
  let sin = 0;
  for (const id of ids) {
    const c = de(datos.miValoracion(yo.id, id));
    if (c === 'igual') igual++;
    else if (c === 'sinver') sin++;
    else plan.set(id, c);
  }
  aplicar({
    total: ids.length, aplican: [...plan.keys()], motivos: [iguales(igual), sinVer(sin)],
    nota: notaDe?.([...plan.keys()].map((id) => datos.miValoracion(yo.id, id))) ?? '',
    hacer: () => datos.guardarEnLote(yo.id, plan, aviso),
    hecho,
  });
}

const marcarVista = (ids) => cambiar(ids, (v) => (v?.estado === 'vista' ? 'igual' : { estado: 'vista', temporada: null }),
  (n) => `${titulos(n)} en «Vista»`);

const marcarQuiero = (ids) => cambiar(ids, (v) => (v?.estado === 'quiero' ? 'igual' : { estado: 'quiero', nota: null, favorita: false, resena: null }),
  (n) => `${titulos(n)} en «Quiero verla»`,
  (vs) => {
    const n = vs.filter((v) => v && (v.nota != null || v.resena || v.favorita)).length;
    return n ? `En «Quiero verla» no hay nota: se quitará la nota, la reseña y la estrella de ${titulos(n)}. Puedes deshacerlo justo después.` : '';
  });

function ponerNota(ids) {
  hojaOpciones('Poner nota', `
    <div class="cp-sel-letras">${LETRAS.map((l) => `<button type="button" class="letra" data-tier="${l}" data-op="l:${l}">${l}</button>`).join('')}</div>
    ${opcion('quitar', 'cerrar', 'Quitar la nota')}`, {
    ...Object.fromEntries(LETRAS.map((l) => [`l:${l}`, () => {
      const nota = letraANota(l);
      cambiar(ids, (v) => (visto(v) ? (v.nota != null && Number(v.nota) === nota ? 'igual' : { nota }) : { nota, estado: 'vista', temporada: null }),
        (n) => `${titulos(n)} con una ${l}`,
        (vs) => {
          const n = vs.filter((v) => v?.nota != null).length;
          return n ? `${titulos(n)} ya ${n === 1 ? 'tenía' : 'tenían'} otra nota: se cambia. Puedes deshacerlo justo después.` : '';
        });
    }])),
    quitar: () => cambiar(ids, (v) => (v?.nota == null ? 'igual' : { nota: null }), (n) => `Nota quitada de ${titulos(n)}`),
  });
}

const contar = (ids, si) => cambiar(ids, (v) => (!visto(v) ? 'sinver' : (v.cuenta_ranking !== false) === si ? 'igual' : { cuenta_ranking: si }),
  (n) => `${titulos(n)} ${si ? (n === 1 ? 'cuenta' : 'cuentan') : (n === 1 ? 'ya no cuenta' : 'ya no cuentan')} en tu tier list`);

const favorita = (ids, si) => cambiar(ids, (v) => (!!v?.favorita === si ? 'igual' : { favorita: si, ...(si && !visto(v) ? { estado: 'vista', temporada: null } : {}) }),
  (n) => (si ? `${titulos(n)} en favoritas` : `${titulos(n)} fuera de favoritas`));

const quitar = (ids) => cambiar(ids, (v) => (v ? null : 'igual'), (n) => `${titulos(n)} fuera de tu sala`,
  (vs) => (vs.length ? `Se borran tu estado, tu nota y tu reseña de ${titulos(vs.length)}, y las reacciones a esas reseñas. Puedes deshacerlo justo después (menos las reacciones).` : ''));

function mas(ids) {
  hojaOpciones('Más acciones', `
    ${opcion('si', 'rankings', 'Contar en mi tier list')}
    ${opcion('no', 'rankings', 'No contar en mi tier list')}
    ${opcion('fav', 'favorita', 'Favorita')}
    ${opcion('nofav', 'favorita', 'Quitar de favoritas')}
    ${opcion('quitar', 'cerrar', 'Quitar de mi sala')}`, {
    si: () => contar(ids, true),
    no: () => contar(ids, false),
    fav: () => favorita(ids, true),
    nofav: () => favorita(ids, false),
    quitar: () => quitar(ids),
  });
}

/** Al montar cada pantalla de CP. */
export function prepararSeleccion() {
  configurarSeleccion({
    soloPropias: true,
    vacio: 'Elige títulos',
    unidad: ['título seleccionado', 'títulos seleccionados'],
    acciones: [
      { id: 'vista', icono: 'vista', texto: 'Vista', seguir: true, hacer: marcarVista },
      { id: 'quiero', icono: 'quiero', texto: 'Quiero verla', seguir: true, hacer: marcarQuiero },
      { id: 'nota', icono: 'valorar', texto: 'Nota', seguir: true, hacer: ponerNota },
      { id: 'mas', icono: 'opciones', texto: 'Más', seguir: true, hacer: mas },
    ],
  });
}
