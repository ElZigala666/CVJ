// La puerta a CP desde CVJ (cp-diseno 02, adaptada al perfil por pestañas): una tarjeta de
// terciopelo y dorado en la cabecera del perfil (la única pieza así en CVJ, para que se lea
// como una puerta). Sale en mi perfil y en el de quien lo tenga activado, solo si yo también
// lo tengo. Lleva a su sala de CP. Los números salen de la copia de CP de este dispositivo
// (se pide una vez en segundo plano si aún no la hay).
import * as cvj from '../datos.js';
import { usuarioActual } from '../sesion.js';
import { esc } from '../ui.js';
import * as datos from './datos.js';

let pedida = false;

export function puertaCp(u, esMio) {
  const yo = usuarioActual();
  if (!u || !yo || !cvj.usuario(yo.id)?.cp_activo || !u.cp_activo) return '';
  datos.iniciar();
  if (!pedida && datos.estadoCarga() !== 'frescos') {
    pedida = true;
    setTimeout(() => datos.refrescar().then(() => cvj.repintar()), 400);
  }
  const vs = datos.valoracionesDeUsuario(u.id).filter((v) => v.estado === 'vista' || v.estado === 'viendo' || v.estado === 'dejada');
  const pelis = vs.filter((v) => v.medio_id.startsWith('p')).length;
  const series = vs.filter((v) => v.medio_id.startsWith('s')).length;
  const nuevos = esMio ? cvj.notificaciones().filter((n) => n.usuario_id === yo.id && n.tipo === 'cp' && !n.leida).reduce((a, n) => a + (n.n ?? 1), 0) : 0;
  const partes = [];
  if (pelis || series || datos.hayDatos()) partes.push(`${pelis} ${pelis === 1 ? 'película' : 'películas'}`, `${series} ${series === 1 ? 'serie' : 'series'}`);
  if (nuevos) partes.push(`${nuevos} ${nuevos === 1 ? 'aviso nuevo' : 'avisos nuevos'}`);
  const sub = partes.length ? partes.join(' · ') : (esMio ? 'Tu sala de cine con el grupo' : `La sala de ${u.nombre}`);
  return `
    <a class="cp-puerta" href="${esMio ? '#cp' : `#cp/perfil/${esc(u.id)}`}" data-k="cp-puerta">
      <span class="cp-marquesina cp-marquesina-sm" aria-hidden="true"><i class="cp-bombillas arriba"></i><i class="cp-bombillas abajo"></i><b>CP</b></span>
      <span class="cp-puerta-texto"><strong>Críticas de Películas</strong><small>${esc(sub)}</small></span>
      <span class="cp-puerta-entrar">Entrar</span>
    </a>`;
}
