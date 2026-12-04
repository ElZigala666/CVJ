// Valoración rápida en CVJ (js/valorar-rapido.js): lo jugado sin nota o sin reseña. Claves
// 'j:{igdb}' (juego) o 'c:{uuid}' (colección: la regla única, una tarjeta por colección).
// Al guardar se conserva todo lo demás de la valoración (estado, plataformas, recomendado...).
import { usuarioActual } from './sesion.js';
import * as datos from './datos.js';
import * as metricas from './metricas.js';
import { portada, aviso } from './ui.js';
import { abrirValorarRapido } from './valorar-rapido.js';

const ESTADO = { jugando: 'Jugando', completado: 'Completado', abandonado: 'Abandonado', pendiente: 'Pendiente' };

/** La clave de una valoración del historial (metricas.itemsDe / perfil). */
export const claveDe = (v) => (v.esColeccion ? `c:${v.coleccion_id}` : `j:${v.juego_id}`);

/** Lo que falta: sin nota (nunca lo jugado hace mucho ni lo pendiente) o sin reseña. */
export const FALTA = {
  nota: (v) => v.nota == null && !v.hace_mucho && v.estado !== 'pendiente',
  resena: (v) => !v.resena && v.estado !== 'pendiente',
};

function valoracion(yo, clave) {
  const [t, id] = [clave.slice(0, 1), clave.slice(2)];
  if (t === 'c') return { v: metricas.valoracionColeccionDe(yo, id), col: datos.coleccion(id) };
  return { v: datos.miValoracion(yo, Number(id)), juego: datos.juegoConocido(Number(id)) };
}

function escribir(yo, clave, cambios) {
  const { v } = valoracion(yo, clave);
  if (!v) return;
  const comun = {
    usuarioId: yo, estado: v.estado, nota: v.nota, recomendado: v.recomendado ?? null, resena: v.resena ?? '',
    cuentaRanking: typeof v.cuenta_ranking === 'boolean' ? v.cuenta_ranking : undefined, ...cambios,
  };
  if (clave.startsWith('c:')) datos.guardarValoracionColeccion({ ...comun, coleccionId: clave.slice(2) }, aviso);
  else {
    datos.guardarValoracion({
      ...comun, igdbId: Number(clave.slice(2)), estado: v.estado === 'completado' && v.rejugando ? 'rejugando' : v.estado,
      plataformas: v.plataformas ?? [], rejugado: v.rejugado === true,
    }, aviso);
  }
}

export function abrirValorarRapidoCvj(claves, titulo = 'Valoración rápida') {
  const yo = usuarioActual()?.id;
  abrirValorarRapido({
    titulo,
    ids: claves,
    maxResena: 280,
    textoHace: 'Lo jugué hace mucho',
    leer(clave) {
      const { v, juego, col } = valoracion(yo, clave);
      const j = col ? datos.comoJuego(col) : juego;
      if (!v || !j) return null;
      return {
        titulo: j.nombre,
        sub: [col ? 'Colección' : j.anio, ESTADO[v.estado]].filter(Boolean).join(' · '),
        imagen: portada(j, { clase: 'portada-vr', ancho: 160 }),
        nota: v.nota ?? null, resena: v.resena ?? '', hace: v.hace_mucho === true, puedeHace: true,
      };
    },
    guardar: (clave, c) => escribir(yo, clave, c),
    hace: (clave, si) => escribir(yo, clave, { haceMucho: si }),
  });
}
