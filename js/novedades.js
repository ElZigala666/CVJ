// "Novedades": al abrir la app, una vez por usuario, las tarjetas de lo nuevo que aún no ha visto.
// Para anunciar algo: añadir al final otra entrada con la v siguiente (tarjetas como las de
// js/tutorial.js). Lo último visto va en la cuenta (usuarios.preferencias.vistos.n).
import * as datos from './datos.js';
import { usuarioActual } from './sesion.js';
import { abrirTutorial, novedadVista, marcarNovedad } from './tutorial.js';

const MAX_TARJETAS = 4;

export const NOVEDADES = [
  { v: 1, tarjetas: () => [
    { escena: 'recomendar', titulo: 'Recomienda a tus amigos', texto: 'En cada ficha, «Recomendar a…». Dirán que sí o «Ni de coña», y sabrás qué nota le ponen al final.' },
    { escena: 'pacto', titulo: 'Soy ese', texto: 'Yo soy Rocky, tú eres Apolo. Elige personaje, propón pactos y que nadie te quite el tuyo.' },
    datos.usuario(usuarioActual()?.id)?.cp_activo
      ? { escena: 'cine', titulo: 'CP ya está abierto', texto: 'Las películas y las series del grupo tienen su propia sala. Ya la tienes activada.', boton: { texto: 'Entrar en CP', hacer: () => { location.hash = '#cp'; } } }
      : { escena: 'cine', titulo: 'Ya puedes activar CP', texto: 'Las Críticas de Películas: cine y series con el grupo, en su propia sala. Se activa en Ajustes.', boton: { texto: 'Ir a Ajustes', hacer: () => window.dispatchEvent(new Event('cvj:ajustes-cp')) } },
  ] },
];
const ULTIMA = NOVEDADES[NOVEDADES.length - 1].v;

const pendientes = () => NOVEDADES.filter((x) => x.v > novedadVista());

/** ¿Van a salir? (lo demás que se abre solo, espera) */
export const porVer = () => !!usuarioActual() && datos.datosFrescos() && !document.documentElement.hasAttribute('data-cp') && pendientes().length > 0;

let abiertas = false;
/** Con los datos ya frescos, si hay algo nuevo y nada encima. alCerrar: lo que venía después. */
export function revisarNovedades(alCerrar) {
  if (abiertas) return true;
  if (!porVer()) return false;
  if (document.querySelector('.capa-hoja, .tut-capa, .celebra')) return true; // ahora no: en el próximo repintado
  const tarjetas = pendientes().flatMap((x) => x.tarjetas()).slice(-MAX_TARJETAS);
  abiertas = true;
  marcarNovedad(ULTIMA);
  abrirTutorial('novedades', { tarjetas, etiqueta: 'Novedades', alCerrar: (seguir) => { abiertas = false; if (seguir) alCerrar?.(); } });
  return true;
}
