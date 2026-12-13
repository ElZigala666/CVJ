// Avisos de CP (cp-diseno 07): el detalle de lo que en CVJ es un solo "Novedades en CP (n)".
// Por días (Hoy, Esta semana, Antes) y filtros Todo / Mi lista / Grupo / Estrenos. Al entrar se
// marcan todos como leídos; los que eran nuevos siguen resaltados durante esta visita.
import { icono } from '../../icons.js';
import { usuarioActual } from '../../sesion.js';
import { pintarHtml } from '../../ui.js';
import { formatearNota, notaALetra } from '../../notas.js';
import { reaccion } from '../../social.js';
import * as datos from '../datos.js';
import { cabeceraDentro } from '../piezas.js';
import '../recomendaciones.js';
import * as soyese from '../../soyese.js';
import { resultado } from '../../avisos.js';
import { respuestaEnAviso } from '../../recomendar.js';
import { esc, poster, rutaMedio, rutaPerfil, tituloSeccion, cuando, nombres } from '../ui.js';

const FILTROS = [['todo', 'Todo'], ['mi', 'Mi lista'], ['grupo', 'Grupo'], ['estreno', 'Estrenos']];
const ICONO = { vista_quiero: 'vista', quiero_tambien: 'quiero', coinciden: 'quiero', favorita: 'favorita', resena: 'cartelera', reaccion: 'reaccionar', comun: 'cartelera', temporada: 'viendo', ratos: 'viendo', rec: 'compartir', rec_no: 'abandonado', rec_ya: 'vista', rec_hecha: 'vista', ...soyese.ICONO_AVISO };
let filtro = 'todo';

const notaTexto = (n) => (n != null ? ` Le pone ${formatearNota(n)} ${notaALetra(n)}.` : '');

/** ¿Todos la vieron entera? (solo series: "ha completado"). */
const completa = (a, m) => m?.tipo === 'serie' && (a.actores ?? []).length > 0 && a.actores.every((u) => { const v = datos.miValoracion(u, a.medio_id); return v?.estado === 'vista' && !v.matiz; });

/** El texto de un aviso (HTML) y adónde lleva. */
export function textoAviso(a, yoId) {
  const m = datos.medio(a.medio_id);
  const t = `<strong>${esc(m?.titulo ?? 'una película')}</strong>`;
  const quien = esc(nombres(a.actores ?? [], yoId) || 'Alguien');
  const varios = (a.actores ?? []).length > 1;
  const d = a.datos ?? {};
  switch (a.tipo) {
    case 'vista_quiero':
      return d.estado === 'dejada'
        ? `${quien} ${varios ? 'han dejado' : 'ha dejado'} ${t}, que tienes en Quiero ver.`
        : `${quien} ${varios ? 'han' : 'ha'} ${completa(a, m) ? 'completado' : 'visto'} ${t}, que tienes en Quiero ver.${varios ? '' : esc(notaTexto(d.nota))}`;
    case 'coinciden': return `${esc(nombres([...(a.actores ?? []), yoId], yoId))} queréis ver ${t}.`;
    case 'quiero_tambien':
      return `${quien} también ${varios ? 'quieren' : 'quiere'} ver ${t}.${d.total ? ` Ya sois ${d.total} en el grupo.` : ''}`;
    case 'favorita':
      return `${quien} ${varios ? 'han puesto' : 'ha puesto'} ${t} entre sus favoritas.`;
    case 'resena': {
      const v = datos.valoracion(d.valoracion_id);
      const r = v?.resena?.trim();
      return `${quien} ${varios ? 'han escrito' : 'ha escrito'} sobre ${t}${r && !varios ? `: «${esc(r.length > 90 ? `${r.slice(0, 88)}…` : r)}»` : '.'}${varios ? '' : esc(notaTexto(v?.nota ?? d.nota))}`;
    }
    case 'reaccion': {
      const x = reaccion(d.ultima);
      return `${quien} ${varios ? 'han reaccionado' : 'ha reaccionado'} a tu reseña de ${t}${x && !varios ? `: «${esc(x.texto)}»` : '.'}`;
    }
    case 'comun': {
      const otro = a.actores?.[0];
      return `${esc(datos.usuario(otro)?.nombre ?? 'Alguien')} y tú habéis visto ${d.n} películas y series en común. Mirad dónde no estáis de acuerdo en <strong>su sala</strong>.`;
    }
    case 'ratos': return `Hemos marcado como vistas a ratos estas series, porque tienen más de 100 episodios: <strong>${esc((d.series ?? []).map((s) => s.titulo).join(', '))}</strong>. Si alguna la viste entera, cámbiala aquí.`;
    case 'rec': return `${quien} te recomienda ${t}${d.texto ? `: «${esc(d.texto)}»` : '.'}`;
    case 'rec_no': return `${quien} ha rechazado tu recomendación: ${t}.`;
    case 'rec_ya': return `${quien} ya había visto ${t} (tu recomendación).`;
    case 'rec_hecha': return `${quien} vio por fin ${t} (tu recomendación) y le puso <strong>${formatearNota(d.nota)} ${notaALetra(d.nota)}</strong>.`;
    case 'temporada': {
      const viendo = (d.viendo ?? []).filter((x) => x !== yoId);
      const yoViendo = (d.viendo ?? []).includes(yoId);
      const extra = yoViendo && viendo.length ? ` ${esc(nombres(viendo, yoId))} y tú la estáis viendo.` : yoViendo ? ' La estás viendo.' : '';
      return `Hay temporada nueva de ${t}${d.temporada ? ` (la ${d.temporada}.ª)` : ''}.${extra}`;
    }
    default: {
      const s = soyese.textoAviso(a.tipo, `<strong>${quien}</strong>`, d);
      if (s) return `${s.titulo}${s.extra ? ` <span class="se-aviso-saga">${s.extra}</span>` : ''}`;
      return `Novedades sobre ${t}.`;
    }
  }
}

export function destinoAviso(a, yoId) {
  if (a.tipo === 'ratos') return '#cp/avisos';
  if (a.tipo.startsWith('se_')) return a.datos?.destino ?? '#cp/soyese';
  if (a.tipo === 'comun') return rutaPerfil(a.actores?.[0], yoId);
  const m = datos.medio(a.medio_id);
  return m ? rutaMedio(m) : '#cp';
}

function grupoDe(fecha) {
  const d = new Date(fecha);
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  if (d >= hoy) return 'Hoy';
  if (Date.now() - d.getTime() < 7 * 86400000) return 'Esta semana';
  return 'Antes';
}

export function render(el) {
  const yo = usuarioActual();
  // Los nuevos al entrar: se marcan leídos, pero se siguen viendo resaltados en esta visita.
  const nuevos = new Set(datos.avisos().filter((a) => !a.leida).map((a) => a.id));
  const marcar = () => {
    if (el.hidden || !datos.avisos().some((a) => !a.leida)) return; // también los que llegan estando aquí
    for (const a of datos.avisos()) if (!a.leida) nuevos.add(a.id);
    datos.marcarAvisos(yo.id);
  };

  const pintar = () => {
    const todos = datos.avisos().filter((a) => datos.medio(a.medio_id) || ['comun', 'ratos'].includes(a.tipo) || a.tipo.startsWith('se_'));
    const lista = todos.filter((a) => filtro === 'todo' || a.categoria === filtro);
    const grupos = new Map();
    for (const a of lista) {
      const g = grupoDe(a.actualizado_en);
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(a);
    }
    const sinLeer = todos.some((a) => !a.leida);
    pintarHtml(el, `
      ${cabeceraDentro('Avisos')}
      <div class="cp-avisos">
        <div class="cp-avisos-cab">
          ${sinLeer ? '<button type="button" class="cp-boton-dorado" data-cp-marcar>Marcar todo como leído</button>' : ''}
        </div>
        <div class="cp-filtros" role="tablist" aria-label="Avisos">
          ${FILTROS.map(([v, t]) => `<button type="button" role="tab" class="cp-filtro${filtro === v ? ' activo' : ''}" aria-selected="${filtro === v}" data-cp-filtro="${v}">${t}</button>`).join('')}
        </div>
        ${lista.length ? [...grupos.entries()].map(([g, as]) => `
          <section class="cp-seccion">
            ${tituloSeccion(g)}
            <ul class="cp-avisos-lista">
              ${as.map((a) => {
                const m = datos.medio(a.medio_id);
                const nuevo = nuevos.has(a.id) || !a.leida;
                return `
                  <li data-k="a-${esc(a.id)}"><a class="cp-aviso${nuevo ? ' nuevo' : ''}" href="${esc(destinoAviso(a, yo.id))}"${a.tipo === 'ratos' ? ` data-cp-ratos="${esc(a.id)}"` : ''}>
                    <span class="cp-aviso-icono">${icono(ICONO[a.tipo] ?? 'campana', { tam: 20, color: 'var(--cp-bombilla)', trazo: 'var(--cp-terciopelo)' })}</span>
                    <span class="cp-aviso-texto"><span>${textoAviso(a, yo.id)}</span>${resultado(a)}${a.tipo === 'rec' ? respuestaEnAviso('cp', a.datos?.rec_id) : ''}<small>${esc(cuando(a.actualizado_en)[0].toUpperCase() + cuando(a.actualizado_en).slice(1))}</small></span>
                    ${m ? poster(m, { ancho: 40, clase: 'cp-poster-aviso' }) : ''}
                  </a></li>`;
              }).join('')}
            </ul>
          </section>`).join('') : `
          <div class="cp-vacio pequeno">
            ${icono('campana', { tam: 40, color: 'var(--cp-dorado)' })}
            <p>${filtro === 'todo' ? 'Nada por aquí. Te avisaremos cuando alguien vea lo que quieres ver, reaccione a tus reseñas o salga una temporada nueva de tus series.' : 'Nada en este filtro.'}</p>
          </div>`}
      </div>`);
    // Visto en pantalla = leído (en cuanto hay datos).
    if (datos.estadoCarga() === 'frescos') marcar();
  };

  const clic = (e) => {
    const rt = e.target.closest('[data-cp-ratos]');
    if (rt) { e.preventDefault(); const a = datos.avisos().find((x) => x.id === rt.dataset.cpRatos); import('../ratos.js').then((m) => m.abrirRatos(a?.datos?.series)); return; }
    const f = e.target.closest('[data-cp-filtro]');
    if (f) { filtro = f.dataset.cpFiltro; pintar(); return; }
    if (e.target.closest('[data-cp-marcar]')) marcar();
  };
  el.addEventListener('click', clic);
  pintar();
  const quitar = datos.suscribir(pintar);
  return () => { quitar(); el.removeEventListener('click', clic); };
}

