// Lo del grupo en CP: lo más deseado, mejor valoradas, más vistas, quién quiere ver lo mismo que yo y
// cuánto me queda por revisar en "Ponerse al día".
import { mediaGrupo } from '../notas.js';
import * as datos from './datos.js';
import * as gustos from './gustos.js';
import { visto } from './ui.js';

export const activas = () => datos.todas().filter((v) => datos.medio(v.medio_id) && datos.cpActivo(v.usuario_id));
function porMedio(filtro) {
  const por = new Map();
  for (const v of activas()) {
    if (!filtro(v)) continue;
    if (!por.has(v.medio_id)) por.set(v.medio_id, []);
    por.get(v.medio_id).push(v);
  }
  return por;
}
const ultimaDe = (vs) => vs.reduce((m, v) => (String(v.estado_en) > m ? String(v.estado_en) : m), '');

/** Lo que más queremos ver: [{ medio, quienes }], de más a menos. */
export function queremosVer(n = 12) {
  return [...porMedio((v) => v.estado === 'quiero').entries()].map(([id, vs]) => ({
    medio: datos.medio(id),
    quienes: vs.sort((a, b) => String(a.estado_en).localeCompare(String(b.estado_en))).map((v) => datos.usuario(v.usuario_id)).filter(Boolean),
    ultima: ultimaDe(vs),
  })).sort((a, b) => b.quienes.length - a.quienes.length || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Mejor valoradas: media del grupo (2 notas o más; si hay muy pocas así, desde 1). */
export function mejores(n = 5) {
  const lista = [...porMedio((v) => visto(v) && v.nota != null).entries()].map(([id, vs]) => ({ medio: datos.medio(id), g: mediaGrupo(vs), ultima: ultimaDe(vs) }));
  const dos = lista.filter((x) => x.g.votos >= 2);
  return (dos.length >= 4 ? dos : lista).sort((a, b) => b.g.media - a.g.media || b.g.votos - a.g.votos || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Más vistas: cuántos del grupo la han visto (o la están viendo). */
export function masVistas(n = 5) {
  return [...porMedio(visto).entries()].map(([id, vs]) => ({ medio: datos.medio(id), n: vs.length, g: mediaGrupo(vs), ultima: ultimaDe(vs) }))
    .sort((a, b) => b.n - a.n || (b.g.media ?? 0) - (a.g.media ?? 0) || b.ultima.localeCompare(a.ultima)).slice(0, n);
}

/** Quién quiere ver lo mismo que yo: [{ usuario, medios }], de más a menos en común. */
export function juntos(yoId) {
  const mias = new Set(datos.valoracionesDeUsuario(yoId).filter((v) => v.estado === 'quiero').map((v) => v.medio_id));
  return datos.activos().filter((u) => u.id !== yoId).map((u) => ({
    usuario: u,
    medios: datos.valoracionesDeUsuario(u.id).filter((v) => v.estado === 'quiero' && mias.has(v.medio_id)).map((v) => datos.medio(v.medio_id)).filter(Boolean),
  })).filter((x) => x.medios.length).sort((a, b) => b.medios.length - a.medios.length || a.usuario.nombre.localeCompare(b.usuario.nombre, 'es'));
}

/** Lo que ha visto el grupo y yo no he marcado ni descartado. */
export function porRevisar(uid, tipo = null) {
  const fuera = new Set(datos.descartadas().map((d) => d.medio_id));
  return (tipo ? [tipo] : ['pelicula', 'serie']).flatMap((t) => gustos.delGrupo(uid, t)).map((x) => x.m)
    .filter((m) => !datos.miValoracion(uid, m.id) && !fuera.has(m.id));
}
